/**
 * Budget arithmetic, pure and tested.
 *
 * A budget line lives on one category and, when that category has children,
 * "spent" rolls up the children's spend too (the Week 5 roll-up decision). This
 * module does the attribution: given each category's spend, the lines, and the
 * one-level category tree, it returns how much each line has spent and how much
 * spend is left uncovered — the "unbudgeted" figure.
 *
 * All amounts are positive integer cents: expenses are stored negative on a
 * transaction, and the caller negates once before calling this, so the maths
 * here reads as people think about budgets (allocated $400, spent $456).
 */

export type BudgetLineSpend = {
  lineCategoryId: string;
  /** The line's own spend plus every child's, in cents. */
  spentCents: number;
  /** Children with non-zero spend, for the inline drill-down. */
  childSpent: Array<{ categoryId: string; spentCents: number }>;
};

export type AttributeSpendResult = {
  lines: BudgetLineSpend[];
  /** Spend on categories no line covers, in cents. */
  unbudgetedCents: number;
};

/**
 * Attributes each category's spend to the line that covers it.
 *
 * A line on a category covers that category and its direct children (one level,
 * per the schema). A category is "unbudgeted" when no line covers it — neither a
 * line on itself nor a line on its parent. Children with zero spend are omitted
 * from `childSpent` so the drill-down lists only parts that actually moved.
 */
export function attributeSpend(
  spentByCategory: ReadonlyMap<string, number>,
  lines: ReadonlyArray<{ categoryId: string; allocatedCents: number }>,
  childrenOf: ReadonlyMap<string, string[]>,
): AttributeSpendResult {
  const covered = new Set<string>();

  const attributed: BudgetLineSpend[] = lines.map((line) => {
    const childIds = childrenOf.get(line.categoryId) ?? [];
    const childSpent = childIds
      .map((childId) => ({
        categoryId: childId,
        spentCents: spentByCategory.get(childId) ?? 0,
      }))
      .filter((child) => child.spentCents !== 0);

    const ownSpent = spentByCategory.get(line.categoryId) ?? 0;
    const spentCents =
      ownSpent + childSpent.reduce((total, child) => total + child.spentCents, 0);

    covered.add(line.categoryId);
    for (const childId of childIds) {
      covered.add(childId);
    }

    return { lineCategoryId: line.categoryId, spentCents, childSpent };
  });

  let unbudgetedCents = 0;
  for (const [categoryId, spent] of spentByCategory) {
    if (!covered.has(categoryId)) {
      unbudgetedCents += spent;
    }
  }

  return { lines: attributed, unbudgetedCents };
}

export type BudgetBarState = {
  /** Whole percentage, clamped to 0–100 for the bar width. */
  percent: number;
  overBudget: boolean;
};

/**
 * The two numbers a progress bar renders from. The over-budget state is a
 * boolean (paired with text in the UI) so colour is never the only signal.
 */
export function budgetBarState(
  allocatedCents: number,
  spentCents: number,
): BudgetBarState {
  const overBudget = spentCents > allocatedCents;
  if (allocatedCents <= 0) {
    return { percent: 0, overBudget };
  }
  const raw = Math.round((spentCents / allocatedCents) * 100);
  return { percent: Math.max(0, Math.min(100, raw)), overBudget };
}
