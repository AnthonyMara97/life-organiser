import { describe, expect, it } from "vitest";

import {
  normaliseDescription,
  parseBankCsv,
  parseCsv,
  reconcileStatementBalance,
} from "../src/lib/csv-import";

describe("parseCsv", () => {
  it("splits plain rows", () => {
    expect(parseCsv("a,b,c\n1,2,3\n")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("keeps a comma inside a quoted field", () => {
    expect(parseCsv('"a,b",c\n"x""y",z\n')).toEqual([
      ["a,b", "c"],
      ['x"y', "z"],
    ]);
  });

  it("handles CRLF line endings and trailing blanks", () => {
    expect(parseCsv("a,b\r\nc,d\r\n\r\n")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });
});

describe("parseBankCsv — Westpac 8-column", () => {
  const header =
    "Bank Account,Date,Narrative,Debit Amount,Credit Amount,Balance,Categories,Serial";

  it("parses a debit (money out) as negative cents", () => {
    const text = `${header}\n111222333,27/11/2026,"EFTPOS DEBIT 0123 WOOLWORTHS METRO, NORTH 27/11",45.60,,1120.40,POS,\n`;
    const result = parseBankCsv(text);

    expect(result).toEqual({
      ok: true,
      format: "westpac",
      rows: [
        {
          occurredOn: "2026-11-27",
          description: "EFTPOS DEBIT 0123 WOOLWORTHS METRO, NORTH 27/11",
          amountCents: -4560,
          balanceCents: 112040,
        },
      ],
    });
  });

  it("parses a credit (money in) as positive cents", () => {
    const text = `${header}\n111222333,25/11/2026,"DEPOSIT ONLINE 4567 TRANSFER FROM SAVINGS",,200.00,1166.00,CREDIT,\n`;
    const result = parseBankCsv(text);

    expect(result.ok && result.rows[0].amountCents).toBe(20000);
    expect(result.ok && result.rows[0].occurredOn).toBe("2026-11-25");
  });
});

describe("parseBankCsv — Great Southern 5-column", () => {
  const header = "Date,Description,Debit,Credit,Balance";

  it("parses $ amounts, CR markers and dd Mon yyyy dates", () => {
    const text = [
      header,
      "29 Oct 2026,Coffee at the corner,$5.50,,$120.00 CR",
      '01 Nov 2026,Salary deposit,,"$1,200.00","$1,300.00 CR"',
      "",
    ].join("\n");

    const result = parseBankCsv(text);

    expect(result).toEqual({
      ok: true,
      format: "gsb",
      rows: [
        {
          occurredOn: "2026-10-29",
          description: "Coffee at the corner",
          amountCents: -550,
          balanceCents: 12000,
        },
        {
          occurredOn: "2026-11-01",
          description: "Salary deposit",
          amountCents: 120000,
          balanceCents: 130000,
        },
      ],
    });
  });

  it("ignores the DR marker on the balance column", () => {
    const text = `${header}\n30 Oct 2026,Transfer To: 123 45678 Example,$300.00,,$100.00 DR\n`;
    const result = parseBankCsv(text);

    expect(result.ok && result.rows[0].amountCents).toBe(-30000);
  });
});

describe("parseBankCsv — failures", () => {
  it("rejects an unrecognised header", () => {
    const result = parseBankCsv("A,B,C\n1,2,3\n");
    expect(result).toEqual({
      ok: false,
      error: expect.stringMatching(/Unrecognised CSV/),
    });
  });

  it("rejects an empty file", () => {
    expect(parseBankCsv("")).toEqual({
      ok: false,
      error: "The file is empty.",
    });
  });

  it("reports the row number of a bad date", () => {
    const text =
      "Date,Description,Debit,Credit,Balance\n29 Oct 2026,Good,$5.50,,$1.00 CR\nnot a date,Bad,$1.00,,$2.00 CR\n";
    const result = parseBankCsv(text);
    expect(result).toEqual({
      ok: false,
      error: expect.stringMatching(/^Row 3:/),
    });
  });
});

describe("normaliseDescription", () => {
  it("lowercases and collapses whitespace", () => {
    expect(normaliseDescription("  EFTPOS DEBIT   0123  WOOLWORTHS ")).toBe(
      "eftpos debit 0123 woolworths",
    );
  });
});

describe("reconcileStatementBalance", () => {
  it("reconciles an oldest-first statement", () => {
    const rows = [
      { occurredOn: "2026-11-01", amountCents: -550, balanceCents: 9950 },
      { occurredOn: "2026-11-02", amountCents: 20000, balanceCents: 29950 },
    ];
    expect(reconcileStatementBalance(rows)).toEqual({
      kind: "reconciled",
      openingCents: 10500,
      closingCents: 29950,
    });
  });

  it("reconciles a newest-first statement", () => {
    const rows = [
      { occurredOn: "2026-11-02", amountCents: 20000, balanceCents: 29950 },
      { occurredOn: "2026-11-01", amountCents: -550, balanceCents: 9950 },
    ];
    expect(reconcileStatementBalance(rows)).toEqual({
      kind: "reconciled",
      openingCents: 10500,
      closingCents: 29950,
    });
  });

  it("flags a statement whose balances do not add up", () => {
    const rows = [
      { occurredOn: "2026-11-01", amountCents: -550, balanceCents: 9950 },
      { occurredOn: "2026-11-02", amountCents: 20000, balanceCents: 28950 },
    ];
    expect(reconcileStatementBalance(rows)).toEqual({
      kind: "mismatch",
      openingCents: 10500,
      closingCents: 28950,
      expectedClosingCents: 29950,
      differenceCents: -1000,
    });
  });

  it("reports unavailable when a balance is missing", () => {
    const rows = [
      { occurredOn: "2026-11-01", amountCents: -550, balanceCents: null },
      { occurredOn: "2026-11-02", amountCents: 20000, balanceCents: 29950 },
    ];
    expect(reconcileStatementBalance(rows)).toEqual({ kind: "unavailable" });
  });

  it("reports unavailable for no rows", () => {
    expect(reconcileStatementBalance([])).toEqual({ kind: "unavailable" });
  });
});
