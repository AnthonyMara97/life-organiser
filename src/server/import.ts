import { db } from "@/lib/db";
import { addDays, isoDay } from "@/lib/dates";
import {
  classifyImportedRow,
  isTransferLike,
  type AccountRef,
  type Classification,
  type RowRef,
} from "@/lib/transfer-detection";
import {
  classifyMerchant,
  CONFIRMATION_THRESHOLD,
  listMerchantRules,
  type CategoryChoice,
} from "@/server/merchants";

/**
 * The import pipeline, server side.
 *
 * Parsing (src/lib/csv-import.ts) and transfer classification
 * (src/lib/transfer-detection.ts) are pure and tested. What lives here is the
 * part that touches the database: multiset-difference dedupe, creating the
 * `needs_review` rows and their `ImportBatch`, running the merchant chain over
 * them (D39–D42), and assembling the review view.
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

/** Runs `fn` over `items` with at most `limit` invocations in flight. */
async function mapConcurrent<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let index = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (index < items.length) {
        const i = index;
        index += 1;
        results[i] = await fn(items[i]);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

export type ClassifyResult = {
  /** Rows the chain auto-confirmed (exact rule match or ≥ the 80% gate). */
  autoConfirmedCount: number;
  /** Rows left in `needs_review` with Jev's guess pre-filled. */
  needsReviewCount: number;
  /** Transfer legs (paired by the review screen, never categorised). */
  transferCount: number;
  /** Rows where Jev/look-up failed — left for the human, no guess. */
  failedCount: number;
};

/**
 * Runs the merchant chain over every row of one import and updates each row in
 * place: an exact rule match or a Jev confidence ≥ 80% auto-confirms (sets the
 * merchant + category and marks it `confirmed`); anything below stays
 * `needs_review` with the guess pre-filled. Internal-transfer legs are left
 * untouched for the review screen to pair (D32 — a transfer leg has no
 * category).
 */
export async function classifyImportBatch(
  householdId: string,
  userId: string,
  batchId: string,
): Promise<ClassifyResult> {
  const [rows, accounts, users, categories, rules] = await Promise.all([
    db.transaction.findMany({
      where: { householdId, importBatchId: batchId, deletedAt: null },
      select: {
        id: true,
        accountId: true,
        description: true,
        amountCents: true,
        occurredOn: true,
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
    db.category.findMany({
      where: { householdId, archivedAt: null },
      select: {
        id: true,
        name: true,
        kind: true,
        parent: { select: { name: true } },
      },
    }),
    listMerchantRules(householdId),
  ]);

  const accountRefs: AccountRef[] = accounts.map((account) => ({
    id: account.id,
    name: account.name,
    bankRef: account.bankRef,
  }));
  const categoryChoices: CategoryChoice[] = categories.map((category) => ({
    id: category.id,
    name: category.name,
    kind: category.kind,
    parentName: category.parent?.name ?? null,
  }));
  const knownMerchants = rules.map(
    (rule) => `${rule.merchant} → ${rule.categoryName}`,
  );
  const memberSurnames = users
    .map((user) => (user.name ?? "").trim().split(/\s+/).pop() ?? "")
    .map((surname) => surname.toLowerCase())
    .filter((surname) => surname.length >= 3);

  const batchRows: RowRef[] = rows.map((row) => ({
    accountId: row.accountId,
    description: row.description,
    amountCents: row.amountCents,
    occurredOn: isoDay(row.occurredOn),
  }));

  let autoConfirmedCount = 0;
  let needsReviewCount = 0;
  let transferCount = 0;
  let failedCount = 0;

  const updates = await mapConcurrent(rows, 8, async (row) => {
    const classification = classifyImportedRow(
      {
        accountId: row.accountId,
        description: row.description,
        amountCents: row.amountCents,
        occurredOn: isoDay(row.occurredOn),
      },
      accountRefs,
      batchRows,
      memberSurnames,
    );

    if (classification.kind === "internal") {
      transferCount += 1;
      return null;
    }

    try {
      const resolution = await classifyMerchant(
        { householdId, userId },
        { description: row.description, amountCents: row.amountCents },
        categoryChoices,
        knownMerchants,
      );
      // A transfer-like row (money-movement rails with no counterpart found)
      // is never auto-confirmed on Jev's word alone: "TFR"/"auto payment"
      // markers name the rails, not a merchant, and Jev reads "Westpac Bus" as
      // a bus fare. Only a human-confirmed rule match auto-confirms those;
      // otherwise they wait for the review screen.
      const confirmed =
        resolution.source === "rule" ||
        (classification.kind === "ordinary" &&
          resolution.confidence >= CONFIRMATION_THRESHOLD);
      if (confirmed) autoConfirmedCount += 1;
      else needsReviewCount += 1;
      return {
        id: row.id,
        merchant: resolution.merchant,
        categoryId: resolution.categoryId,
        status: confirmed ? ("confirmed" as const) : ("needs_review" as const),
      };
    } catch {
      failedCount += 1;
      return {
        id: row.id,
        merchant: null,
        categoryId: null,
        status: "needs_review" as const,
      };
    }
  });

  for (const update of updates) {
    if (!update) continue;
    await db.transaction.update({
      where: { id: update.id },
      data: {
        merchant: update.merchant,
        categoryId: update.categoryId,
        status: update.status,
      },
    });
  }

  return {
    autoConfirmedCount,
    needsReviewCount,
    transferCount,
    failedCount,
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
  status: "needs_review" | "confirmed";
  /** The merchant the chain settled on (guess, pre-filled for review). */
  merchant: string | null;
  /** The category the chain settled on (guess, pre-filled for review). */
  categoryId: string | null;
  categoryName: string | null;
};

/**
 * The rows of one import, each classified against the whole batch and the
 * household's accounts. The classification is recomputed from the stored
 * description — it is never persisted, so a reload derives it fresh. The
 * merchant + category are the guesses the import chain wrote to each row.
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
        merchant: true,
        categoryId: true,
        status: true,
        account: { select: { name: true } },
        category: { select: { name: true } },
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
    status: row.status,
    merchant: row.merchant,
    categoryId: row.categoryId,
    categoryName: row.category?.name ?? null,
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
