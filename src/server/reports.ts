import { db } from "@/lib/db";
import { addMonthsClamped, monthBounds } from "@/lib/dates";
import { lastSixMonths, rollUpCategorySpend } from "@/lib/report-maths";
import { getMonthOverview } from "@/server/dashboard";
import { liveTransactionWhere } from "@/server/transactions";

/**
 * The reports screen's data, computed at read time.
 *
 * Reports are aggregates over the same live transactions as the dashboard and
 * budgets: both ledger tiers count, deleted rows are excluded, and transfer
 * legs are never income or expense. Nothing here is stored — every figure is a
 * sum at read time, so a report can never drift from the ledger.
 */

export type CategorySpendRow = {
  name: string;
  spendCents: number;
  /** Whole percentage of the month's total spend, for the breakdown (D37). */
  percent: number;
};

export type SpendByCategory = {
  rows: CategorySpendRow[];
  totalCents: number;
};

export type TrendPoint = {
  key: string;
  label: string;
  inCents: number;
  /** Stored positive: the magnitude of money out, for charting. */
  outCents: number;
  netCents: number;
};

export type SixMonthTrend = { points: TrendPoint[] };

export type ComparisonRow = {
  name: string;
  thisMonthCents: number;
  lastMonthCents: number;
};

export type MonthComparison = {
  rows: ComparisonRow[];
  thisNetCents: number;
  lastNetCents: number;
};

/** The short month label on a chart axis: "Jun", "Jul", "Nov". */
function shortMonth(month: string): string {
  return new Intl.DateTimeFormat("en-AU", {
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00.000Z`));
}

/**
 * One month's spend per top-level category, sorted by spend descending.
 *
 * Spend is expense-category money out, in positive cents. The query sums the
 * whole month's amounts per category and negates once here (a refund on a
 * category simply reduces its spend), then `rollUpCategorySpend` folds
 * subcategories into their parents — the same roll-up the budgets screen uses
 * (D37), so the two screens never disagree.
 */
async function topLevelSpend(
  householdId: string,
  month: string,
): Promise<Array<{ id: string; name: string; spendCents: number }>> {
  const { start, end } = monthBounds(month);
  const occurredOn = {
    gte: new Date(`${start}T00:00:00.000Z`),
    lte: new Date(`${end}T00:00:00.000Z`),
  };

  const [categories, grouped] = await Promise.all([
    db.category.findMany({
      where: { householdId, kind: "expense" },
      select: { id: true, name: true, parentId: true },
    }),
    db.transaction.groupBy({
      by: ["categoryId"],
      where: {
        ...liveTransactionWhere(householdId),
        occurredOn,
        categoryId: { not: null },
        transferGroupId: null,
      },
      _sum: { amountCents: true },
    }),
  ]);

  const spend = new Map<string, number>();
  for (const row of grouped) {
    if (row.categoryId != null) {
      spend.set(row.categoryId, Math.max(0, -(row._sum.amountCents ?? 0)));
    }
  }

  return rollUpCategorySpend(
    categories.map((category) => ({
      id: category.id,
      name: category.name,
      parentId: category.parentId,
    })),
    spend,
  );
}

export async function getSpendByCategory(
  householdId: string,
  month: string,
): Promise<SpendByCategory> {
  const top = await topLevelSpend(householdId, month);
  const totalCents = top.reduce((total, row) => total + row.spendCents, 0);

  return {
    totalCents,
    rows: top.map((row) => ({
      name: row.name,
      spendCents: row.spendCents,
      percent:
        totalCents > 0 ? Math.round((row.spendCents / totalCents) * 100) : 0,
    })),
  };
}

export async function getSixMonthTrend(
  householdId: string,
  month: string,
): Promise<SixMonthTrend> {
  const months = lastSixMonths(month);

  // Reuse the dashboard's month overview rather than a second aggregate path,
  // so the trend's In/Out/Net always matches the dashboard for the same month.
  const overviews = await Promise.all(
    months.map((key) => getMonthOverview(householdId, key)),
  );

  return {
    points: months.map((key, index) => ({
      key,
      label: shortMonth(key),
      inCents: overviews[index].inCents,
      outCents: -overviews[index].outCents,
      netCents: overviews[index].netCents,
    })),
  };
}

export async function getMonthComparison(
  householdId: string,
  month: string,
): Promise<MonthComparison> {
  const lastMonth = addMonthsClamped(`${month}-01`, -1).slice(0, 7);

  const [thisRows, lastRows, thisOverview, lastOverview] = await Promise.all([
    topLevelSpend(householdId, month),
    topLevelSpend(householdId, lastMonth),
    getMonthOverview(householdId, month),
    getMonthOverview(householdId, lastMonth),
  ]);

  const thisMap = new Map(thisRows.map((row) => [row.id, row.spendCents]));
  const lastMap = new Map(lastRows.map((row) => [row.id, row.spendCents]));
  const names = new Map<string, string>();
  for (const row of thisRows) {
    names.set(row.id, row.name);
  }
  for (const row of lastRows) {
    if (!names.has(row.id)) {
      names.set(row.id, row.name);
    }
  }

  const ids = new Set([...thisMap.keys(), ...lastMap.keys()]);
  const rows = [...ids]
    .map((id) => ({
      name: names.get(id) ?? "Unknown",
      thisMonthCents: thisMap.get(id) ?? 0,
      lastMonthCents: lastMap.get(id) ?? 0,
    }))
    .sort(
      (a, b) =>
        b.thisMonthCents - a.thisMonthCents || a.name.localeCompare(b.name),
    );

  return {
    rows,
    thisNetCents: thisOverview.netCents,
    lastNetCents: lastOverview.netCents,
  };
}
