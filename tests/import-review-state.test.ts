import { describe, expect, it } from "vitest";

import type { AiSuggestion } from "../src/lib/ai-review-types";
import {
  applySuggestion,
  canFinish,
  counterpartOptions,
  editRow,
  findIssues,
  initialStates,
  pairCounterpart,
  pendingForAi,
  reassessableForAi,
  replaceSuggestion,
  restoreDraft,
  serializeDraft,
  setReviewed,
  toDecisions,
  type ReviewableRow,
} from "../src/lib/import-review-state";

const row = (
  id: string,
  accountId: string,
  amountCents: number,
  kind: ReviewableRow["classification"]["kind"],
  counterpartyAccountId?: string,
  occurredOn = "2026-11-01",
): ReviewableRow => ({
  id,
  accountId,
  accountName: accountId === "a1" ? "Everyday" : "Savings",
  amountCents,
  occurredOn,
  description: `row ${id}`,
  classification: { kind, counterpartyAccountId },
});

const internalOut = row("out", "a1", -5000, "internal", "a2");
const internalIn = row("in", "a2", 5000, "internal", "a1");
const external = row("ext", "a1", -1000, "outgoing");
const ordinary = row("ord", "a1", -250, "ordinary");
const rows = [internalOut, internalIn, external, ordinary];

const suggest = (
  overrides: Partial<AiSuggestion> = {},
): AiSuggestion => ({
  action: "internal",
  counterpartyAccountId: null,
  counterpartId: null,
  confidence: 90,
  reason: "Same amount, opposite sign, two days apart.",
  ...overrides,
});

const outSuggestion = suggest({ counterpartyAccountId: "a2", counterpartId: "in" });
const inSuggestion = suggest({ counterpartyAccountId: "a1", counterpartId: "out" });

describe("initial states", () => {
  it("pre-selects the exact counterpart but confirms nothing", () => {
    const states = initialStates(rows);
    expect(Object.keys(states).sort()).toEqual(["ext", "in", "out"]);
    expect(states.out).toMatchObject({
      action: "internal",
      counterpartyAccountId: "a2",
      counterpartId: "in",
      reviewed: false,
    });
    expect(canFinish(rows, states)).toBe(false);
  });

  it("offers every opposite, equal row in the chosen account, closest first, whatever the date", () => {
    const later = row("later", "a2", 5000, "internal", "a1", "2026-11-05");
    const muchLater = row("much", "a2", 5000, "outgoing", undefined, "2026-12-20");
    const wrongAmount = row("amt", "a2", 4999, "internal", "a1");
    const wrongAccount = row("acc", "a1", 5000, "internal", "a2");
    const options = counterpartOptions(
      [internalOut, muchLater, later, internalIn, wrongAmount, wrongAccount],
      internalOut,
      "a2",
    );
    expect(options.map((option) => option.id)).toEqual(["in", "later", "much"]);
  });

  it("never offers an auto-confirmed row as a counterpart, nor pairs a zero amount", () => {
    const quiet = row("quiet", "a2", 5000, "ordinary");
    expect(counterpartOptions([internalOut, quiet], internalOut, "a2")).toEqual([]);
    const zero = row("zero", "a1", 0, "internal", "a2");
    const zeroOther = row("zero2", "a2", 0, "internal", "a1");
    expect(counterpartOptions([zero, zeroOther], zero, "a2")).toEqual([]);
  });
});

