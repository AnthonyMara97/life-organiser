"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";

import { auth } from "@/lib/auth";
import { parseBankCsv, reconcileStatementBalance } from "@/lib/csv-import";
import { isoDay } from "@/lib/dates";
import { db } from "@/lib/db";
import { transactionFingerprint } from "@/lib/fingerprint";
import { normaliseMerchantKey } from "@/lib/merchant";
import { formatCents } from "@/lib/money";
import {
  importEntriesSchema,
  reviewDecisionsSchema,
  type ImportEntry,
} from "@/lib/validation/import";
import {
  classifyImportBatch,
  findTransferCounterpart,
  insertImportedRows,
  type ImportRow,
} from "@/server/import";
import { upsertMerchantRule } from "@/server/merchants";

export type ImportActionResult = {
  ok: boolean;
  message?: string;
  importedCount?: number;
  skippedCount?: number;
  batchId?: string;
  /** Rows the merchant chain auto-confirmed (rule match or ≥ 80%). */
  autoConfirmedCount?: number;
  /** Rows left in `needs_review` for the review screen. */
  needsReviewCount?: number;
  /** One per file whose running balance does not reconcile (never blocks). */
  warnings?: string[];
};

export type ReviewOutcome = {
  ok: boolean;
  message?: string;
  linkedCount?: number;
  oneSidedCount?: number;
  categorisedCount?: number;
};

/**
 * Imports one or more CSVs.
 *
 * The client reads each file and sends its text with the account it belongs to.
 * The server parses every file, computes a fingerprint per row, and inserts the
 * multiset difference (D31) so a repeated or overlapping export is a no-op.
 * Rows land as `needs_review`, then the merchant chain runs over them: an exact
 * rule match or a Jev confidence ≥ 80% auto-confirms, everything else stays in
 * `needs_review` with the guess pre-filled for the review screen.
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

  let autoConfirmedCount = 0;
  let needsReviewCount = 0;
  if (result.importedCount > 0) {
    const classification = await classifyImportBatch(
      householdId,
      userId,
      result.batchId,
    );
    autoConfirmedCount = classification.autoConfirmedCount;
    needsReviewCount = classification.needsReviewCount;
  }

  revalidatePath("/transactions");
  revalidatePath("/import");
  return {
    ok: true,
    importedCount: result.importedCount,
    skippedCount: result.skippedCount,
    batchId: result.batchId,
    autoConfirmedCount,
    needsReviewCount,
    warnings,
  };
}

/**
 * Applies the review decisions for one import.
 *
 * `internal` decisions link two transfer legs under a shared `transferGroupId`
 * and confirm both with no category (D32); a leg whose counterpart is missing
 * is confirmed one-sided. `categorised` decisions set the category and confirm
 * the row, then write the human-confirmed merchant → category mapping into
 * `MerchantRule` (the "remember" step, D39) — only a human confirmation becomes
 * a rule, never a bare Jev guess.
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
      merchant: true,
    },
  });

  const decisionById = new Map(
    parsed.data.map((decision) => [decision.id, decision]),
  );

  const handledRowIds = new Set<string>();
  let linkedCount = 0;
  let oneSidedCount = 0;
  let categorisedCount = 0;

  // 1. Internal transfers — link the two legs.
  for (const row of rows) {
    const decision = decisionById.get(row.id);
    if (!decision || decision.action !== "internal") continue;
    if (handledRowIds.has(row.id)) continue;

    const counterpartId = decision.counterpartyAccountId
      ? await findTransferCounterpart(
          householdId,
          {
            id: row.id,
            accountId: row.accountId,
            amountCents: row.amountCents,
            occurredOn: isoDay(row.occurredOn),
            importBatchId: row.importBatchId,
          },
          decision.counterpartyAccountId,
        )
      : null;

    if (counterpartId) {
      const groupId = randomUUID();
      await db.transaction.updateMany({
        where: { id: { in: [row.id, counterpartId] }, householdId, deletedAt: null },
        data: { transferGroupId: groupId, categoryId: null, status: "confirmed" },
      });
      handledRowIds.add(row.id);
      handledRowIds.add(counterpartId);
      linkedCount += 1;
    } else {
      // One-sided: the counterpart is not in this import — confirm it as a
      // transfer with no category rather than failing the whole review.
      await db.transaction.update({
        where: { id: row.id },
        data: { transferGroupId: null, categoryId: null, status: "confirmed" },
      });
      handledRowIds.add(row.id);
      oneSidedCount += 1;
    }
  }

  // 2. Categorised rows — set the category, confirm, and remember.
  for (const row of rows) {
    if (handledRowIds.has(row.id)) continue;
    const decision = decisionById.get(row.id);
    if (!decision || decision.action !== "categorised" || !decision.categoryId) {
      continue;
    }

    await db.transaction.update({
      where: { id: row.id },
      data: {
        categoryId: decision.categoryId,
        transferGroupId: null,
        status: "confirmed",
      },
    });

    if (row.merchant) {
      const merchantKey = normaliseMerchantKey(row.merchant);
      if (merchantKey) {
        await upsertMerchantRule({
          householdId,
          merchant: row.merchant,
          merchantKey,
          categoryId: decision.categoryId,
        });
      }
    }

    handledRowIds.add(row.id);
    categorisedCount += 1;
  }

  revalidatePath("/transactions");
  revalidatePath("/import");
  return { ok: true, linkedCount, oneSidedCount, categorisedCount };
}
