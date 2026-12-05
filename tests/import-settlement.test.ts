import { describe, expect, it } from "vitest";

import { planSettlement, type SettlementRow } from "../src/lib/import-settlement";
import {
  reviewDecisionsSchema,
  type ReviewDecision,
} from "../src/lib/validation/import";

const rows: SettlementRow[] = [
  { id: "out1", accountId: "cheque", amountCents: -10_000 },
  { id: "in1", accountId: "savings", amountCents: 10_000 },
  // A second, identical-looking leg in the same account: the reason a transfer
  // must name its counterpart row and never be inferred.
  { id: "in2", accountId: "savings", amountCents: 10_000 },
  { id: "in3", accountId: "card", amountCents: 10_000 },
  { id: "out2", accountId: "cheque", amountCents: -2_500 },
  { id: "plain", accountId: "cheque", amountCents: -999 },
];

const candidates = new Set(["out1", "in1", "in2", "in3", "out2"]);

const internal = (
  id: string,
  counterpartId: string,
  counterpartyAccountId: string,
): ReviewDecision => ({ id, action: "internal", counterpartId, counterpartyAccountId });

const incoming = (id: string): ReviewDecision => ({ id, action: "incoming" });
const outgoing = (id: string): ReviewDecision => ({ id, action: "outgoing" });

/** A full, valid review: out1 <-> in2 are the transfer, everything else external. */
function validReview(): ReviewDecision[] {
  return [
    internal("out1", "in2", "savings"),
    internal("in2", "out1", "cheque"),
    incoming("in1"),
    incoming("in3"),
    outgoing("out2"),
  ];
}

function plan(decisions: ReviewDecision[], candidateIds = candidates) {
  return planSettlement(rows, candidateIds, decisions);
}

function rejection(decisions: ReviewDecision[], candidateIds = candidates): string {
  const result = plan(decisions, candidateIds);
  if (result.ok) throw new Error("expected the review to be rejected");
  return result.message;
}