describe("AI suggestions", () => {
  it("confirms an internal pair only once both legs agree at or above the threshold", () => {
    let states = applySuggestion(rows, initialStates(rows), "out", outSuggestion);
    expect(states.out.reviewed).toBe(false);

    states = applySuggestion(rows, states, "in", inSuggestion);
    expect(states.out).toMatchObject({ reviewed: true, reviewedBy: "ai" });
    expect(states.in).toMatchObject({ reviewed: true, reviewedBy: "ai" });
  });

  it("leaves both legs unchecked when either score is below the threshold", () => {
    let states = applySuggestion(rows, initialStates(rows), "out", outSuggestion);
    states = applySuggestion(rows, states, "in", { ...inSuggestion, confidence: 79 });
    expect(states.out.reviewed).toBe(false);
    expect(states.in.reviewed).toBe(false);
  });

  it("does not confirm a leg whose counterpart disagrees", () => {
    let states = applySuggestion(rows, initialStates(rows), "out", outSuggestion);
    states = applySuggestion(rows, states, "in", suggest({ action: "outgoing" }));
    expect(states.out.reviewed).toBe(false);
    expect(findIssues(rows, states).out.messages.join(" ")).toMatch(/external transfer/);
    expect(states.in.reviewed).toBe(false);
  });

  it("does not confirm an incoming suggestion on money going out", () => {
    const states = applySuggestion(rows, initialStates(rows), "ext", suggest({ action: "incoming" }));
    expect(states.ext).toMatchObject({ action: "incoming", reviewed: false });
  });

  it("never overwrites what a human changed, but keeps the suggestion visible", () => {
    let states = editRow(rows, initialStates(rows), "ext", { action: "incoming" });
    states = applySuggestion(rows, states, "ext", suggest({ action: "outgoing" }));
    expect(states.ext.action).toBe("incoming");
    expect(states.ext.suggestion?.action).toBe("outgoing");
    expect(states.ext.reviewed).toBe(false);
    expect(pendingForAi(rows, states).map((r) => r.id)).not.toContain("ext");
  });

  it("un-confirms the AI default when a human override breaks the pair", () => {
    let states = applySuggestion(rows, initialStates(rows), "out", outSuggestion);
    states = applySuggestion(rows, states, "in", inSuggestion);

    states = editRow(rows, states, "in", { action: "incoming" });
    expect(states.in).toMatchObject({ action: "incoming", reviewed: false });
    expect(states.out.reviewed).toBe(false);
    expect(canFinish(rows, states)).toBe(false);
  });

  it("does not re-tick a row the human unticked", () => {
    let states = applySuggestion(rows, initialStates(rows), "ext", suggest({ action: "outgoing" }));
    expect(states.ext.reviewed).toBe(true);
    states = setReviewed(rows, states, "ext", false);
    states = applySuggestion(rows, states, "ext", suggest({ action: "outgoing", confidence: 99 }));
    expect(states.ext.reviewed).toBe(false);
  });

  it("queues only unconfirmed, unsuggested, untouched candidates", () => {
    let states = initialStates(rows);
    expect(pendingForAi(rows, states).map((r) => r.id)).toEqual(["out", "in", "ext"]);
    states = applySuggestion(rows, states, "out", outSuggestion);
    states = setReviewed(rows, states, "in", true);
    expect(pendingForAi(rows, states).map((r) => r.id)).toEqual(["ext"]);
  });
});

describe("reassessing pending suggestions", () => {
  const ids = (list: ReviewableRow[]) => list.map((r) => r.id);

  it("targets only suggested, unconfirmed, untouched rows", () => {
    let states = initialStates(rows);
    expect(ids(reassessableForAi(rows, states))).toEqual([]);
    states = applySuggestion(rows, states, "out", outSuggestion);
    states = applySuggestion(rows, states, "ext", suggest({ action: "outgoing" })); // AI-confirmed
    expect(ids(reassessableForAi(rows, states))).toEqual(["out"]);
  });

  it("excludes human-touched and human-unticked rows", () => {
    let states = applySuggestion(rows, initialStates(rows), "out", outSuggestion);
    states = applySuggestion(rows, states, "ext", suggest({ action: "outgoing" }));
    states = setReviewed(rows, states, "ext", false);
    expect(ids(reassessableForAi(rows, states))).toEqual(["out"]);
    states = editRow(rows, states, "out", { action: "outgoing" });
    expect(ids(reassessableForAi(rows, states))).toEqual([]);
  });

  it("replaces an unresolved suggestion and its decision", () => {
    let states = applySuggestion(rows, initialStates(rows), "ext", suggest({ action: "outgoing", confidence: 50 }));
    states = replaceSuggestion(rows, states, "ext", suggest({ action: "outgoing", confidence: 95 }));
    expect(states.ext.suggestion?.confidence).toBe(95);
    expect(states.ext.reviewed).toBe(true);
  });

  it("is idempotent for an identical result", () => {
    const states = applySuggestion(rows, initialStates(rows), "out", outSuggestion);
    expect(replaceSuggestion(rows, states, "out", { ...outSuggestion })).toBe(states);
  });

  it("ignores a result for a row a human confirmed or edited meanwhile", () => {
    const base = applySuggestion(rows, initialStates(rows), "out", outSuggestion);
    const confirmed = setReviewed(rows, base, "out", true);
    expect(replaceSuggestion(rows, confirmed, "out", suggest({ action: "outgoing" }))).toBe(confirmed);
    const edited = editRow(rows, base, "out", { action: "outgoing" });
    expect(replaceSuggestion(rows, edited, "out", suggest({ action: "incoming" }))).toBe(edited);
  });

  it("leaves existing queue behaviour unchanged", () => {
    const states = applySuggestion(rows, initialStates(rows), "out", outSuggestion);
    expect(ids(pendingForAi(rows, states))).toEqual(["in", "ext"]);
  });
});

