import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { AI_THRESHOLD } from "../src/lib/ai-review-types";
import {
  AiReviewError,
  assessImportRow,
  assessImportRowWith,
  assertSuggestion,
  buildRequest,
  decide,
  parseAnswers,
  planAssessment,
  sanitizeNarrative,
} from "../src/server/ai-reconcile";
import type { ReviewRow } from "../src/server/import";

const KEY = "sk-test-0123456789abcdef";
const MODEL = "gemini-decision-1";

let seq = 0;
function row(overrides: Partial<ReviewRow> = {}): ReviewRow {
  seq += 1;
  return {
    id: `row-${seq}`,
    occurredOn: "2026-11-11",
    description: "Transfer",
    amountCents: -22000,
    accountId: "acc-everyday",
    accountName: "Everyday",
    classification: { kind: "outgoing" },
    ...overrides,
  };
}

const internal = (accountId: string, confidence: "high" | "medium" | "low" = "low") =>
  ({
    kind: "internal",
    counterpartyAccountId: accountId,
    counterpartyName: "x",
    confidence,
  }) as const;

/** A genuine, unambiguous weekly transfer between two accounts. */
function housekeeping() {
  const out = row({
    description: "ONLINE TRANSFER TO 000990303 HOUSEKEEPING",
    classification: internal("acc-bills", "high"),
  });
  const into = row({
    description: "TFR FROM EVERYDAY HOUSEKEEPING",
    amountCents: 22000,
    accountId: "acc-bills",
    occurredOn: "2026-11-12",
    classification: internal("acc-everyday", "low"),
  });
  return { out, into, rows: [out, into] };
}

/** The fixture's $150 three-way: one outgoing leg, a real counterpart and a coincidence. */
function threeWay() {
  const out = row({ description: "Transfer December rates", amountCents: -15000, occurredOn: "2026-11-10" });
  const bills = row({
    description: "Transfer December rates reserve",
    amountCents: 15000,
    accountId: "acc-bills",
    occurredOn: "2026-11-12",
    classification: { kind: "incoming" },
  });
  const nina = row({
    description: "Osko Nina potters market stall",
    amountCents: 15000,
    accountId: "acc-reserve",
    occurredOn: "2026-11-10",
    classification: { kind: "incoming" },
  });
  return { out, bills, nina, rows: [out, bills, nina] };
}

/** The fixture's $230 delayed settlement: four days between the legs. */
function fourDay() {
  const out = row({ description: "Transfer bond top up", amountCents: -23000, occurredOn: "2026-11-16" });
  const into = row({
    description: "Transfer from everyday bond top up",
    amountCents: 23000,
    accountId: "acc-reserve",
    occurredOn: "2026-11-20",
    classification: { kind: "incoming" },
  });
  return { out, into, rows: [out, into] };
}

function camera() {
  const out = row({ description: "Transfer camera fund", amountCents: -9900 });
  const near = row({
    description: "Transfer camera fund after fee",
    amountCents: 9895,
    accountId: "acc-reserve",
    classification: { kind: "incoming" },
  });
  return { out, near, rows: [out, near] };
}

describe("sanitizeNarrative", () => {
  it("masks numbers (also spaced or hyphenated groups), references, e-mail and control characters", () => {
    expect(
      sanitizeNarrative("Transfer To: 814282 52229774 jo@example.com\u202e REF:AB1CD2EF3GH 05/12/2026 Mortgage"),
    ).toBe("Transfer To: [num] [email] [ref] [num] Mortgage");
    expect(sanitizeNarrative("Card 1234 5678 9012 3456 shop")).toBe("Card [num] shop");
    expect(sanitizeNarrative("Pay 123-45-678 now, ref 12 34")).toBe("Pay [num] now, ref 12 34");
  });

  it("bounds length", () => {
    expect(sanitizeNarrative("x".repeat(500)).length).toBeLessThanOrEqual(81);
  });
});

