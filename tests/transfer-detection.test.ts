import { describe, expect, it } from "vitest";

import { accountNumberHash } from "../src/lib/account-ref";
import { transactionFingerprint } from "../src/lib/fingerprint";
import { classifyImportedRow, isTransferLike } from "../src/lib/transfer-detection";

const accounts = [
  { id: "a1", name: "Joint spendings", bankRef: accountNumberHash("52229774") },
  { id: "a2", name: "Long-term savings", bankRef: accountNumberHash("52372819") },
  { id: "a3", name: "Personal", bankRef: null },
];

const row = (
  overrides: Partial<Parameters<typeof classifyImportedRow>[0]> = {},
) => ({
  accountId: "a3",
  description: "",
  amountCents: 0,
  occurredOn: "2026-11-01",
  ...overrides,
});

describe("classifyImportedRow", () => {
  it("names the counterparty with high confidence when its account number is in the text", () => {
    const result = classifyImportedRow(
      row({
        description: "Fee Free Txn Transfer To: 814282 52229774 O'Riordan Cassidy",
        amountCents: -30000,
      }),
      accounts,
      [],
    );
    expect(result).toEqual({
      kind: "internal",
      counterpartyAccountId: "a1",
      counterpartyName: "Joint spendings",
      confidence: "high",
    });
  });

  it("matches a silent transfer with no transfer marker, via amount and date", () => {
    const target = row({
      accountId: "a1",
      description: "Fast Pymt In REF:Mortgage",
      amountCents: 180000,
      occurredOn: "2026-11-11",
    });
    const batch = [
      target,
      {
        accountId: "a3",
        description: "WITHDRAWAL-OSKO PAYMENT 1161396 Anthony Marafioti",
        amountCents: -180000,
        occurredOn: "2026-11-11",
      },
    ];
    const result = classifyImportedRow(target, accounts, batch, ["marafioti"]);
    expect(result).toEqual({
      kind: "internal",
      counterpartyAccountId: "a3",
      counterpartyName: "Personal",
      confidence: "medium",
    });
  });

  it("scores an amount match as low confidence without a household name", () => {
    const target = row({
      accountId: "a1",
      description: "Fast Pymt In REF:Mortgage",
      amountCents: 180000,
      occurredOn: "2026-11-11",
    });
    const batch = [
      target,
      {
        accountId: "a3",
        description: "WITHDRAWAL-OSKO PAYMENT 1161396",
        amountCents: -180000,
        occurredOn: "2026-11-11",
      },
    ];
    const result = classifyImportedRow(target, accounts, batch, ["marafioti"]);
    expect(result).toMatchObject({ kind: "internal", confidence: "low" });
  });

  it("classifies money out with a transfer marker and no counterparty as outgoing", () => {
    expect(
      classifyImportedRow(
        row({ description: "TFR Westpac Bus", amountCents: -7000 }),
        accounts,
        [],
      ),
    ).toEqual({ kind: "outgoing" });
  });

  it("classifies money in with a transfer marker and no counterparty as incoming", () => {
    expect(
      classifyImportedRow(
        row({
          description: "Fee Free Txn From: Marafioti Anthony",
          amountCents: 100000,
        }),
        accounts,
        [],
      ),
    ).toEqual({ kind: "incoming" });
  });

  it("returns ordinary for an ordinary purchase", () => {
    expect(
      classifyImportedRow(
        row({ description: "EFTPOS DEBIT 0123 WOOLWORTHS METRO", amountCents: -4560 }),
        accounts,
        [],
      ),
    ).toEqual({ kind: "ordinary" });
  });

  it("does not flag the Fast Pymt / OSKO rails as transfers on their own", () => {
    expect(
      classifyImportedRow(
        row({ description: "Fast Pymt In REF:Hnry - MyAutonomy", amountCents: 12804 }),
        accounts,
        [],
      ),
    ).toEqual({ kind: "ordinary" });

    expect(
      classifyImportedRow(
        row({ description: "WITHDRAWAL-OSKO PAYMENT 1161396 Anthony Marafioti", amountCents: -180000 }),
        accounts,
        [],
      ),
    ).toEqual({ kind: "ordinary" });
  });

  it("ignores a blank bank reference", () => {
    expect(
      classifyImportedRow(
        row({ description: "EFTPOS DEBIT 0123 WOOLWORTHS", amountCents: -100 }),
        [{ id: "a3", name: "Personal", bankRef: "" }],
        [],
      ),
    ).toEqual({ kind: "ordinary" });
  });

  it("does not match an amount within the same account (a refund is not a transfer)", () => {
    const target = row({ description: "TFR Test", amountCents: -5000 });
    const batch = [
      target,
      { accountId: "a3", description: "Refund", amountCents: 5000, occurredOn: "2026-11-01" },
    ];
    expect(classifyImportedRow(target, accounts, batch)).toEqual({
      kind: "outgoing",
    });
  });

  it("does not match an amount outside the date window", () => {
    const target = row({ description: "TFR Test", amountCents: -5000 });
    const batch = [
      target,
      { accountId: "a1", description: "TFR Other", amountCents: 5000, occurredOn: "2026-11-10" },
    ];
    expect(classifyImportedRow(target, accounts, batch)).toEqual({
      kind: "outgoing",
    });
  });

  it("does not match a merchant purchase as a counterparty", () => {
    const target = row({
      description: "TFR Westpac Bus",
      amountCents: -2000,
      occurredOn: "2026-11-23",
    });
    const batch = [
      target,
      {
        accountId: "a1",
        description: "Card Purchase PAYW TSG ROXBURGH PARK",
        amountCents: -2000,
        occurredOn: "2026-11-25",
      },
    ];
    expect(classifyImportedRow(target, accounts, batch)).toEqual({
      kind: "outgoing",
    });
  });

  it("prefers the closest-date leg when several rows match on amount", () => {
    const target = row({
      accountId: "a1",
      description: "Fee Free Txn From: Marafioti Anthony",
      amountCents: 40000,
      occurredOn: "2026-11-05",
    });
    const batch = [
      target,
      {
        accountId: "a3",
        description: "Fee Free Txn Transfer To: Cassidy",
        amountCents: -40000,
        occurredOn: "2026-11-05",
      },
      {
        accountId: "a2",
        description: "Fast Pymt Out wedding dress",
        amountCents: -40000,
        occurredOn: "2026-11-08",
      },
    ];
    const result = classifyImportedRow(target, accounts, batch);
    expect(result).toMatchObject({
      kind: "internal",
      counterpartyAccountId: "a3",
    });
  });

  it("prefers the same-reference leg when dates are equal", () => {
    const target = row({
      accountId: "a1",
      description: "Fee Free Txn Destinys bday jacynt Transfer To: Cassidy",
      amountCents: -5000,
      occurredOn: "2026-11-01",
    });
    const batch = [
      target,
      {
        accountId: "a2",
        description: "Fast Pymt In REF:Destiny present x",
        amountCents: 5000,
        occurredOn: "2026-11-01",
      },
      {
        accountId: "a3",
        description: "Fee Free Txn From: Anthony REF: Destinys bday jacynt",
        amountCents: 5000,
        occurredOn: "2026-11-01",
      },
    ];
    const result = classifyImportedRow(target, accounts, batch);
    expect(result).toMatchObject({
      kind: "internal",
      counterpartyAccountId: "a3",
    });
  });
});

describe("isTransferLike", () => {
  it("is true for money-movement words", () => {
    expect(isTransferLike("Fast Pymt In REF:Mortgage")).toBe(true);
    expect(isTransferLike("WITHDRAWAL-OSKO PAYMENT")).toBe(true);
    expect(isTransferLike("Fee Free Txn From: O'Riordan Cassidy")).toBe(true);
  });

  it("is false for merchant purchases", () => {
    expect(isTransferLike("Card Purchase PAYW TSG")).toBe(false);
    expect(isTransferLike("EFTPOS DEBIT 0123 WOOLWORTHS")).toBe(false);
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
