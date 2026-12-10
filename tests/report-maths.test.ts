import { describe, expect, it } from "vitest";

import { lastSixMonths, rollUpCategorySpend } from "../src/lib/report-maths";

describe("lastSixMonths", () => {
  it("returns six months ending at the given month, oldest first", () => {
    expect(lastSixMonths("2026-11")).toEqual([
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
    ]);
  });

  it("crosses a year boundary correctly", () => {
    expect(lastSixMonths("2027-02")).toEqual([
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
  });
});

describe("rollUpCategorySpend", () => {
  const nodes = [
    { id: "groceries", name: "Groceries", parentId: null },
    { id: "fruit", name: "Fruit", parentId: "groceries" },
    { id: "veg", name: "Veg", parentId: "groceries" },
    { id: "fuel", name: "Fuel", parentId: null },
  ];

  it("rolls child spend into the top-level category", () => {
    const spend = new Map([
      ["groceries", 10000],
      ["fruit", 5000],
      ["veg", 3000],
      ["fuel", 4000],
    ]);

    expect(rollUpCategorySpend(nodes, spend)).toEqual([
      { id: "groceries", name: "Groceries", spendCents: 18000 },
      { id: "fuel", name: "Fuel", spendCents: 4000 },
    ]);
  });

  it("drops zero spend and sorts by spend descending", () => {
    const spend = new Map([
      ["fruit", 0],
      ["fuel", 4000],
      ["groceries", 5000],
    ]);

    expect(rollUpCategorySpend(nodes, spend)).toEqual([
      { id: "groceries", name: "Groceries", spendCents: 5000 },
      { id: "fuel", name: "Fuel", spendCents: 4000 },
    ]);
  });

  it("treats a flat category as its own top level", () => {
    const spend = new Map([["fuel", 4000]]);

    expect(rollUpCategorySpend(nodes, spend)).toEqual([
      { id: "fuel", name: "Fuel", spendCents: 4000 },
    ]);
  });

  it("ignores ids not in the category tree", () => {
    const spend = new Map([
      ["fuel", 4000],
      ["salary", 120000], // an income category, not passed in `nodes`
    ]);

    expect(rollUpCategorySpend(nodes, spend)).toEqual([
      { id: "fuel", name: "Fuel", spendCents: 4000 },
    ]);
  });
});
