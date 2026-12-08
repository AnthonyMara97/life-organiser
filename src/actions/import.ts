"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";

import { auth } from "@/lib/auth";
import { parseBankCsv, reconcileStatementBalance } from "@/lib/csv-import";
import { isoDay } from "@/lib/dates";
import { db } from "@/lib/db";
import { transactionFingerprint } from "@/lib/fingerprint";
import { formatCents } from "@/lib/money";
import {
  importEntriesSchema,
  reviewDecisionsSchema,
  type ImportEntry,
} from "@/lib/validation/import";
import {
  findTransferCounterpart,
  insertImportedRows,
  type ImportRow,
} from "@/server/import";

export type ImportActionResult = {
  ok: boolean;
  message?: string;
  importedCount?: number;
  skippedCount?: number;
  batchId?: string;
  /** One per file whose running balance does not reconcile (never blocks). */
  warnings?: string[];
};

export type ReviewOutcome = {
  ok: boolean;
  message?: string;
  linkedCount?: number;
  oneSidedCount?: number;
};

/**
 * Imports one or more CSVs.
 *
 * The client reads each file and sends its text with the account it belongs to.
 * The server parses every file, computes a fingerprint per row, and inserts the
 * multiset difference (D31) so a repeated or overlapping export is a no-op.
 * Rows land as `needs_review` with no category; the review screen resolves the
 * transfers.
 */
export async function importCsvRows(
  entries: ImportEntry[],
): Promise<ImportActionResult> {
  const session = await auth();
  const householdId = session?.user?.householdId;
  const userId = session?.user?.id;

  if (!householdId || !userId) {
    return { ok: false, message: "Your session expired. Sign in again." };
  }

  const parsed = importEntriesSchema.safeParse(entries);
  if (!parsed.success) {
    return { ok: false, message: "That import could not be understood." };
  }

  const accountIds = [...new Set(parsed.data.map((entry) => entry.accountId))];
  const accounts = await db.account.findMany({
    where: { householdId, id: { in: accountIds }, archivedAt: null },
    select: { id: true },
  });
  const validIds = new Set(accounts.map((account) => account.id));

  const rows: ImportRow[] = [];
  const warnings: string[] = [];

  for (const entry of parsed.data) {
    if (!validIds.has(entry.accountId)) {
      return { ok: false, message: `${entry.fileName} is not for one of your accounts.` };
    }

    const result = parseBankCsv(entry.content);
    if (!result.ok) {
      return { ok: false, message: `${entry.fileName}: ${result.error}` };
    }

    // FIN-8 balance check: the statement is verified against itself before any
    // row is stored. A mismatch is a warning, never a refusal — the rows still
    // land as `needs_review` for the human to eyeball.
    const balanceCheck = reconcileStatementBalance(result.rows);
    if (balanceCheck.kind === "mismatch") {
      warnings.push(
        `${entry.fileName}: the running balance doesn't reconcile — expected ${formatCents(
          balanceCheck.expectedClosingCents,
        )}, but the file ends at ${formatCents(balanceCheck.closingCents)}.`,
      );
    }

    for (const row of result.rows) {
      rows.push({
        accountId: entry.accountId,
        occurredOn: row.occurredOn,
        description: row.description,
        amountCents: row.amountCents,
        fingerprint: transactionFingerprint(
          entry.accountId,
          row.occurredOn,
          row.amountCents,
          row.description,
        ),
      });
    }
  }

  if (rows.length === 0) {
    return { ok: false, message: "No transactions were found in those files." };
  }

  const fileName =
    parsed.data.length === 1
      ? parsed.data[0].fileName
      : `${parsed.data.length} files`;

  const result = await insertImportedRows(householdId, userId, fileName, rows);

  revalidatePath("/transactions");
  revalidatePath("/import");
  return {
    ok: true,
    importedCount: result.importedCount,
    skippedCount: result.skippedCount,
    batchId: result.batchId,
    warnings,
  };
}

/**
 * Applies the review decisions for one import.
 *
 * Internal transfers are linked first: the row and its matched leg get a shared
 * `transferGroupId` and both become `confirmed` with no category (D32). Rows the
 * reviewer marked `incoming` or `outgoing` (one-sided) are confirmed as ordinary
 * income/expense, and every row without a decision — the auto-confirmed
 * `ordinary` rows — is confirmed too. The counterpart leg must be in the same
 * batch and still unlinked — a transfer is never paired on amount and date
 * alone.
 */
export async function finishImportReview(
  batchId: string,
  decisions: unknown,
): Promise<ReviewOutcome> {
  const session = await auth();
  const householdId = session?.user?.householdId;

  if (!householdId) {
    return { ok: false, message: "Your session expired. Sign in again." };
  }

  const parsed = reviewDecisionsSchema.safeParse(decisions);
  if (!parsed.success) {
    return { ok: false, message: "That review could not be understood." };
  }

  const batch = await db.importBatch.findFirst({
    where: { id: batchId, householdId },
    select: { id: true },
  });
  if (!batch) {
    return { ok: false, message: "That import no longer exists." };
  }

  const rows = await db.transaction.findMany({
    where: { householdId, importBatchId: batch.id, deletedAt: null },
    select: {
      id: true,
      accountId: true,
      amountCents: true,
      occurredOn: true,
      importBatchId: true,
    },
  });

  const decisionById = new Map(parsed.data.map((decision) => [decision.id, decision]));

  const linkedRowIds = new Set<string>();
  let linkedCount = 0;
  let oneSidedCount = 0;

  for (const row of rows) {
    const decision = decisionById.get(row.id);
    if (
      !decision ||
      decision.action !== "internal" ||
      !decision.counterpartyAccountId
    ) {
      continue;
    }
    if (linkedRowIds.has(row.id)) {
      continue;
    }

    const counterpartId = await findTransferCounterpart(
      householdId,
      {
        id: row.id,
        accountId: row.accountId,
        amountCents: row.amountCents,
        occurredOn: isoDay(row.occurredOn),
        importBatchId: row.importBatchId,
      },
      decision.counterpartyAccountId,
    );

    if (!counterpartId) {
      // The counterpart leg isn't in this import — the money went to an account
      // we don't track (business, a second account) or it's an external payment
      // re-classified as internal. Keep the row as a one-sided (uncategorised)
      // entry rather than failing the whole review.
      oneSidedCount += 1;
      continue;
    }

    const groupId = randomUUID();
    await db.transaction.updateMany({
      where: { id: { in: [row.id, counterpartId] }, householdId, deletedAt: null },
      data: { transferGroupId: groupId, categoryId: null, status: "confirmed" },
    });

    linkedRowIds.add(row.id);
    linkedRowIds.add(counterpartId);
    linkedCount += 1;
  }

  const toConfirm = rows
    .filter((row) => !linkedRowIds.has(row.id))
    .map((row) => row.id);

  if (toConfirm.length > 0) {
    await db.transaction.updateMany({
      where: { id: { in: toConfirm }, householdId, deletedAt: null },
      data: { status: "confirmed" },
    });
  }

  revalidatePath("/transactions");
  revalidatePath("/import");
  return { ok: true, linkedCount, oneSidedCount };
}