describe("planSettlement", () => {
  it("pairs exactly the legs the human named, even when other rows would also match", () => {
    const result = plan(validReview());
    if (!result.ok) throw new Error(result.message);

    expect(result.plan.pairs.map((pair) => [pair.outflow.id, pair.inflow.id])).toEqual([
      ["out1", "in2"],
    ]);
    // The look-alike legs are settled as the one-sided payments the human said.
    expect(result.plan.externalIds).toEqual(["in1", "in3", "out2"]);
    expect(result.plan.confirmIds).toEqual(["in1", "in3", "out2", "plain"]);
  });

  it("creates one pair per reciprocal agreement, whichever side is written first", () => {
    const result = plan([
      internal("in2", "out1", "cheque"),
      internal("out1", "in2", "savings"),
      incoming("in1"),
      incoming("in3"),
      outgoing("out2"),
    ]);
    if (!result.ok) throw new Error(result.message);
    expect(result.plan.pairs).toHaveLength(1);
  });

  it("pairs several independent transfers in one review", () => {
    const several: SettlementRow[] = [
      { id: "a", accountId: "cheque", amountCents: -100 },
      { id: "b", accountId: "savings", amountCents: 100 },
      { id: "c", accountId: "card", amountCents: -250 },
      { id: "d", accountId: "savings", amountCents: 250 },
    ];
    const result = planSettlement(several, new Set(["a", "b", "c", "d"]), [
      internal("a", "b", "savings"),
      internal("b", "a", "cheque"),
      internal("c", "d", "savings"),
      internal("d", "c", "card"),
    ]);
    if (!result.ok) throw new Error(result.message);
    expect(result.plan.pairs.map((pair) => [pair.outflow.id, pair.inflow.id])).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(result.plan.externalIds).toEqual([]);
  });

  it("lets a human match a delayed transfer: there is no date window", () => {
    // Dates are not part of settlement at all — the classifier's three-day
    // window only decides what to suggest.
    const delayed: SettlementRow[] = [
      { id: "a", accountId: "cheque", amountCents: -5_000 },
      { id: "b", accountId: "savings", amountCents: 5_000 },
    ];
    const result = planSettlement(delayed, new Set(["a", "b"]), [
      internal("a", "b", "savings"),
      internal("b", "a", "cheque"),
    ]);
    expect(result).toMatchObject({ ok: true });
  });

  it("orders a pair by direction, not by which row came first", () => {
    const result = plan(validReview());
    if (!result.ok) throw new Error(result.message);
    expect(result.plan.pairs[0].outflow.amountCents).toBeLessThan(0);
    expect(result.plan.pairs[0].inflow.amountCents).toBeGreaterThan(0);
  });

  describe("completeness", () => {
    it("requires a decision for every candidate", () => {
      const decisions = validReview().filter((decision) => decision.id !== "out2");
      expect(rejection(decisions)).toMatch(/must be decided/);
    });

    it("rejects two decisions for one row", () => {
      expect(rejection([...validReview(), incoming("in1")])).toMatch(
        /more than one decision/,
      );
    });

    it("rejects a decision for a row that is not waiting for review", () => {
      // `plain` is in the batch but classified ordinary; `ghost` is not in it.
      expect(rejection([...validReview(), outgoing("plain")])).toMatch(
        /not waiting for review/,
      );
      expect(rejection([...validReview(), outgoing("ghost")])).toMatch(
        /not waiting for review/,
      );
    });

    it("accepts a review with no candidates and no decisions", () => {
      expect(plan([], new Set())).toMatchObject({
        ok: true,
        plan: { pairs: [], externalIds: [] },
      });
    });
  });

  describe("exact selection", () => {
    it("rejects an account that is not the chosen row's account", () => {
      const decisions = validReview();
      decisions[0] = internal("out1", "in2", "card");
      expect(rejection(decisions)).toMatch(/account chosen/);
    });

    it("rejects a counterpart outside the batch", () => {
      const decisions = validReview();
      decisions[0] = internal("out1", "elsewhere", "savings");
      expect(rejection(decisions)).toMatch(/not part of this import/);
    });

    it("rejects a counterpart that was not up for review", () => {
      const decisions = validReview();
      decisions[0] = internal("out1", "plain", "cheque");
      expect(rejection(decisions)).toMatch(/waiting for review/);
    });

    it("rejects a row matched with itself", () => {
      const decisions = validReview();
      decisions[0] = internal("out1", "out1", "cheque");
      expect(rejection(decisions)).toMatch(/itself/);
    });
  });

  describe("pairing rules", () => {
    it("rejects amounts that differ", () => {
      const decisions = [
        internal("out2", "in1", "savings"),
        internal("in1", "out2", "cheque"),
        incoming("in2"),
        incoming("in3"),
        outgoing("out1"),
      ];
      expect(rejection(decisions)).toMatch(/same amount in opposite directions/);
    });

    it("rejects two legs of the same sign", () => {
      const decisions = [
        internal("in1", "in3", "card"),
        internal("in3", "in1", "savings"),
        incoming("in2"),
        outgoing("out1"),
        outgoing("out2"),
      ];
      expect(rejection(decisions)).toMatch(/opposite directions/);
    });

    it("rejects zero-amount rows pairing with each other", () => {
      const zeroes: SettlementRow[] = [
        { id: "z1", accountId: "cheque", amountCents: 0 },
        { id: "z2", accountId: "savings", amountCents: 0 },
      ];
      const result = planSettlement(zeroes, new Set(["z1", "z2"]), [
        internal("z1", "z2", "savings"),
        internal("z2", "z1", "cheque"),
      ]);
      expect(result).toMatchObject({ ok: false });
    });

    it("rejects legs in the same account", () => {
      const sameAccount: SettlementRow[] = [
        { id: "a", accountId: "cheque", amountCents: -5_000 },
        { id: "b", accountId: "cheque", amountCents: 5_000 },
      ];
      const result = planSettlement(sameAccount, new Set(["a", "b"]), [
        internal("a", "b", "cheque"),
        internal("b", "a", "cheque"),
      ]);
      expect(result).toMatchObject({
        ok: false,
        message: expect.stringMatching(/two different accounts/),
      });
    });
  });

  describe("reciprocity and one-to-one", () => {
    it("rejects a transfer the other leg did not agree to", () => {
      const decisions = [
        internal("out1", "in2", "savings"),
        incoming("in2"),
        incoming("in1"),
        incoming("in3"),
        outgoing("out2"),
      ];
      // The other leg's explicit "incoming" is a denial; it is never overwritten.
      expect(rejection(decisions)).toMatch(/marked as incoming or outgoing/);
    });

    it("rejects a ring where every leg names a different row back", () => {
      const ring: SettlementRow[] = [
        { id: "a", accountId: "cheque", amountCents: -100 },
        { id: "b", accountId: "savings", amountCents: 100 },
        { id: "c", accountId: "card", amountCents: -100 },
        { id: "d", accountId: "savings", amountCents: 100 },
      ];
      // Each pair of neighbours cancels and each row is claimed once, but
      // nobody is claimed by the row it claims: a->b->c->d->a.
      const result = planSettlement(ring, new Set(["a", "b", "c", "d"]), [
        internal("a", "b", "savings"),
        internal("b", "c", "card"),
        internal("c", "d", "savings"),
        internal("d", "a", "cheque"),
      ]);
      expect(result).toMatchObject({
        ok: false,
        message: expect.stringMatching(/both sides/),
      });
    });

    it("rejects two rows claiming the same counterpart", () => {
      const collision: SettlementRow[] = [
        { id: "a1", accountId: "cheque", amountCents: -100 },
        { id: "a2", accountId: "card", amountCents: -100 },
        { id: "b", accountId: "savings", amountCents: 100 },
      ];
      const result = planSettlement(collision, new Set(["a1", "a2", "b"]), [
        internal("a1", "b", "savings"),
        internal("a2", "b", "savings"),
        internal("b", "a1", "cheque"),
      ]);
      expect(result).toMatchObject({
        ok: false,
        message: expect.stringMatching(/same transaction/),
      });
    });

    it("rejects a chain: a leg cannot be in two transfers", () => {
      const chain: SettlementRow[] = [
        { id: "a", accountId: "cheque", amountCents: -100 },
        { id: "b", accountId: "savings", amountCents: 100 },
        { id: "c", accountId: "card", amountCents: -100 },
      ];
      const result = planSettlement(chain, new Set(["a", "b", "c"]), [
        internal("a", "b", "savings"),
        internal("b", "a", "cheque"),
        internal("c", "b", "savings"),
      ]);
      expect(result).toMatchObject({
        ok: false,
        message: expect.stringMatching(/same transaction/),
      });
    });
  });

  describe("external decisions", () => {
    it("rejects an incoming payment that is money out", () => {
      const decisions = validReview().map((decision) =>
        decision.id === "out2" ? incoming("out2") : decision,
      );
      expect(rejection(decisions)).toMatch(/incoming payment must be money in/);
    });

    it("rejects an outgoing payment that is money in", () => {
      const decisions = validReview().map((decision) =>
        decision.id === "in1" ? outgoing("in1") : decision,
      );
      expect(rejection(decisions)).toMatch(/incoming payment must be money in/);
    });
  });
});

