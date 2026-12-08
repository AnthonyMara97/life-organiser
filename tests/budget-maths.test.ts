import { describe, expect, it } from "vitest";

import { attributeSpend, budgetBarState } from "../src/lib/budget-maths";

describe("attributeSpend", () => {
  it("rolls a parent line up over its children", () => {
    const spentByCategory = new Map([
      ["utilities", 0],
      ["electricity", 12000],
      ["gas", 4000],
      ["water", 3000],
    ]);
    const lines = [{ categoryId: "utilities", allocatedCents: 30000 }];
    const childrenOf = new Map([
      ["utilities", ["electricity", "gas", "water"]],
    ]);

    const result = attributeSpend(spentByCategory, lines, childrenOf);

    expect(result.lines[0].spentCents).toBe(19000);
    expect(result.unbudgetedCents).toBe(0);
  });

  it("treats a category with no line as unbudgeted", () => {
    const spentByCategory = new Map([
      ["groceries", 50000],
      ["eating-out", 20000],
    ]);
    const lines = [{ categoryId: "groceries", allocatedCents: 40000 }];
    const childrenOf = new Map<string, string[]>();

    const result = attributeSpend(spentByCategory, lines, childrenOf);

    expect(result.lines[0].spentCents).toBe(50000);
    expect(result.unbudgetedCents).toBe(20000);
  });

  it("keeps a sibling's spend out of a child line", () => {
    // A line on "electricity" must not swallow "gas" spend just because they
    // share a parent.
    const spentByCategory = new Map([
      ["electricity", 12000],
      ["gas", 4000],
    ]);
    const lines = [{ categoryId: "electricity", allocatedCents: 15000 }];
    const childrenOf = new Map([["utilities", ["electricity", "gas"]]]);

    const result = attributeSpend(spentByCategory, lines, childrenOf);

    expect(result.lines[0].spentCents).toBe(12000);
    expect(result.unbudgetedCents).toBe(4000);
  });

  it("reports the child breakdown for a parent line", () => {
    const spentByCategory = new Map([
      ["utilities", 0],
      ["electricity", 12000],
      ["gas", 4000],
    ]);
    const lines = [{ categoryId: "utilities", allocatedCents: 30000 }];
    const childrenOf = new Map([["utilities", ["electricity", "gas"]]]);

    const result = attributeSpend(spentByCategory, lines, childrenOf);

    expect(result.lines[0].childSpent).toEqual([
      { categoryId: "electricity", spentCents: 12000 },
      { categoryId: "gas", spentCents: 4000 },
    ]);
  });

  it("omits children with zero spend from the breakdown", () => {
    const spentByCategory = new Map([
      ["utilities", 0],
      ["electricity", 12000],
      ["gas", 0],
    ]);
    const lines = [{ categoryId: "utilities", allocatedCents: 30000 }];
    const childrenOf = new Map([["utilities", ["electricity", "gas"]]]);

    const result = attributeSpend(spentByCategory, lines, childrenOf);

    expect(result.lines[0].childSpent).toEqual([
      { categoryId: "electricity", spentCents: 12000 },
    ]);
  });
});

describe("budgetBarState", () => {
  it("computes percent and the over-budget flag", () => {
    expect(budgetBarState(10000, 4000)).toEqual({
      percent: 40,
      overBudget: false,
    });
    expect(budgetBarState(10000, 10000)).toEqual({
      percent: 100,
      overBudget: false,
    });
    expect(budgetBarState(10000, 12000)).toEqual({
      percent: 100,
      overBudget: true,
    });
  });

  it("clamps to 0–100 and never divides by zero", () => {
    expect(budgetBarState(0, 0)).toEqual({ percent: 0, overBudget: false });
    expect(budgetBarState(0, 5000)).toEqual({ percent: 0, overBudget: true });
  });
});