describe("manual pairing", () => {
  it("pairs a counterpart that was only detected, confirming neither leg", () => {
    const plain = [
      row("a", "a1", -100, "internal", "a2"),
      row("b", "a2", 100, "outgoing"),
      row("c", "a2", 100, "internal", "a1", "2026-11-03"),
    ];
    let states = initialStates(plain);
    states = editRow(plain, states, "a", { counterpartId: "b" });
    expect(states.b).toMatchObject({
      action: "internal",
      counterpartyAccountId: "a1",
      counterpartId: "a",
      reviewed: false,
    });
    expect(findIssues(plain, states).a.messages).toEqual([]);
  });

  it("does not silently rewrite a counterpart the human already decided", () => {
    const plain = [
      row("a", "a1", -100, "internal", "a2"),
      row("b", "a2", 100, "outgoing"),
    ];
    let states = initialStates(plain);
    states = editRow(plain, states, "b", { action: "incoming" });
    states = editRow(plain, states, "a", { counterpartId: "b" });
    expect(states.b.action).toBe("incoming");
    const issues = findIssues(plain, states);
    expect(issues.a.canPair).toBe(true);

    states = setReviewed(plain, states, "a", true);
    expect(states.a.reviewed).toBe(false);

    states = pairCounterpart(plain, states, "a");
    expect(states.b).toMatchObject({ action: "internal", counterpartId: "a" });
    states = setReviewed(plain, states, "a", true);
    states = setReviewed(plain, states, "b", true);
    expect(states.a.reviewed && states.b.reviewed).toBe(true);
  });

  it("blocks two rows claiming the same counterpart and clears their confirmations", () => {
    const plain = [
      row("a", "a1", -100, "internal", "a2"),
      row("a2row", "a1", -100, "outgoing"),
      row("b", "a2", 100, "internal", "a1"),
    ];
    let states = initialStates(plain);
    states = editRow(plain, states, "a", { counterpartId: "b" });
    states = setReviewed(plain, states, "a", true);
    states = setReviewed(plain, states, "b", true);
    expect(states.a.reviewed && states.b.reviewed).toBe(true);

    states = editRow(plain, states, "a2row", { action: "internal" });
    states = editRow(plain, states, "a2row", { counterpartyAccountId: "a2" });
    expect(states.a2row.counterpartId).toBe("b");
    const issues = findIssues(plain, states);
    expect(issues.a.messages.length).toBeGreaterThan(0);
    expect(issues.a2row.messages.length).toBeGreaterThan(0);
    expect(states.a.reviewed).toBe(false);
    expect(states.a2row.reviewed).toBe(false);
  });

  it("cannot confirm an internal row without an account or counterpart", () => {
    const states = setReviewed(
      rows,
      editRow(rows, initialStates(rows), "ext", { action: "internal" }),
      "ext",
      true,
    );
    expect(states.ext.reviewed).toBe(false);
  });
});