describe("planAssessment", () => {
  it("offers one clean option from either leg", () => {
    const { out, into, rows } = housekeeping();
    expect(planAssessment(out, rows).options).toMatchObject([{ row: into, gap: 1, caveats: [] }]);
    expect(planAssessment(into, rows).options).toMatchObject([{ row: out, caveats: [] }]);
  });

  it("offers every exact leg of the $150 three-way, flagging the ambiguity", () => {
    const { out, bills, nina, rows } = threeWay();
    const plan = planAssessment(out, rows);
    expect(plan.options.map((o) => o.row)).toEqual([nina, bills]);
    expect(plan.options[1].caveats).toContain("several rows share this amount");
    expect(planAssessment(bills, rows).options).toMatchObject([{ row: out }]);
  });

  it("offers an exact amount four days apart as a delayed option, up to a week", () => {
    const { out, into, rows } = fourDay();
    expect(planAssessment(out, rows).options).toMatchObject([{ row: into, gap: 4, caveats: ["settled 4 days apart"] }]);
    const week = { ...into, occurredOn: "2026-11-23" };
    expect(planAssessment(out, [out, week]).options).toHaveLength(1);
    expect(planAssessment(out, [out, { ...into, occurredOn: "2026-11-24" }]).options).toHaveLength(0);
  });

  it("flags a leg another row also claims", () => {
    const { out, into } = housekeeping();
    const rival = row({ description: "Transfer to savings", accountId: "acc-reserve", occurredOn: "2026-11-12" });
    expect(planAssessment(out, [out, into, rival]).options[0].caveats).toContain("another row also fits that leg");
  });

  it("never pairs an unequal amount: a fee mismatch is only a near-miss", () => {
    const { out, near, rows } = camera();
    const plan = planAssessment(out, rows);
    expect(plan.options).toEqual([]);
    expect(plan.near?.row).toBe(near);
  });

  it("marks a near-miss beside an exact option as a caveat", () => {
    const { out, into } = housekeeping();
    const fee = row({ description: "Transfer housekeeping fee", amountCents: 21990, accountId: "acc-reserve", occurredOn: "2026-11-11" });
    expect(planAssessment(out, [out, into, fee]).options[0].caveats).toContain("a close but unequal amount also exists");
  });

  it("drops same-account rows, purchases, ordinary rows and options a narrative contradicts", () => {
    const out = row({ description: "ONLINE TRANSFER TO 000990303 HOUSEKEEPING", amountCents: -23000, classification: internal("acc-bills", "high") });
    const make = (overrides: Partial<ReviewRow>) =>
      row({ description: "Transfer in", amountCents: 23000, accountId: "acc-reserve", classification: { kind: "incoming" }, ...overrides });
    const others = [
      make({ accountId: "acc-everyday" }),
      make({ description: "CARD PURCHASE BOOKSHOP" }),
      make({ classification: { kind: "ordinary" } }),
      make({}),
    ];
    expect(planAssessment(out, [out, ...others]).options).toEqual([]);
  });

  it("bounds the options at four and notes the truncation", () => {
    const out = row({ description: "Transfer out", amountCents: -1000 });
    const legs = Array.from({ length: 6 }, (_, i) =>
      row({ description: "Transfer in", amountCents: 1000, accountId: `acc-${i}`, classification: { kind: "incoming" } }),
    );
    const plan = planAssessment(out, [out, ...legs]);
    expect(plan.options).toHaveLength(4);
    expect(plan.truncated).toBe(true);
  });

  it("rejects rows that are unknown, stale, zero-amount or ordinary", () => {
    const { out, rows } = housekeeping();
    expect(() => planAssessment(row(), rows)).toThrow(AiReviewError);
    expect(() => planAssessment({ ...out, amountCents: -1 }, rows)).toThrow(AiReviewError);
    const zero = row({ amountCents: 0 });
    expect(() => planAssessment(zero, [zero])).toThrow(AiReviewError);
    const ordinary = row({ classification: { kind: "ordinary" } });
    expect(() => planAssessment(ordinary, [ordinary])).toThrow(AiReviewError);
  });
});

type Weekly = { debits: ReviewRow[]; credits: ReviewRow[]; rows: ReviewRow[] };

