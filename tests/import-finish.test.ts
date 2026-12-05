import { beforeEach, describe, expect, it, vi } from "vitest";

import { finishImportReview } from "../src/actions/import";
import { listImportReview } from "../src/server/import";
import {
  resetStore,
  store,
  type FakeRow,
} from "./helpers/fake-import-db";

const mocks = vi.hoisted(() => ({
  session: { current: null as { user: { id: string; householdId: string } } | null },
  revalidatePath: vi.fn(),
}));

// vi.mock factories are hoisted above the static imports, so the shared fake is
// loaded inside the factory; the module cache hands the test the same instance.
vi.mock("@/lib/db", async () => ({
  db: (await import("./helpers/fake-import-db")).fakeDb,
}));
vi.mock("@/lib/auth", () => ({ auth: async () => mocks.session.current }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

const BATCH = "batch1";

type Seed = Partial<FakeRow> & { id: string };

function row(seed: Seed): FakeRow {
  return {
    householdId: "h1",
    accountId: "cheque",
    categoryId: null,
    amountCents: -10_000,
    occurredOn: new Date("2026-12-01T00:00:00.000Z"),
    description: "Fee Free Txn Transfer To savings",
    status: "needs_review",
    transferGroupId: null,
    importBatchId: BATCH,
    deletedAt: null,
    ...seed,
  };
}

/**
 * One batch: a cheque outflow, two look-alike inflows in savings (same amount,
 * same day — either could be "the" counterpart), and an ordinary purchase.
 */
function seedBatch(extra: Seed[] = []): void {
  store.accounts = [
    { id: "cheque", householdId: "h1", name: "Cheque", bankRef: null },
    { id: "savings", householdId: "h1", name: "Savings", bankRef: null },
    { id: "card", householdId: "h1", name: "Card", bankRef: null },
    { id: "elsewhere", householdId: "h2", name: "Not ours", bankRef: null },
  ];
  store.batches = [
    { id: BATCH, householdId: "h1" },
    { id: "batch2", householdId: "h1" },
  ];
  store.rows = [
    row({ id: "out1" }),
    row({
      id: "in1",
      accountId: "savings",
      amountCents: 10_000,
      description: "Transfer from cheque",
    }),
    row({
      id: "in2",
      accountId: "savings",
      amountCents: 10_000,
      description: "Transfer from cheque",
    }),
    row({
      id: "plain",
      amountCents: -999,
      description: "Card Purchase Cafe",
      categoryId: "coffee",
    }),
    ...extra.map(row),
  ];
}

const link = (id: string, counterpartId: string, counterpartyAccountId: string) => ({
  id,
  action: "internal",
  counterpartId,
  counterpartyAccountId,
});

const byId = (id: string): FakeRow => {
  const found = store.rows.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`no row ${id}`);
  return found;
};

/** A rejected finish changes nothing and invalidates no cache. */
async function expectRejected(
  decisions: unknown,
  message: RegExp,
  batchId = BATCH,
): Promise<void> {
  const before = structuredClone(store.rows);
  const result = await finishImportReview(batchId, decisions);
  expect(result).toMatchObject({ ok: false, message: expect.stringMatching(message) });
  expect(store.rows).toEqual(before);
  expect(mocks.revalidatePath).not.toHaveBeenCalled();
}

beforeEach(() => {
  resetStore();
  mocks.revalidatePath.mockClear();
  mocks.session.current = { user: { id: "u1", householdId: "h1" } };
  seedBatch();
});

describe("finishImportReview", () => {
  describe("exact settlement", () => {
    it.each(["in1", "in2"])(
      "links the counterpart the human chose (%s), not the closest look-alike",
      async (chosen) => {
        const other = chosen === "in1" ? "in2" : "in1";

        const result = await finishImportReview(BATCH, [
          link("out1", chosen, "savings"),
          link(chosen, "out1", "cheque"),
          { id: other, action: "incoming" },
        ]);

        expect(result).toEqual({
          ok: true,
          linkedCount: 1,
          oneSidedCount: 1,
          confirmedCount: 4,
        });

        const group = byId("out1").transferGroupId;
        expect(group).toBeTruthy();
        expect(byId(chosen).transferGroupId).toBe(group);
        expect(byId(other).transferGroupId).toBeNull();
        expect(mocks.revalidatePath).toHaveBeenCalledWith("/transactions");
      },
    );

    it("confirms every row, strips the category from transfer legs and keeps it elsewhere", async () => {
      byId("out1").categoryId = "stale";

      await finishImportReview(BATCH, [
        link("out1", "in1", "savings"),
        link("in1", "out1", "cheque"),
        { id: "in2", action: "incoming" },
      ]);

      expect(store.rows.every((candidate) => candidate.status === "confirmed")).toBe(true);
      expect(byId("out1").categoryId).toBeNull();
      expect(byId("in1").categoryId).toBeNull();
      expect(byId("plain").categoryId).toBe("coffee");
      expect(byId("plain").transferGroupId).toBeNull();
    });

    it("lets the human match a delayed transfer beyond the classifier window", async () => {
      seedBatch([
        {
          id: "late-out",
          amountCents: -5_000,
          description: "Transfer to savings",
          occurredOn: new Date("2026-11-01T00:00:00.000Z"),
        },
        {
          id: "late-in",
          accountId: "savings",
          amountCents: 5_000,
          description: "Transfer from cheque",
          occurredOn: new Date("2026-11-20T00:00:00.000Z"),
        },
      ]);

      const result = await finishImportReview(BATCH, [
        link("out1", "in1", "savings"),
        link("in1", "out1", "cheque"),
        { id: "in2", action: "incoming" },
        link("late-out", "late-in", "savings"),
        link("late-in", "late-out", "cheque"),
      ]);

      expect(result).toMatchObject({ ok: true, linkedCount: 2 });
      expect(byId("late-out").transferGroupId).toBe(byId("late-in").transferGroupId);
      expect(byId("late-out").transferGroupId).not.toBe(byId("out1").transferGroupId);
    });

    it("confirms a review with only external decisions", async () => {
      const result = await finishImportReview(BATCH, [
        { id: "out1", action: "outgoing" },
        { id: "in1", action: "incoming" },
        { id: "in2", action: "incoming" },
      ]);

      expect(result).toMatchObject({ ok: true, linkedCount: 0, oneSidedCount: 3 });
      expect(store.rows.every((candidate) => candidate.transferGroupId === null)).toBe(true);
    });
  });

  describe("rejects a review that does not agree with itself", () => {
    it("one side of a transfer, when the other leg denied it", async () => {
      await expectRejected(
        [
          link("out1", "in1", "savings"),
          { id: "in1", action: "incoming" },
          { id: "in2", action: "incoming" },
        ],
        /marked as incoming or outgoing/,
      );
    });

    it("a ring where each leg names a different row back", async () => {
      seedBatch([
        { id: "out2", accountId: "card", description: "Transfer to savings" },
      ]);

      await expectRejected(
        [
          link("out1", "in1", "savings"),
          link("in1", "out2", "card"),
          link("out2", "in2", "savings"),
          link("in2", "out1", "cheque"),
        ],
        /both sides/,
      );
    });

    it("two outflows claiming the same inflow", async () => {
      seedBatch([
        { id: "out2", accountId: "card", description: "Transfer to savings" },
      ]);

      await expectRejected(
        [
          link("out1", "in1", "savings"),
          link("out2", "in1", "savings"),
          link("in1", "out1", "cheque"),
          { id: "in2", action: "incoming" },
        ],
        /same transaction/,
      );
    });

    it("amounts that do not cancel", async () => {
      seedBatch([
        {
          id: "odd",
          accountId: "card",
          amountCents: 9_999,
          description: "Transfer from cheque",
        },
      ]);

      await expectRejected(
        [
          link("out1", "odd", "card"),
          link("odd", "out1", "cheque"),
          { id: "in1", action: "incoming" },
          { id: "in2", action: "incoming" },
        ],
        /opposite directions/,
      );
    });

    it("an account that is not the counterpart's", async () => {
      await expectRejected(
        [
          link("out1", "in1", "card"),
          link("in1", "out1", "cheque"),
          { id: "in2", action: "incoming" },
        ],
        /account chosen/,
      );
    });

    it("a direction the human contradicted", async () => {
      await expectRejected(
        [
          { id: "out1", action: "incoming" },
          { id: "in1", action: "incoming" },
          { id: "in2", action: "incoming" },
        ],
        /money in/,
      );
    });
  });

  describe("rejects incomplete or foreign input", () => {
    it("a candidate left without a decision", async () => {
      await expectRejected(
        [
          link("out1", "in1", "savings"),
          link("in1", "out1", "cheque"),
        ],
        /must be decided/,
      );
    });

    it("two decisions for one row", async () => {
      await expectRejected(
        [
          { id: "out1", action: "outgoing" },
          { id: "out1", action: "outgoing" },
          { id: "in1", action: "incoming" },
          { id: "in2", action: "incoming" },
        ],
        /more than one decision/,
      );
    });

    it("a decision for an ordinary row", async () => {
      await expectRejected(
        [
          { id: "out1", action: "outgoing" },
          { id: "in1", action: "incoming" },
          { id: "in2", action: "incoming" },
          { id: "plain", action: "outgoing" },
        ],
        /not waiting for review/,
      );
    });

    it("a counterpart from another batch, household or the bin", async () => {
      seedBatch([
        {
          id: "other-batch",
          accountId: "savings",
          amountCents: 10_000,
          importBatchId: "batch2",
          description: "Transfer from cheque",
        },
        {
          id: "other-house",
          householdId: "h2",
          accountId: "elsewhere",
          amountCents: 10_000,
          description: "Transfer from cheque",
        },
      ]);
      byId("in2").deletedAt = new Date();

      for (const counterpart of [
        ["other-batch", "savings"],
        ["other-house", "elsewhere"],
        ["in2", "savings"],
      ]) {
        await expectRejected(
          [
            link("out1", counterpart[0], counterpart[1]),
            { id: "in1", action: "incoming" },
          ],
          /not part of this import/,
        );
      }
    });

    it("a malformed decision, before it reads anything", async () => {
      await expectRejected(
        [{ id: "out1", action: "internal", counterpartyAccountId: "savings" }],
        /could not be understood/,
      );
      await expectRejected("nonsense", /could not be understood/);
      await expectRejected([], /could not be understood/, "");
    });

    it("an expired session", async () => {
      mocks.session.current = null;
      await expectRejected([], /session expired/);
    });

    it("a batch in another household", async () => {
      mocks.session.current = { user: { id: "u2", householdId: "h2" } };
      await expectRejected([], /no longer exists/);
    });
  });

  describe("stale or already posted batches", () => {
    const full = [
      { id: "out1", action: "outgoing" },
      { id: "in1", action: "incoming" },
      { id: "in2", action: "incoming" },
    ];

    it("rejects a second finish and leaves the first one's links alone", async () => {
      const decisions = [
        link("out1", "in1", "savings"),
        link("in1", "out1", "cheque"),
        { id: "in2", action: "incoming" },
      ];
      expect(await finishImportReview(BATCH, decisions)).toMatchObject({ ok: true });
      mocks.revalidatePath.mockClear();

      await expectRejected(full, /already been finished/);
      expect(byId("out1").transferGroupId).toBe(byId("in1").transferGroupId);
      expect(byId("out1").transferGroupId).not.toBeNull();
    });

    it("rejects a batch that is only partly confirmed", async () => {
      byId("plain").status = "confirmed";
      await expectRejected(full, /Part of this import/);
    });

    it("rejects an empty batch", async () => {
      store.rows = [];
      await expectRejected([], /no transactions left/);
    });

    it("rejects a decision for a row that was deleted since the review loaded", async () => {
      byId("in2").deletedAt = new Date();
      await expectRejected(full, /not waiting for review/);
    });

    it("rejects when a candidate was added since the review loaded", async () => {
      seedBatch([
        { id: "fresh", accountId: "card", description: "Transfer from cheque", amountCents: 1 },
      ]);
      await expectRejected(full, /must be decided/);
    });
  });

  describe("atomicity", () => {
    const decisions = [
      link("out1", "in1", "savings"),
      link("in1", "out1", "cheque"),
      { id: "in2", action: "incoming" },
    ];

    it("rolls back the links already written when a row is deleted mid-finish", async () => {
      // Writes 1 and 2 link the pair; write 3 confirms the rest.
      store.beforeWrite = (call) => {
        if (call === 3) byId("plain").deletedAt = new Date();
      };

      const result = await finishImportReview(BATCH, decisions);

      expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/changed/) });
      expect(store.rows.some((candidate) => candidate.transferGroupId !== null)).toBe(false);
      expect(store.rows.some((candidate) => candidate.status === "confirmed")).toBe(false);
      expect(mocks.revalidatePath).not.toHaveBeenCalled();
    });

    it("rolls back when a leg is edited between the read and the write", async () => {
      store.beforeWrite = (call) => {
        if (call === 2) byId("in1").amountCents = 10_001;
      };

      const result = await finishImportReview(BATCH, decisions);

      expect(result).toMatchObject({ ok: false });
      expect(byId("out1").transferGroupId).toBeNull();
      expect(byId("out1").status).toBe("needs_review");
    });

    it("rolls back when another finish confirmed the batch first", async () => {
      store.beforeWrite = (call) => {
        if (call === 1) for (const candidate of store.rows) candidate.status = "confirmed";
      };

      const result = await finishImportReview(BATCH, decisions);

      expect(result).toMatchObject({ ok: false });
      expect(store.rows.some((candidate) => candidate.transferGroupId !== null)).toBe(false);
    });

    it("reports a database write conflict as a stale review", async () => {
      store.beforeWrite = () => {
        throw Object.assign(new Error("write conflict"), { code: "P2034" });
      };

      expect(await finishImportReview(BATCH, decisions)).toMatchObject({
        ok: false,
        message: expect.stringMatching(/changed/),
      });
      expect(store.rows.some((candidate) => candidate.status === "confirmed")).toBe(false);
    });

    it("does not swallow an unexpected database failure", async () => {
      store.beforeWrite = () => {
        throw new Error("connection lost");
      };

      await expect(finishImportReview(BATCH, decisions)).rejects.toThrow("connection lost");
      expect(store.rows.some((candidate) => candidate.status === "confirmed")).toBe(false);
    });
  });
});