describe("delayed transfers", () => {
  // A $230 transfer whose legs cleared four days apart, with no transfer wording.
  const out = { ...row("bond-out", "a1", -23000, "internal", "a2", "2026-11-16"), description: "Bond top up" };
  const late = { ...row("bond-in", "a2", 23000, "internal", "a1", "2026-11-20"), description: "Reserve" };
  const pair = [out, late];

  it("offers the four-day leg but does not pre-select it", () => {
    expect(counterpartOptions(pair, out, "a2").map((r) => r.id)).toEqual(["bond-in"]);
    const states = initialStates(pair);
    expect(states["bond-out"].counterpartId).toBe("");
    expect(canFinish(pair, states)).toBe(false);
  });

  it("lets a human link, confirm and finish the pair with both ids", () => {
    let states = editRow(pair, initialStates(pair), "bond-out", { counterpartId: "bond-in" });
    expect(states["bond-in"]).toMatchObject({ counterpartId: "bond-out", counterpartyAccountId: "a1" });
    states = setReviewed(pair, states, "bond-out", true);
    states = setReviewed(pair, states, "bond-in", true);
    expect(canFinish(pair, states)).toBe(true);
    expect(toDecisions(pair, states)).toEqual([
      { id: "bond-out", action: "internal", counterpartyAccountId: "a2", counterpartId: "bond-in" },
      { id: "bond-in", action: "internal", counterpartyAccountId: "a1", counterpartId: "bond-out" },
    ]);
  });

  it("accepts an AI-named four-day leg but only auto-confirms when both legs score high", () => {
    let states = applySuggestion(pair, initialStates(pair), "bond-out", suggest({ counterpartyAccountId: "a2", counterpartId: "bond-in", confidence: 85 }));
    expect(states["bond-out"].counterpartId).toBe("bond-in");
    states = applySuggestion(pair, states, "bond-in", suggest({ counterpartyAccountId: "a1", counterpartId: "bond-out", confidence: 85 }));
    expect(states["bond-out"].reviewed && states["bond-in"].reviewed).toBe(true);
  });
});

describe("finish decisions", () => {
  it("carries both ids for every internal decision", () => {
    let states = initialStates(rows);
    for (const id of ["out", "in", "ext"]) states = setReviewed(rows, states, id, true);
    expect(canFinish(rows, states)).toBe(true);
    expect(toDecisions(rows, states)).toEqual([
      { id: "out", action: "internal", counterpartyAccountId: "a2", counterpartId: "in" },
      { id: "in", action: "internal", counterpartyAccountId: "a1", counterpartId: "out" },
      { id: "ext", action: "outgoing" },
    ]);
  });
});

describe("draft", () => {
  const accountIds = new Set(["a1", "a2"]);

  it("restores human choices, suggestions and confirmations", () => {
    let states = applySuggestion(rows, initialStates(rows), "out", outSuggestion);
    states = applySuggestion(rows, states, "in", inSuggestion);
    states = editRow(rows, states, "ext", { action: "incoming" });

    const restored = restoreDraft(serializeDraft(states), rows, accountIds);
    expect(restored).toEqual(states);
  });

  it("drops rows and accounts that no longer exist and rejects junk", () => {
    const stale = serializeDraft({
      ...initialStates(rows),
      gone: initialStates(rows).out,
      out: { ...initialStates(rows).out, counterpartyAccountId: "deleted", reviewed: true },
    });
    const restored = restoreDraft(stale, rows, accountIds);
    expect(restored).not.toBeNull();
    expect(restored).not.toHaveProperty("gone");
    expect(restored?.out.counterpartyAccountId).toBe("");
    expect(restored?.out.reviewed).toBe(false);

    expect(restoreDraft("not json", rows, accountIds)).toBeNull();
    expect(restoreDraft(JSON.stringify({ version: 99, states: {} }), rows, accountIds)).toBeNull();
    expect(restoreDraft(null, rows, accountIds)).toBeNull();
  });
});