/** Weekly $220 transfers: named debit, the exact credit the next day. */
function weekly(cycles = 4, step = 7): Weekly {
  const day = (n: number) => `2026-11-${String(2 + n).padStart(2, "0")}`;
  const debits = Array.from({ length: cycles }, (_, i) =>
    row({
      description: "ONLINE TRANSFER TO 000990303 HOUSEKEEPING",
      occurredOn: day(i * step),
      classification: internal("acc-bills", "high"),
    }),
  );
  const credits = Array.from({ length: cycles }, (_, i) =>
    row({
      description: "TFR FROM EVERYDAY HOUSEKEEPING",
      amountCents: 22000,
      accountId: "acc-bills",
      occurredOn: day(i * step + 1),
      classification: internal("acc-everyday", "low"),
    }),
  );
  return { debits, credits, rows: [...debits, ...credits] };
}

/** Best leg rated high, every other leg low: the provider agrees with the first option. */
function agree(row: ReviewRow, rows: ReviewRow[], p = 0.95) {
  const plan = planAssessment(row, rows);
  const answers = Object.fromEntries(plan.options.map((_, i) => [`leg_${i + 1}`, i === 0 ? p : 0.02]));
  return { plan, suggestion: decide(row, plan, answers) };
}

describe("recurring series", () => {
  it("links every occurrence to its exact partner from both sides at a normal score", () => {
    const { debits, credits, rows } = weekly();
    debits.forEach((debit, i) => {
      for (const [self, partner] of [[debit, credits[i]], [credits[i], debit]]) {
        const { plan, suggestion } = agree(self, rows);
        expect(plan.options).toHaveLength(1);
        expect(plan.options[0]).toMatchObject({ row: partner, caveats: [], series: { count: 4, lag: self === debit ? 1 : -1 } });
        expect(suggestion).toMatchObject({ action: "internal", counterpartId: partner.id, counterpartyAccountId: partner.accountId });
        expect(suggestion.confidence).toBeGreaterThanOrEqual(AI_THRESHOLD);
        expect(suggestion.reason).toMatch(/repeated 4 times.*always 1 day (after|before)/);
        expect(suggestion.reason.length).toBeLessThanOrEqual(300);
      }
    });
  });

  it("still needs the provider's agreement", () => {
    const { debits, rows } = weekly();
    for (const p of [0.6, 0.5, 0.05]) {
      const { suggestion } = agree(debits[1], rows, p);
      expect(suggestion).toMatchObject({ action: "outgoing", counterpartId: null });
      expect(suggestion.confidence).toBeLessThan(AI_THRESHOLD);
    }
  });

  it("is not proven with fewer than three cycles", () => {
    const { debits, rows } = weekly(2);
    const { plan, suggestion } = agree(debits[0], rows);
    expect(plan.options[0].series).toBeUndefined();
    expect(suggestion.confidence).toBeLessThan(AI_THRESHOLD);
  });

  const broken: [string, (w: Weekly) => ReviewRow[]][] = [
    ["different reference numbers hidden by provider masking", ({ debits, credits }) => [
      ...debits.map((r, i) => ({ ...r, description: `${r.description} REF 81200${i}` })), ...credits,
    ]],
    ["a missing credit", ({ debits, credits }) => [...debits, ...credits.slice(0, 3)]],
    ["a duplicated credit", ({ rows, credits }) => [...rows, { ...credits[1], id: "dup-credit" }]],
    ["a duplicated debit", ({ rows, debits }) => [...rows, { ...debits[2], id: "dup-debit" }]],
    ["an inconsistent lag", ({ debits, credits }) => [
      ...debits,
      ...credits.map((c, i) => (i === 2 ? { ...c, occurredOn: "2026-11-18" } : c)),
    ]],
    ["an unstable partner memo", ({ debits, credits }) => [
      ...debits,
      ...credits.map((c, i) => (i === 2 ? { ...c, description: "TFR FROM EVERYDAY HOUSEKEEPING TOPUP" } : c)),
    ]],
    ["no verified account link", ({ debits, credits }) => [
      ...debits.map((d) => ({ ...d, classification: internal("acc-bills", "low") })),
      ...credits,
    ]],
    ["an extraneous eligible leg", ({ rows }) => [
      ...rows,
      row({ description: "Transfer housekeeping reserve", amountCents: 22000, accountId: "acc-reserve", occurredOn: "2026-11-10", classification: { kind: "incoming" } }),
    ]],
    ["an extraneous eligible leg on the debit side", ({ rows }) => [
      ...rows,
      row({ description: "Transfer to savings", amountCents: -22000, accountId: "acc-reserve", occurredOn: "2026-11-11", classification: { kind: "outgoing" } }),
    ]],
    ["an ordinary member", ({ debits, credits }) => [
      ...debits.map((d, i) => (i === 3 ? { ...d, classification: { kind: "ordinary" } as const } : d)),
      ...credits,
    ]],
  ];

  it.each(broken)("falls back to the ordinary rules with %s", (_name, mutate) => {
    const source = weekly();
    const rows = mutate(source);
    for (const target of [source.debits[1], source.credits[1]]) {
      const { plan, suggestion } = agree(target, rows);
      expect(plan.options.some((option) => option.series)).toBe(false);
      expect(plan.options.length).toBeGreaterThan(0);
      expect(suggestion.confidence).toBeLessThan(AI_THRESHOLD);
    }
  });

  it("is not proven when cycles are too close to tell apart", () => {
    const { debits, rows } = weekly(4, 3);
    const { plan, suggestion } = agree(debits[1], rows);
    expect(plan.options.some((option) => option.series)).toBe(false);
    expect(suggestion.confidence).toBeLessThan(AI_THRESHOLD);
  });

  it("keeps a near-miss caveat, so a proven series stays tentative", () => {
    const { debits, rows } = weekly();
    const fee = row({ description: "Transfer housekeeping fee", amountCents: 21990, accountId: "acc-reserve", occurredOn: "2026-11-10", classification: { kind: "incoming" } });
    const { plan, suggestion } = agree(debits[1], [...rows, fee]);
    expect(plan.options[0].series).toBeDefined();
    expect(plan.options[0].caveats).toEqual(["a close but unequal amount also exists"]);
    expect(suggestion.confidence).toBeLessThan(AI_THRESHOLD);
    expect(suggestion.reason).toMatch(/Tentative/);
  });
});

