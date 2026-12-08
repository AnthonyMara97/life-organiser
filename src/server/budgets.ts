import { attributeSpend } from "@/lib/budget-maths";
import { db } from "@/lib/db";
import { addMonthsClamped, formatMonthLabel, monthBounds } from "@/lib/dates";
import { liveTransactionWhere } from "@/server/transactions";

/**
 * The budget screen's data, computed at read time.
 *
 * A budget "month" is one `BudgetPeriod` whose `startsOn` is the first of the
 * month (D23: one per calendar month; the schema's explicit range just keeps the
 * length a configuration detail). Actuals are never stored — "spent" is the sum
 * of live transactions per category, rolled up from children to parent by
 * `attributeSpend` (the Week 5 roll-up decision). Both ledger tiers count, per
 * the dashboard's Week 4 decision: a landed row is real money, reviewed or not.
 */

export type BudgetLineView = {
  lineId: string;
  categoryId: string;
  categoryName: string;
  allocatedCents: number;
  /** Rolled-up spend: the category plus its children, positive cents. */
  spentCents: number;
  remainingCents: number;
  overBudget: boolean;
  children: Array<{ categoryId: string; name: string; spentCents: number }>;
};

export type BudgetOverview = {
  period: {
    id: string;
    label: string;
    startsOn: string;
    endsOn: string;
  } | null;
  /** The previous month's period, if any, for "copy last month". */
  canCopyFrom: { month: string; label: string } | null;
  lines: BudgetLineView[];
  unbudgetedCents: number;
  totalAllocatedCents: number;
  totalSpentCents: number;
  /** Active expense categories a line could still be added to. */
  availableCategories: Array<{ id: string; name: string }>;
};

export async function getBudgetOverview(
  householdId: string,
  month: string,
): Promise<BudgetOverview> {
  const { start, end } = monthBounds(month);
  const prevStart = addMonthsClamped(start, -1);
  const startDate = new Date(`${start}T00:00:00.000Z`);
  const endDate = new Date(`${end}T00:00:00.000Z`);
  const prevStartDate = new Date(`${prevStart}T00:00:00.000Z`);

  const [period, previous, categories, spentRows] = await Promise.all([
    db.budgetPeriod.findFirst({
      where: { householdId, startsOn: startDate },
      include: {
        lines: { include: { category: { select: { name: true } } } },
      },
    }),
    db.budgetPeriod.findFirst({
      where: { householdId, startsOn: prevStartDate },
      select: { startsOn: true },
    }),
    db.category.findMany({
      where: { householdId },
      select: {
        id: true,
        name: true,
        kind: true,
        parentId: true,
        archivedAt: true,
      },
    }),
    db.transaction.groupBy({
      by: ["categoryId"],
      where: {
        ...liveTransactionWhere(householdId),
        occurredOn: { gte: startDate, lte: endDate },
        categoryId: { not: null },
        transferGroupId: null,
      },
      _sum: { amountCents: true },
    }),
  ]);

  const expenseCategories = categories.filter(
    (category) => category.kind === "expense",
  );
  const expenseIds = new Set(expenseCategories.map((category) => category.id));

  // Spend in positive cents: expenses are stored negative, so negate once at
  // this boundary. Only expense categories count — income is not "spending".
  const spentByCategory = new Map<string, number>();
  for (const row of spentRows) {
    if (row.categoryId == null || !expenseIds.has(row.categoryId)) {
      continue;
    }
    const sum = row._sum.amountCents ?? 0;
    spentByCategory.set(row.categoryId, Math.max(0, -sum));
  }

  const childrenOf = new Map<string, string[]>();
  for (const category of expenseCategories) {
    if (category.parentId) {
      const list = childrenOf.get(category.parentId) ?? [];
      list.push(category.id);
      childrenOf.set(category.parentId, list);
    }
  }

  const lines = period?.lines ?? [];
  const { lines: attributed, unbudgetedCents } = attributeSpend(
    spentByCategory,
    lines.map((line) => ({
      categoryId: line.categoryId,
      allocatedCents: line.allocatedCents,
    })),
    childrenOf,
  );

  const spendByLine = new Map(
    attributed.map((attr) => [attr.lineCategoryId, attr]),
  );
  const nameById = new Map(categories.map((category) => [category.id, category.name]));

  const lineViews: BudgetLineView[] = lines
    .map((line) => {
      const attr = spendByLine.get(line.categoryId) ?? {
        spentCents: 0,
        childSpent: [],
      };
      const spentCents = attr.spentCents;
      return {
        lineId: line.id,
        categoryId: line.categoryId,
        categoryName: line.category.name,
        allocatedCents: line.allocatedCents,
        spentCents,
        remainingCents: line.allocatedCents - spentCents,
        overBudget: spentCents > line.allocatedCents,
        children: attr.childSpent.map((child) => ({
          categoryId: child.categoryId,
          name: nameById.get(child.categoryId) ?? "Unknown",
          spentCents: child.spentCents,
        })),
      };
    })
    .sort((a, b) => a.categoryName.localeCompare(b.categoryName));

  const totalAllocatedCents = lineViews.reduce(
    (total, line) => total + line.allocatedCents,
    0,
  );
  const totalSpentCents = lineViews.reduce(
    (total, line) => total + line.spentCents,
    0,
  );

  // The add-a-line picker: active expense categories not already budgeted and
  // not in conflict — a category whose parent or child already has a line would
  // double-count, so it is left out (the one-level-per-tree convention).
  const linedCategoryIds = new Set(lines.map((line) => line.categoryId));
  const availableCategories = expenseCategories
    .filter((category) => category.archivedAt === null)
    .filter((category) => !linedCategoryIds.has(category.id))
    .filter(
      (category) =>
        !(category.parentId && linedCategoryIds.has(category.parentId)),
    )
    .filter(
      (category) =>
        !(childrenOf.get(category.id) ?? []).some((childId) =>
          linedCategoryIds.has(childId),
        ),
    )
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((category) => ({ id: category.id, name: category.name }));

  return {
    period: period
      ? {
          id: period.id,
          label: period.label,
          startsOn: start,
          endsOn: end,
        }
      : null,
    canCopyFrom: previous
      ? {
          month: prevStart.slice(0, 7),
          label: formatMonthLabel(prevStart.slice(0, 7)),
        }
      : null,
    lines: lineViews,
    unbudgetedCents,
    totalAllocatedCents,
    totalSpentCents,
    availableCategories,
  };
}
