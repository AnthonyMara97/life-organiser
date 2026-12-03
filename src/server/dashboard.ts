import { db } from "@/lib/db";
import { isoDay, monthBounds } from "@/lib/dates";
import {
  summariseTransferPairs,
  type TransferPairSummary,
} from "@/lib/transfer-pairs";
import { liveTransactionWhere } from "@/server/transactions";

/**
 * Dashboard data, computed at read time.
 *
 * There is no "balance" or "total" column anywhere: every figure below is a
 * sum or count over live transactions, so it can never drift out of sync with
 * the ledger (the derived-data rule, D4). Two rules follow from the Week 4
 * ledger decision:
 *
 * - Every aggregate counts both tiers — `needs_review` and `confirmed` — and
 *   filters only `deletedAt: null`. The dashboard shows the real month the
 *   moment a CSV lands, not a vetted subset; the "needs attention" counts make
 *   the unvetted slice visible.
 * - A transfer leg (`transferGroupId` set) is never income or expense, so every
 *   in/out/net total excludes it. Its money has not left the household.
 */

export type MonthOverview = {
  inCents: number; // sum of positive ordinary amounts
  outCents: number; // sum of negative ordinary amounts (≤ 0)
  netCents: number; // in + out
};

export type OutstandingCounts = {
  uncategorisedCount: number; // confirmed, non-transfer, still no category
  awaitingReviewCount: number; // rows still `needs_review`
};

export type RecentActivityRow = {
  id: string;
  occurredOn: string;
  description: string;
  amountCents: number;
  accountName: string;
  categoryName: string | null;
  status: "needs_review" | "confirmed";
};

function occurredOnRange(month: string): { gte: Date; lte: Date } {
  const { start, end } = monthBounds(month);
  return {
    gte: new Date(`${start}T00:00:00.000Z`),
    lte: new Date(`${end}T00:00:00.000Z`),
  };
}

/** Money in, money out and net for one month, transfer legs excluded. */
export async function getMonthOverview(
  householdId: string,
  month: string,
): Promise<MonthOverview> {
  const where = {
    ...liveTransactionWhere(householdId),
    occurredOn: occurredOnRange(month),
    transferGroupId: null,
  };

  // Two aggregates rather than one: Prisma's `_sum` cannot split by sign, and
  // fetching every row to sum in JavaScript would scale with the month's size.
  const [inAgg, outAgg] = await Promise.all([
    db.transaction.aggregate({
      where: { ...where, amountCents: { gt: 0 } },
      _sum: { amountCents: true },
    }),
    db.transaction.aggregate({
      where: { ...where, amountCents: { lt: 0 } },
      _sum: { amountCents: true },
    }),
  ]);

  const inCents = inAgg._sum.amountCents ?? 0;
  const outCents = outAgg._sum.amountCents ?? 0;
  return { inCents, outCents, netCents: inCents + outCents };
}

/**
 * The two housekeeping counts the dashboard surfaces.
 *
 * "Uncategorised" is `confirmed` rows with no category — the rows that have
 * passed review but still need filing. A `needs_review` row is not counted
 * here: it is already surfaced as "awaiting review", and counting it in both
 * would double-count one piece of outstanding work. Both are all-time, because
 * a one-sided transfer from a previous month stays outstanding until Anthony
 * files it.
 */
export async function getOutstandingCounts(
  householdId: string,
): Promise<OutstandingCounts> {
  const [uncategorisedCount, awaitingReviewCount] = await Promise.all([
    db.transaction.count({
      where: {
        ...liveTransactionWhere(householdId),
        transferGroupId: null,
        categoryId: null,
        status: "confirmed",
      },
    }),
    db.transaction.count({
      where: { ...liveTransactionWhere(householdId), status: "needs_review" },
    }),
  ]);

  return { uncategorisedCount, awaitingReviewCount };
}

/** The most recent ordinary rows, newest first. */
export async function getRecentActivity(
  householdId: string,
  limit = 6,
): Promise<RecentActivityRow[]> {
  const rows = await db.transaction.findMany({
    where: { ...liveTransactionWhere(householdId), transferGroupId: null },
    orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }],
    take: limit,
    select: {
      id: true,
      occurredOn: true,
      description: true,
      amountCents: true,
      status: true,
      account: { select: { name: true } },
      category: { select: { name: true } },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    occurredOn: isoDay(row.occurredOn),
    description: row.description,
    amountCents: row.amountCents,
    accountName: row.account.name,
    categoryName: row.category?.name ?? null,
    status: row.status,
  }));
}

/** The transfer pairs for one month, each reduced to amount + two accounts. */
export async function listTransferPairs(
  householdId: string,
  month: string,
): Promise<TransferPairSummary[]> {
  const rows = await db.transaction.findMany({
    where: {
      ...liveTransactionWhere(householdId),
      transferGroupId: { not: null },
      occurredOn: occurredOnRange(month),
    },
    select: {
      transferGroupId: true,
      amountCents: true,
      occurredOn: true,
      account: { select: { name: true } },
    },
  });

  return summariseTransferPairs(
    rows.map((row) => ({
      groupId: row.transferGroupId as string,
      amountCents: row.amountCents,
      accountName: row.account.name,
      occurredOn: isoDay(row.occurredOn),
    })),
  );
}
