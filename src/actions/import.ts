"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import { parseBankCsv } from "@/lib/csv-import";
import { db } from "@/lib/db";
import { transactionFingerprint } from "@/lib/fingerprint";
import {
  importBatchIdSchema,
  importEntriesSchema,
  reviewDecisionsSchema,
  type ImportEntry,
} from "@/lib/validation/import";
import {
  insertImportedRows,
  settleImportBatch,
  type ImportRow,
} from "@/server/import";

export type ImportActionResult = {
  ok: boolean;
  message?: string;
  importedCount?: number;
  skippedCount?: number;
  batchId?: string;
};

export type ReviewOutcome = {
  ok: boolean;
  message?: string;
  /** Transfers linked (pairs of rows). */
  linkedCount?: number;
  /** Rows settled as an incoming or outgoing payment with no partner. */
  oneSidedCount?: number;
  /** Every row confirmed, both legs of each transfer included. */
  confirmedCount?: number;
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

  for (const entry of parsed.data) {
    if (!validIds.has(entry.accountId)) {
      return { ok: false, message: `${entry.fileName} is not for one of your accounts.` };
    }

    const result = parseBankCsv(entry.content);
    if (!result.ok) {
      return { ok: false, message: `${entry.fileName}: ${result.error}` };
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
  };
}

/**
 * Applies the review decisions for one import, all or nothing.
 *
 * Every row the review asked about needs exactly one decision. An `internal`
 * decision names the exact counterpart row and its account, and the two rows
 * must name each other with equal, opposite amounts in different accounts; both
 * legs then share a `transferGroupId` and are confirmed with no category (D32).
 * `incoming` and `outgoing` rows are confirmed as ordinary income/expense, and
 * the auto-confirmed `ordinary` rows are confirmed with them. A transfer is
 * never inferred from amount and date, and a stale, finished, incomplete or
 * contradictory review is rejected without writing anything — see
 * `settleImportBatch`.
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

  const parsedBatchId = importBatchIdSchema.safeParse(batchId);
  const parsedDecisions = reviewDecisionsSchema.safeParse(decisions);
  if (!parsedBatchId.success || !parsedDecisions.success) {
    return { ok: false, message: "That review could not be understood." };
  }

  const result = await settleImportBatch(
    householdId,
    parsedBatchId.data,
    parsedDecisions.data,
  );
  if (!result.ok) {
    return { ok: false, message: result.message };
  }

  revalidatePath("/transactions");
  revalidatePath("/import");
  return {
    ok: true,
    linkedCount: result.linkedCount,
    oneSidedCount: result.oneSidedCount,
    confirmedCount: result.confirmedCount,
  };
}
