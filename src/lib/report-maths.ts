/**
 * Report arithmetic, pure and tested.
 *
 * The reports screen turns a month of transactions into answers. The parts that
 * are pure — the six-month window and rolling subcategory spend up to its
 * top-level category — live here so they can be tested without a database.
 * Everything takes amounts already in positive integer cents: the caller
 * negates expenses once at the query boundary, exactly like `budget-maths`.
 */

import { addMonthsClamped } from "@/lib/dates";

/**
 * The six calendar months ending at `endMonth`, oldest first, as "YYYY-MM".
 *
 * A trend over six months includes the current one, so the window starts five
 * months back. `addMonthsClamped` (not plain subtraction) keeps the arithmetic
 * correct across year boundaries and never produces a month like "13".
 */
export function lastSixMonths(endMonth: string): string[] {
  const months: string[] = [];
  let month = addMonthsClamped(`${endMonth}-01`, -5).slice(0, 7);

  for (let i = 0; i < 6; i += 1) {
    months.push(month);
    month = addMonthsClamped(`${month}-01`, 1).slice(0, 7);
  }

  return months;
}

export type CategoryNode = {
  id: string;
  name: string;
  parentId: string | null;
};

export type CategorySpend = {
  id: string;
  name: string;
  spendCents: number;
};

/**
 * Rolls each category's spend up to its top-level category, sorted by spend.
 *
 * The category tree is one level of subcategories, so "Groceries" with children
 * "Fruit" and "Veg" is reported as one line whose spend is the three sums added
 * together. A flat category is its own top level. Spend of zero is dropped, so
 * a category that nets to nothing (a refund cancelling a purchase) never shows
 * as an empty bar.
 */
export function rollUpCategorySpend(
  nodes: CategoryNode[],
  spendByCategoryId: ReadonlyMap<string, number>,
): CategorySpend[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));

  // Follow parent links to the top-level ancestor. The schema guarantees one
  // level, but the loop tolerates a deeper tree and guards against a missing
  // parent by treating the node as its own top level.
  const topOf = (id: string): string => {
    let current = id;
    for (let i = 0; i < 10; i += 1) {
      const parentId = byId.get(current)?.parentId;
      if (!parentId || !byId.has(parentId)) {
        break;
      }
      current = parentId;
    }
    return current;
  };

  const rollup = new Map<string, number>();
  for (const [id, spendCents] of spendByCategoryId) {
    if (spendCents <= 0) {
      continue;
    }
    const node = byId.get(id);
    if (!node) {
      continue; // an income category, or one not in this household's tree
    }
    const top = topOf(id);
    rollup.set(top, (rollup.get(top) ?? 0) + spendCents);
  }

  return [...rollup.entries()]
    .map(([id, spendCents]) => ({
      id,
      name: byId.get(id)?.name ?? "Unknown",
      spendCents,
    }))
    .sort((a, b) => b.spendCents - a.spendCents || a.name.localeCompare(b.name));
}
