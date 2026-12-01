import { db } from "@/lib/db";
import { addDays, isoDay } from "@/lib/dates";
import {
  classifyImportedRow,
  isTransferLike,
  type AccountRef,
  type Classification,
  type RowRef,
} from "@/lib/transfer-detection";

/**
 * The import pipeline, server side.
 *
 * Parsing (src/lib/csv-import.ts) and transfer classification
 * (src/lib/transfer-detection.ts) are pure and tested. What lives here is the
 * part that touches the database: multiset-difference dedupe, creating the
 * `needs_review` rows and their `ImportBatch`, and assembling the review view.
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
 */
export async function listImportReview(
  householdId: string,
  batchId: string,
): Promise<ReviewRow[]> {
  const [rows, accounts, users] = await Promise.all([
    db.transaction.findMany({
      where: { householdId, importBatchId: batchId, deletedAt: null },
      orderBy: [{ occurredOn: "desc" }, { createdAt: "asc" }],
      select: {
        id: true,
        occurredOn: true,
        description: true,
        amountCents: true,
        accountId: true,
        account: { select: { name: true } },
      },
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

  const refs: AccountRef[] = accounts.map((account) => ({
    id: account.id,
    name: account.name,
    bankRef: account.bankRef,
  }));

  const batchRows: RowRef[] = rows.map((row) => ({
    accountId: row.accountId,
    description: row.description,
    amountCents: row.amountCents,
    occurredOn: isoDay(row.occurredOn),
  }));

  // Surnames of the household members, used only to raise the confidence of an
  // amount-and-date match. Derived from the last word of each user's name.
  const memberSurnames = users
    .map((user) => (user.name ?? "").trim().split(/\s+/).pop() ?? "")
    .map((surname) => surname.toLowerCase())
    .filter((surname) => surname.length >= 3);

  return rows.map((row) => ({
    id: row.id,
    occurredOn: isoDay(row.occurredOn),
    description: row.description,
    amountCents: row.amountCents,
    accountId: row.accountId,
    accountName: row.account.name,
    classification: classifyImportedRow(
      {
        accountId: row.accountId,
        description: row.description,
        amountCents: row.amountCents,
        occurredOn: isoDay(row.occurredOn),
      },
      refs,
      batchRows,
      memberSurnames,
    ),
  }));
}

/**
 * Finds the other leg of a transfer: a live, not-yet-linked row in the chosen
 * counterparty account with the opposite sign, the same amount and a date
 * within three days, from the same import batch. Returns its id or null.
 */
export async function findTransferCounterpart(
  householdId: string,
  row: {
    id: string;
    accountId: string;
    amountCents: number;
    occurredOn: string;
    importBatchId: string | null;
  },
  counterpartyAccountId: string,
): Promise<string | null> {
  const candidates = await db.transaction.findMany({
    where: {
      householdId,
      accountId: counterpartyAccountId,
      amountCents: -row.amountCents,
      occurredOn: {
        gte: new Date(`${addDays(row.occurredOn, -3)}T00:00:00.000Z`),
        lte: new Date(`${addDays(row.occurredOn, 3)}T00:00:00.000Z`),
      },
      deletedAt: null,
      transferGroupId: null,
      id: { not: row.id },
      ...(row.importBatchId ? { importBatchId: row.importBatchId } : {}),
    },
    select: { id: true, description: true, occurredOn: true },
  });

  const rowMs = new Date(`${row.occurredOn}T00:00:00.000Z`).getTime();

  // A genuine transfer's counterpart is itself money moving, never a merchant
  // purchase that happens to match on amount and date (Issue 2). When several
  // legs qualify, the closest date wins — never an arbitrary "first" match.
  const counterpart = candidates
    .filter((candidate) => isTransferLike(candidate.description))
    .sort((a, b) => {
      const aMs = new Date(`${isoDay(a.occurredOn)}T00:00:00.000Z`).getTime();
      const bMs = new Date(`${isoDay(b.occurredOn)}T00:00:00.000Z`).getTime();
      return Math.abs(aMs - rowMs) - Math.abs(bMs - rowMs);
    })[0];

  return counterpart?.id ?? null;
}