describe("buildRequest", () => {
  it("asks one question per option and sends no ids, amounts, dates or account names", () => {
    const { out, rows } = threeWay();
    const request = buildRequest(out, planAssessment(out, rows), MODEL);
    expect(Object.keys(request.questions)).toEqual(["leg_1", "leg_2"]);
    expect(request.model).toBe(MODEL);
    const body = JSON.stringify(request);
    for (const secret of [out.id, rows[1].id, rows[2].id, "acc-", "Everyday", "150", "15000", "2026"]) {
      expect(body).not.toContain(secret);
    }
    expect(body).toContain("potters market");
  });

  it("masks spaced digit groups in what is sent", () => {
    const out = row({ description: "Transfer card 1234 5678 9012 3456 top up", amountCents: -500 });
    expect(JSON.stringify(buildRequest(out, planAssessment(out, [out]), MODEL))).not.toMatch(/1234|5678|9012|3456/);
  });

  it("asks a single near-amount question for a near-miss, and an outside-party question for a lone row", () => {
    const { out, rows } = camera();
    expect(Object.keys(buildRequest(out, planAssessment(out, rows), MODEL).questions)).toEqual(["near_leg"]);
    const dinner = row({ description: "Transfer to bowls club dinner", amountCents: -6800 });
    expect(Object.keys(buildRequest(dinner, planAssessment(dinner, [dinner]), MODEL).questions)).toEqual(["outside_party"]);
  });
});