describe("reviewDecisionsSchema", () => {
  const complete = {
    id: "out1",
    action: "internal",
    counterpartyAccountId: "savings",
    counterpartId: "in2",
  };

  it("accepts a complete internal decision and bare external ones", () => {
    expect(
      reviewDecisionsSchema.safeParse([
        complete,
        { id: "in1", action: "incoming" },
        { id: "out2", action: "outgoing", counterpartyAccountId: undefined },
      ]).success,
    ).toBe(true);
  });

  it("requires both the account and the exact counterpart for an internal decision", () => {
    const withoutCounterpart = {
      id: "out1",
      action: "internal",
      counterpartyAccountId: "savings",
    };
    const withoutAccount = { id: "out1", action: "internal", counterpartId: "in2" };
    expect(reviewDecisionsSchema.safeParse([withoutCounterpart]).success).toBe(false);
    expect(reviewDecisionsSchema.safeParse([withoutAccount]).success).toBe(false);
    expect(
      reviewDecisionsSchema.safeParse([{ ...complete, counterpartId: "" }]).success,
    ).toBe(false);
    expect(
      reviewDecisionsSchema.safeParse([{ ...complete, counterpartyAccountId: "" }])
        .success,
    ).toBe(false);
  });

  it("refuses to carry a counterpart on an external decision", () => {
    expect(
      reviewDecisionsSchema.safeParse([
        { id: "in1", action: "incoming", counterpartId: "in2" },
      ]).success,
    ).toBe(false);
    expect(
      reviewDecisionsSchema.safeParse([
        { id: "in1", action: "outgoing", counterpartyAccountId: "savings" },
      ]).success,
    ).toBe(false);
  });

  it("rejects unknown actions, extra fields and a missing id", () => {
    expect(
      reviewDecisionsSchema.safeParse([{ id: "in1", action: "ordinary" }]).success,
    ).toBe(false);
    expect(
      reviewDecisionsSchema.safeParse([{ ...complete, confidence: 99 }]).success,
    ).toBe(false);
    expect(
      reviewDecisionsSchema.safeParse([{ action: "incoming" }]).success,
    ).toBe(false);
    expect(reviewDecisionsSchema.safeParse("nope").success).toBe(false);
  });
});
