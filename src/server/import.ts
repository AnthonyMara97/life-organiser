import { randomUUID } from "node:crypto";

import type { Prisma } from "@prisma/client";

import { isoDay } from "@/lib/dates";
import { db } from "@/lib/db";
import { planSettlement } from "@/lib/import-settlement";
import {
  classifyImportedRow,
  type AccountRef,
  type Classification,
  type RowRef,
} from "@/lib/transfer-detection";
import type { ReviewDecision } from "@/lib/validation/import";

/**
 * The import pipeline, server side.
 *
 * Parsing (src/lib/csv-import.ts) and transfer classification
 * (src/lib/transfer-detection.ts) are pure and tested. What lives here is the
 * part that touches the database: multiset-difference dedupe, creating the
 * `needs_review` rows and their `ImportBatch`, assembling the review view, and
 * settling a review in one transaction.
 */

export type ImportRow = {
  accountId: string;
  occurredOn: string;
  description: string;
  amountCents: number;
  fingerprint: string;
};

export type InsertResult = {
  importedCount: number;
  skippedCount: number;
  batchId: string;
};

/**
 * Inserts parsed rows, dropping the excess over what already exists.
 *
 * Dedupe is a multiset difference (D31): for each fingerprint, the importer
 * inserts only the number of copies that exceed the rows already stored, so a
 * repeated or overlapping export is a no-op while a genuine second identical
 * purchase still lands. Only live rows count; a soft-deleted import can be
 * re-imported.
 */
export async function insertImportedRows(
  householdId: string,
  userId: string,
  fileName: string,
  rows: ImportRow[],
): Promise<InsertResult> {
  const fingerprints = rows.map((row) => row.fingerprint);

  const existing = await db.transaction.groupBy({
    by: ["fingerprint"],
    where: {
      householdId,
      deletedAt: null,
      fingerprint: { in: fingerprints },
    },
    _count: { _all: true },
  });

  const remaining = new Map<string, number>();
  for (const row of existing) {
    if (row.fingerprint) {
      remaining.set(row.fingerprint, row._count._all);
    }
  }

  const toInsert: ImportRow[] = [];
  let skippedCount = 0;

  for (const row of rows) {
    const left = remaining.get(row.fingerprint) ?? 0;
    if (left > 0) {
      remaining.set(row.fingerprint, left - 1);
      skippedCount += 1;
      continue;
    }
    toInsert.push(row);
  }

  const batch = await db.importBatch.create({
    data: {
      householdId,
      createdById: userId,
      source: "csv",
      fileName,
      rowCount: rows.length,
      importedCount: toInsert.length,
      skippedCount,
    },
  });

  if (toInsert.length > 0) {
    await db.transaction.createMany({
      data: toInsert.map((row) => ({
        householdId,
        accountId: row.accountId,
        categoryId: null,
        amountCents: row.amountCents,
        occurredOn: new Date(`${row.occurredOn}T00:00:00.000Z`),
        description: row.description,
        status: "needs_review",
        source: "import",
        fingerprint: row.fingerprint,
        importBatchId: batch.id,
        createdById: userId,
      })),
    });
  }

  return {
    importedCount: toInsert.length,
    skippedCount,
    batchId: batch.id,
  };
}

/**
 * One live row of an import batch, with what review and settlement both need.
 * `status` and `transferGroupId` say whether the row is still waiting.
 */
const batchRowSelect = {
  id: true,
  accountId: true,
  amountCents: true,
  occurredOn: true,
  description: true,
  status: true,
  transferGroupId: true,
} satisfies Prisma.TransactionSelect;

type BatchRow = Prisma.TransactionGetPayload<{ select: typeof batchRowSelect }>;

/** A row the review has not settled: unconfirmed and not part of a transfer. */
function isPending(row: Pick<BatchRow, "status" | "transferGroupId">): boolean {
  return row.status === "needs_review" && row.transferGroupId === null;
}

/**
 * Classifies every row of a batch against the whole batch and the household's
 * accounts, in row order. Review and settlement both call this, so the rows the
 * screen asks about are exactly the rows the server insists were decided.
 */
function classifyBatchRows(
  rows: BatchRow[],
  accounts: AccountRef[],
  memberSurnames: string[],
): Classification[] {
  const batchRows: RowRef[] = rows.map((row) => ({
    accountId: row.accountId,
    description: row.description,
    amountCents: row.amountCents,
    occurredOn: isoDay(row.occurredOn),
  }));

  return batchRows.map((row) =>
    classifyImportedRow(row, accounts, batchRows, memberSurnames),
  );
}

export type ReviewRow = {
  id: string;
  occurredOn: string;
  description: string;
  amountCents: number;
  accountId: string;
  accountName: string;
  classification: Classification;
};

/**
 * The rows of one import, each classified against the whole batch and the
 * household's accounts. The classification is recomputed from the stored
 * description — it is never persisted, so a reload derives it fresh.
 *
 * Returns `[]` unless the whole batch is still waiting for review: a batch
 * that is missing, empty, already finished, or only partly settled has nothing
 * left to decide, and listing it would invite decisions that settlement
 * refuses.
 */
