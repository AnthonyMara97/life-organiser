import { describe, expect, it } from "vitest";

import { transactionFingerprint } from "../src/lib/fingerprint";
import { detectTransferCandidate } from "../src/lib/transfer-detection";

const accounts = [
  { id: "a1", name: "Joint spendings", bankRef: "29774" },
  { id: "a2", name: "Long-term savings", bankRef: "72819" },
  { id: "a3", name: "Personal", bankRef: null },
];

describe("detectTransferCandidate", () => {
  it("names the counterparty when its bank reference is in the narrative", () => {
    const result = detectTransferCandidate(
      "Fee Free Txn Transfer To: 814282 52229774 O'Riordan Cassidy",
      -30000,
      accounts,
    );
    expect(result).toEqual({
      direction: "out",
      counterpartyAccountId: "a1",
      counterpartyName: "Joint spendings",
    });
  });

  it("flags a keyword-only transfer with no counterparty", () => {
    const result = detectTransferCandidate("TFR Westpac Bus", -7000, accounts);
    expect(result).toEqual({
      direction: "out",
      counterpartyAccountId: null,
      counterpartyName: null,
    });
  });

  it("reports money in as direction 'in'", () => {
    const result = detectTransferCandidate(
      "Fee Free Txn From: O'Riordan Cassidy",
      100000,
      accounts,
    );
    expect(result?.direction).toBe("in");
  });

  it("returns null for an ordinary purchase", () => {
    expect(
      detectTransferCandidate("EFTPOS DEBIT 0123 WOOLWORTHS METRO", -4560, accounts),
    ).toBeNull();
  });

  it("ignores a blank bank reference", () => {
    expect(
      detectTransferCandidate("EFTPOS DEBIT 0123 WOOLWORTHS", -100, [
        { id: "a3", name: "Personal", bankRef: "" },
      ]),
    ).toBeNull();
  });
});

describe("transactionFingerprint", () => {
  it("is stable for the same inputs", () => {
    const first = transactionFingerprint("a1", "2026-11-16", -1234, "EFTPOS DEBIT  WOOLWORTHS");
    const second = transactionFingerprint("a1", "2026-11-16", -1234, "EFTPOS DEBIT  WOOLWORTHS");
    expect(first).toBe(second);
  });

  it("ignores case and extra whitespace in the description", () => {
    const a = transactionFingerprint("a1", "2026-11-16", -1234, "EFTPOS Debit Woolworths");
    const b = transactionFingerprint("a1", "2026-11-16", -1234, "  eftpos debit   woolworths ");
    expect(a).toBe(b);
  });

  it("differs by account, amount or date", () => {
    const base = transactionFingerprint("a1", "2026-11-16", -1234, "coffee");
    expect(transactionFingerprint("a2", "2026-11-16", -1234, "coffee")).not.toBe(base);
    expect(transactionFingerprint("a1", "2026-11-17", -1234, "coffee")).not.toBe(base);
    expect(transactionFingerprint("a1", "2026-11-16", -1235, "coffee")).not.toBe(base);
  });
});