describe("decide", () => {
  it("drafts an internal link with both ids when the model agrees and evidence is strong", () => {
    const { out, into, rows } = housekeeping();
    const suggestion = decide(out, planAssessment(out, rows), { leg_1: 0.96 });
    expect(suggestion).toMatchObject({
      action: "internal",
      counterpartyAccountId: "acc-bills",
      counterpartId: into.id,
      confidence: 96,
    });
    expect(suggestion.reason).not.toMatch(/row-|acc-|\d{5}/);
  });

  it("caps a confident model by thin rule evidence (rails only, no shared words)", () => {
    const bike = row({ description: "Osko bicycle repair North Pier Cycles", amountCents: -8900, occurredOn: "2026-11-05" });
    const futsal = row({
      description: "Fast Pymt futsal team reimbursement",
      amountCents: 8900,
      accountId: "acc-bills",
      occurredOn: "2026-11-06",
      classification: { kind: "incoming" },
    });
    const suggestion = decide(bike, planAssessment(bike, [bike, futsal]), { leg_1: 0.99 });
    expect(suggestion.action).toBe("internal");
    expect(suggestion.confidence).toBeLessThan(AI_THRESHOLD);
  });

  it("falls back to a one-sided draft when the model says the narratives differ", () => {
    const bike = row({ description: "Osko bicycle repair North Pier Cycles", amountCents: -8900 });
    const futsal = row({
      description: "Fast Pymt futsal team reimbursement",
      amountCents: 8900,
      accountId: "acc-bills",
      classification: { kind: "incoming" },
    });
    expect(decide(bike, planAssessment(bike, [bike, futsal]), { leg_1: 0.05 })).toMatchObject({
      action: "outgoing",
      counterpartId: null,
      counterpartyAccountId: null,
      confidence: 95,
    });
  });

  it("picks the single best-supported leg of the $150 three-way as a tentative link below the threshold", () => {
    const { out, bills, rows } = threeWay();
    const suggestion = decide(out, planAssessment(out, rows), { leg_1: 0.04, leg_2: 0.93 });
    expect(suggestion).toMatchObject({ action: "internal", counterpartId: bills.id, counterpartyAccountId: "acc-bills" });
    expect(suggestion.confidence).toBeLessThan(AI_THRESHOLD);
    expect(suggestion.reason).toMatch(/Tentative/);
  });

  it("does not pick when two options are both plausible or neither stands out", () => {
    const { out, rows } = threeWay();
    for (const answers of [{ leg_1: 0.85, leg_2: 0.9 }, { leg_1: 0.5, leg_2: 0.4 }, { leg_1: 0.9, leg_2: 0.5 }]) {
      const suggestion = decide(out, planAssessment(out, rows), answers);
      expect(suggestion).toMatchObject({ action: "outgoing", counterpartId: null });
      expect(suggestion.confidence).toBeLessThan(AI_THRESHOLD);
    }
  });

  it("keeps the $230 four-day settlement a tentative internal link", () => {
    const { out, into, rows } = fourDay();
    const suggestion = decide(out, planAssessment(out, rows), { leg_1: 0.97 });
    expect(suggestion).toMatchObject({ action: "internal", counterpartId: into.id });
    expect(suggestion.confidence).toBeLessThan(AI_THRESHOLD);
    expect(suggestion.reason).toMatch(/4 days/);
  });

  it("never reaches the threshold when options were truncated", () => {
    const out = row({ description: "Transfer out", amountCents: -1000 });
    const legs = Array.from({ length: 6 }, (_, i) =>
      row({ description: "Transfer in", amountCents: 1000, accountId: `acc-${i}`, classification: { kind: "incoming" } }),
    );
    const plan = planAssessment(out, [out, ...legs]);
    const suggestion = decide(out, plan, { leg_1: 0.95, leg_2: 0.01, leg_3: 0.01, leg_4: 0.01 });
    expect(suggestion.action).toBe("outgoing");
    expect(suggestion.confidence).toBeLessThan(AI_THRESHOLD);
  });

  it("stays below the threshold when the model is unsure", () => {
    const { out, rows } = housekeeping();
    const suggestion = decide(out, planAssessment(out, rows), { leg_1: 0.5 });
    expect(suggestion.action).toBe("outgoing");
    expect(suggestion.confidence).toBeLessThan(AI_THRESHOLD);
  });

  it("explains a fee mismatch as manual and never links it", () => {
    const { out, rows } = camera();
    const suggestion = decide(out, planAssessment(out, rows), { near_leg: 0.99 });
    expect(suggestion).toMatchObject({ action: "outgoing", counterpartId: null });
    expect(suggestion.confidence).toBeLessThan(AI_THRESHOLD);
    expect(suggestion.reason).toMatch(/unequal.*fee.*Manual/);
  });

  it("drafts a lone row by its sign, trusting an outside-party reading only when clear", () => {
    const dinner = row({ description: "Transfer to bowls club dinner", amountCents: -6800 });
    const plan = planAssessment(dinner, [dinner]);
    expect(decide(dinner, plan, { outside_party: 0.92 })).toMatchObject({ action: "outgoing", confidence: 92 });
    expect(decide(dinner, plan, { outside_party: 0.4 }).confidence).toBeLessThan(AI_THRESHOLD);

    const refund = row({ description: "Transfer from campsite refund", amountCents: 7500, classification: { kind: "incoming" } });
    expect(decide(refund, planAssessment(refund, [refund]), { outside_party: 0.9 }).action).toBe("incoming");
  });

  it("never lets a named household account with no leg reach the threshold", () => {
    const lone = row({ description: "ONLINE TRANSFER TO 000990303 HOUSEKEEPING", classification: internal("acc-bills", "high") });
    const suggestion = decide(lone, planAssessment(lone, [lone]), { outside_party: 0.99 });
    expect(suggestion.confidence).toBeLessThan(AI_THRESHOLD);
  });
});