export async function listImportReview(
  householdId: string,
  batchId: string,
): Promise<ReviewRow[]> {
  const [rows, accounts, users] = await Promise.all([
    db.transaction.findMany({
      where: { householdId, importBatchId: batchId, deletedAt: null },
      orderBy: [{ occurredOn: "desc" }, { createdAt: "asc" }],
      select: { ...batchRowSelect, account: { select: { name: true } } },
    }),
    db.account.findMany({
      where: { householdId },
      select: { id: true, name: true, bankRef: true },
    }),
    db.user.findMany({
      where: { householdId },
      select: { name: true },
    }),
  ]);

  if (rows.length === 0 || !rows.every(isPending)) {
    return [];
  }

  const refs: AccountRef[] = accounts.map((account) => ({
    id: account.id,
    name: account.name,
    bankRef: account.bankRef,
  }));

  // Surnames of the household members, used only to raise the confidence of an
  // amount-and-date match. Derived from the last word of each user's name.
  const memberSurnames = users
    .map((user) => (user.name ?? "").trim().split(/\s+/).pop() ?? "")
    .map((surname) => surname.toLowerCase())
    .filter((surname) => surname.length >= 3);

  const classifications = classifyBatchRows(rows, refs, memberSurnames);

  return rows.map((row, index) => ({
    id: row.id,
    occurredOn: isoDay(row.occurredOn),
    description: row.description,
    amountCents: row.amountCents,
    accountId: row.accountId,
    accountName: row.account.name,
    classification: classifications[index],
  }));
}

export type SettleResult =
  | {
      ok: true;
      /** Transfers linked — pairs of rows, not rows. */
      linkedCount: number;
      /** Rows settled as an incoming or outgoing payment with no partner. */
      oneSidedCount: number;
      /** Every row confirmed, including both legs of each transfer. */
      confirmedCount: number;
    }
  | { ok: false; message: string };

const CHANGED_MESSAGE =
  "This import changed while you were finishing it, so nothing was saved. Reload the review and try again.";

/** Thrown inside the transaction to roll every earlier write back. */
class SettlementConflict extends Error {}

/** Postgres refused to serialise two overlapping finishes (Prisma's P2034). */
function isWriteConflict(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2034"
  );
}

/**
 * Settles one import's review: validates the decisions against the batch as it
 * stands, then writes every transfer link and confirmation in one transaction.
 *
 * Everything is all-or-nothing. A decision that is incomplete, contradictory
 * or stale rejects the whole review before anything is written; a row that
 * moved between the read and the write (confirmed, deleted, edited by another
 * tab or a concurrent finish) rolls the transaction back. The batch is only
 * ever seen fully pending or fully confirmed, never half-finished.
 */
export async function settleImportBatch(
  householdId: string,
  batchId: string,
  decisions: ReviewDecision[],
): Promise<SettleResult> {
  try {
    return await db.$transaction(
      async (tx): Promise<SettleResult> => {
        const batch = await tx.importBatch.findFirst({
          where: { id: batchId, householdId },
          select: { id: true },
        });
        if (!batch) {
          return { ok: false, message: "That import no longer exists." };
        }

        const rows = await tx.transaction.findMany({
          where: { householdId, importBatchId: batch.id, deletedAt: null },
          select: batchRowSelect,
        });
        const accounts = await tx.account.findMany({
          where: { householdId },
          select: { id: true, name: true, bankRef: true },
        });

        if (rows.length === 0) {
          return {
            ok: false,
            message: "That import has no transactions left to review.",
          };
        }
        if (!rows.every(isPending)) {
          return {
            ok: false,
            message: rows.some(isPending)
              ? "Part of this import has already been confirmed, so it cannot be finished from here."
              : "This import has already been finished.",
          };
        }

        // Surnames only change a suggestion's confidence, never whether a row
        // needs a decision, so they play no part here.
        const classifications = classifyBatchRows(rows, accounts, []);
        const candidateIds = new Set(
          rows
            .filter((_, index) => classifications[index].kind !== "ordinary")
            .map((row) => row.id),
        );

        const result = planSettlement(rows, candidateIds, decisions);
        if (!result.ok) {
          return result;
        }
        const { plan } = result;

        // Every write re-states "still pending, still in this batch" and must
        // touch exactly the rows planned; any shortfall means the batch moved
        // since it was read, and the throw undoes the writes before it.
        const stillPending = {
          householdId,
          importBatchId: batch.id,
          deletedAt: null,
          status: "needs_review",
          transferGroupId: null,
        } satisfies Prisma.TransactionWhereInput;

        for (const { outflow, inflow } of plan.pairs) {
          const transferGroupId = randomUUID();
          for (const leg of [outflow, inflow]) {
            const linked = await tx.transaction.updateMany({
              where: {
                ...stillPending,
                id: leg.id,
                accountId: leg.accountId,
                amountCents: leg.amountCents,
              },
              data: { transferGroupId, categoryId: null, status: "confirmed" },
            });
            if (linked.count !== 1) {
              throw new SettlementConflict();
            }
          }
        }

        if (plan.confirmIds.length > 0) {
          const confirmed = await tx.transaction.updateMany({
            where: { ...stillPending, id: { in: plan.confirmIds } },
            data: { status: "confirmed" },
          });
          if (confirmed.count !== plan.confirmIds.length) {
            throw new SettlementConflict();
          }
        }

        return {
          ok: true,
          linkedCount: plan.pairs.length,
          oneSidedCount: plan.externalIds.length,
          confirmedCount: rows.length,
        };
      },
      // Two overlapping finishes must not both succeed.
      { isolationLevel: "Serializable", maxWait: 5_000, timeout: 20_000 },
    );
  } catch (error) {
    if (error instanceof SettlementConflict || isWriteConflict(error)) {
      return { ok: false, message: CHANGED_MESSAGE };
    }
    throw error;
  }
}