describe("listImportReview", () => {
  it("lists a pending batch with the classification the screen asks about", async () => {
    const rows = await listImportReview("h1", BATCH);

    expect(rows.map((candidate) => candidate.id).sort()).toEqual(["in1", "in2", "out1", "plain"]);
    const kinds = Object.fromEntries(rows.map((candidate) => [candidate.id, candidate.classification.kind]));
    expect(kinds).toEqual({ out1: "internal", in1: "internal", in2: "internal", plain: "ordinary" });
    expect(rows[0]).toMatchObject({ accountName: expect.any(String), occurredOn: "2026-12-01" });
  });

  it("returns nothing once the batch is finished, partly settled, empty, missing or foreign", async () => {
    // Partly settled.
    byId("plain").status = "confirmed";
    expect(await listImportReview("h1", BATCH)).toEqual([]);

    // Finished.
    for (const candidate of store.rows) candidate.status = "confirmed";
    expect(await listImportReview("h1", BATCH)).toEqual([]);

    // Linked rows are settled even if somebody left them unconfirmed.
    seedBatch();
    byId("out1").transferGroupId = "group";
    expect(await listImportReview("h1", BATCH)).toEqual([]);

    seedBatch();
    expect(await listImportReview("h1", "no-such-batch")).toEqual([]);
    expect(await listImportReview("h2", BATCH)).toEqual([]);
  });
});