describe("assertSuggestion", () => {
  it("rejects an internal draft whose counterpart is not a valid leg", () => {
    const { out, rows } = housekeeping();
    const bad = {
      action: "internal" as const,
      counterpartyAccountId: "acc-bills",
      counterpartId: "not-in-batch",
      confidence: 90,
      reason: "x",
    };
    expect(() => assertSuggestion(out, rows, bad)).toThrow(AiReviewError);
    const wrongSign = { action: "incoming" as const, counterpartyAccountId: null, counterpartId: null, confidence: 90, reason: "x" };
    expect(() => assertSuggestion(out, rows, wrongSign)).toThrow(AiReviewError);
  });
});

describe("parseAnswers", () => {
  it("accepts well-formed noul answers", () => {
    expect(parseAnswers({ model: "jev-1.14.0", answers: { leg_1: { type: "noul", noul: 0.5 } } }, ["leg_1"])).toEqual({ leg_1: 0.5 });
  });

  it.each([
    null,
    "text",
    {},
    { answers: [] },
    { answers: {} },
    { answers: { leg_1: { type: "choice", choice: "a" } } },
    { answers: { leg_1: { type: "noul", noul: 1.2 } } },
    { answers: { leg_1: { type: "noul", noul: -0.1 } } },
    { answers: { leg_1: { type: "noul", noul: "0.9" } } },
    { answers: { leg_1: { type: "noul", noul: null } } },
  ])("rejects %j", (payload) => {
    expect(() => parseAnswers(payload, ["leg_1"])).toThrow(AiReviewError);
  });
});

describe("provider over HTTP", () => {
  let server: Server | undefined;
  let requests: { headers: IncomingMessage["headers"]; body: unknown }[] = [];

  async function serve(respond: (res: import("node:http").ServerResponse) => void) {
    requests = [];
    server?.closeAllConnections();
    server = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        requests.push({ headers: req.headers, body: JSON.parse(raw) });
        respond(res);
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/systemone`;
  }

  afterEach(async () => {
    server?.closeAllConnections();
    await new Promise((resolve) => server?.close(resolve));
    server = undefined;
  });

  const json = (res: import("node:http").ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  };

  it("makes one authenticated System One call and drafts an internal link", async () => {
    const { out, into, rows } = housekeeping();
    const endpoint = await serve((res) =>
      json(res, 200, { model: "jev-1.14.0", answers: { leg_1: { type: "noul", noul: 0.93 } }, usage: { input_tokens: 90, output_tokens: 4 } }),
    );
    const suggestion = await assessImportRowWith(out, rows, KEY, MODEL, { endpoint });
    expect(suggestion).toMatchObject({ action: "internal", counterpartId: into.id, counterpartyAccountId: "acc-bills", confidence: 93 });
    expect(requests).toHaveLength(1);
    expect(requests[0].headers.authorization).toBe(`Bearer ${KEY}`);
    expect(requests[0].body).toMatchObject({ model: MODEL, questions: { leg_1: { type: "noul" } } });
  });

  it("asks every hard row exactly once: three-way options in one call, near-miss in one call", async () => {
    const { out, bills, rows } = threeWay();
    const endpoint = await serve((res) =>
      json(res, 200, { answers: { leg_1: { type: "noul", noul: 0.04 }, leg_2: { type: "noul", noul: 0.93 } } }),
    );
    const tentative = await assessImportRowWith(out, rows, KEY, MODEL, { endpoint });
    expect(tentative).toMatchObject({ action: "internal", counterpartId: bills.id });
    expect(tentative.confidence).toBeLessThan(AI_THRESHOLD);
    expect(requests).toHaveLength(1);
    expect(Object.keys((requests[0].body as { questions: object }).questions)).toEqual(["leg_1", "leg_2"]);

    const fee = camera();
    const nearEndpoint = await serve((res) => json(res, 200, { answers: { near_leg: { type: "noul", noul: 0.9 } } }));
    const manual = await assessImportRowWith(fee.out, fee.rows, KEY, MODEL, { endpoint: nearEndpoint });
    expect(manual).toMatchObject({ action: "outgoing", counterpartId: null });
    expect(manual.confidence).toBeLessThan(AI_THRESHOLD);
    expect(requests).toHaveLength(1);
  });

  it.each([
    [401, /key was rejected/],
    [403, /not covered/],
    [429, /rate limited/],
    [529, /overloaded/],
    [500, /unavailable/],
    [404, /Settings/],
    [410, /Settings/],
  ])("maps HTTP %i to a safe message and does not retry", async (status, message) => {
    const { out, rows } = housekeeping();
    const endpoint = await serve((res) => json(res, status, { error: { message: `leak ${KEY} row-1 000990303` } }));
    const error = await assessImportRowWith(out, rows, KEY, MODEL, { endpoint }).catch((e) => e);
    expect(error).toBeInstanceOf(AiReviewError);
    expect(error.message).toMatch(message);
    expect(error.message).not.toContain(KEY);
    expect(error.message).not.toContain("000990303");
    expect(requests).toHaveLength(1);
  });

  it.each([
    ["not json", "<html>"],
    ["missing answer", { answers: {} }],
    ["probability out of range", { answers: { leg_1: { type: "noul", noul: 7 } } }],
  ])("fails closed on bad output: %s", async (_name, body) => {
    const { out, rows } = housekeeping();
    const endpoint = await serve((res) => json(res, 200, body));
    const error = await assessImportRowWith(out, rows, KEY, MODEL, { endpoint }).catch((e) => e);
    expect(error).toBeInstanceOf(AiReviewError);
    expect(error.code).toBe("bad_output");
  });

  it("times out with a safe message", async () => {
    const { out, rows } = housekeeping();
    const endpoint = await serve(() => undefined);
    const error = await assessImportRowWith(out, rows, KEY, MODEL, { endpoint, timeoutMs: 50 }).catch((e) => e);
    expect(error).toBeInstanceOf(AiReviewError);
    expect(error.code).toBe("timeout");
  });

  it("does not follow redirects with the key", async () => {
    const { out, rows } = housekeeping();
    const endpoint = await serve((res) => {
      res.writeHead(307, { location: "http://127.0.0.1:9/elsewhere" });
      res.end();
    });
    const error = await assessImportRowWith(out, rows, KEY, MODEL, { endpoint }).catch((e) => e);
    expect(error).toBeInstanceOf(AiReviewError);
    expect(requests).toHaveLength(1);
  });
});

describe("assessImportRow", () => {
  it("rejects a missing or malformed key before any work", async () => {
    const { out, rows } = housekeeping();
    for (const key of ["", "short", "has space in it 123"]) {
      await expect(assessImportRow(out, rows, key, MODEL)).rejects.toMatchObject({ code: "config" });
    }
  });
});
