/**
 * Bank CSV parsing.
 *
 * The household's two banks export two different shapes, and neither has a
 * unique transaction id, so the importer must not assume a single column layout
 * (see docs/reference/csv-import-findings.md). Both are handled here:
 *
 * - Westpac internet banking — 8 columns:
 *   `Bank Account, Date, Narrative, Debit Amount, Credit Amount, Balance,
 *   Categories, Serial`, dates `dd/mm/yyyy`.
 * - Great Southern Bank app export — 5 columns:
 *   `Date, Description, Debit, Credit, Balance`, dates `dd Mon yyyy`, amounts
 *   carry a `$` and the balance a `CR`/`DR` marker.
 *
 * Money is parsed to signed integer cents here (D4): negative is money out.
 * The balance column is read too, so the importer can check the statement
 * reconciles (opening + imported sum = closing) before the rows are stored.
 */

const MONTH_INDEX: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

export type BankCsvFormat = "westpac" | "gsb";

export type ParsedTransaction = {
  /** Calendar day as ISO "YYYY-MM-DD". */
  occurredOn: string;
  /** The narrative/description, trimmed but otherwise verbatim. */
  description: string;
  /** Signed integer cents: negative is money out, positive is money in. */
  amountCents: number;
  /**
   * The running balance after this row, in signed integer cents, or null when
   * the cell was blank or unreadable. Captured for `reconcileStatementBalance`
   * and never stored on a transaction.
   */
  balanceCents: number | null;
};

export type ParseResult =
  | { ok: true; format: BankCsvFormat; rows: ParsedTransaction[] }
  | { ok: false; error: string };

/**
 * A small CSV tokenizer. Handles the cases a naive `split(",")` gets wrong:
 * quoted fields, a quote escaped as `""`, commas and newlines inside quotes,
 * CRLF line endings, and empty trailing rows.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  const n = text.length;

  // A UTF-8 BOM would become part of the first header cell otherwise.
  if (text.charCodeAt(0) === 0xfeff) {
    i = 1;
  }

  const pushField = () => {
    row.push(field);
    field = "";
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };

  while (i < n) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ",") {
      pushField();
      i += 1;
      continue;
    }
    if (ch === "\r") {
      if (text[i + 1] === "\n") {
        i += 1;
      }
      pushRow();
      i += 1;
      continue;
    }
    if (ch === "\n") {
      pushRow();
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }

  if (field !== "" || row.length > 0) {
    pushRow();
  }

  // Drop rows with no non-blank cell (a trailing newline creates one).
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

/** The fingerprint form of a description: lowercased, whitespace collapsed. */
export function normaliseDescription(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function parseMoneyToCents(value: string): number {
  let cleaned = value.trim();
  if (cleaned === "" || cleaned === "-") {
    return 0;
  }
  cleaned = cleaned
    .replace(/\$/g, "")
    .replace(/,/g, "")
    .replace(/\s/g, "")
    .replace(/(CR|DR)$/i, "");
  if (cleaned === "") {
    return 0;
  }
  const amount = Number(cleaned);
  if (!Number.isFinite(amount)) {
    throw new Error(`invalid amount "${value}"`);
  }
  return Math.round(amount * 100);
}

/**
 * Parses the running balance column to signed integer cents, tolerating what
 * the banks actually emit: a leading `$`, thousands separators, and a trailing
 * `CR` (credit balance) or `DR` (debit/overdrawn) marker. Unlike amount
 * parsing, a blank or unreadable balance returns null rather than failing the
 * file — the balance check is a sanity warning, not a reason to refuse rows.
 */
function parseBalanceToCents(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "") {
    return null;
  }

  // The marker sits at the very end, with or without a space before it.
  const marker = /(CR|DR)$/i.exec(trimmed.replace(/\s/g, ""));
  const isCredit = marker?.[1].toUpperCase() === "CR";
  const isDebit = marker?.[1].toUpperCase() === "DR";

  let body = trimmed.replace(/\s/g, "");
  if (marker) {
    body = body.slice(0, -2);
  }
  body = body.replace(/\$/g, "").replace(/,/g, "");

  if (body === "" || body === "-" || body === ".") {
    return null;
  }

  const amount = Number(body);
  if (!Number.isFinite(amount)) {
    return null;
  }

  const magnitude = Math.round(Math.abs(amount) * 100);
  if (isDebit) {
    return -magnitude;
  }
  if (isCredit) {
    return magnitude;
  }
  return Math.round(amount * 100);
}

function isoFromParts(year: number, month: number, day: number): string {
  const asUtc = new Date(Date.UTC(year, month - 1, day));
  const isRealDate =
    asUtc.getUTCFullYear() === year &&
    asUtc.getUTCMonth() === month - 1 &&
    asUtc.getUTCDate() === day;

  if (!isRealDate) {
    throw new Error(`invalid date ${year}-${month}-${day}`);
  }

  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseDmyToIso(value: string): string {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value.trim());
  if (!match) {
    throw new Error(`invalid date "${value}"`);
  }
  return isoFromParts(Number(match[3]), Number(match[2]), Number(match[1]));
}

function parseDMonYToIso(value: string): string {
  const match = /^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/.exec(value.trim());
  if (!match) {
    throw new Error(`invalid date "${value}"`);
  }
  const month = MONTH_INDEX[match[2]];
  if (month === undefined) {
    throw new Error(`invalid month in "${value}"`);
  }
  return isoFromParts(Number(match[3]), month + 1, Number(match[1]));
}

/**
 * Parses one bank CSV into signed transaction rows, detecting the layout from
 * the header. Any row that cannot be parsed fails the whole file — a partially
 * imported statement is worse than a refused one, and the user can see the
 * offending row number.
 */
export function parseBankCsv(text: string): ParseResult {
  const rows = parseCsv(text);
  if (rows.length === 0) {
    return { ok: false, error: "The file is empty." };
  }

  const header = rows[0].map((cell) => cell.trim());
  const has = (name: string) => header.includes(name);

  let format: BankCsvFormat;
  if (has("Narrative") && has("Debit Amount") && has("Credit Amount")) {
    format = "westpac";
  } else if (has("Description") && has("Debit") && has("Credit")) {
    format = "gsb";
  } else {
    return {
      ok: false,
      error: "Unrecognised CSV — expected a Westpac or Great Southern Bank export.",
    };
  }

  // The balance column is found by name so an extra column in a bank's layout
  // cannot shift it. If it is absent, every row's balance is null and the
  // reconcile check simply reports "unavailable".
  const balanceIndex = header.indexOf("Balance");

  const parsed: ParsedTransaction[] = [];

  for (let index = 1; index < rows.length; index += 1) {
    const cells = rows[index];

    try {
      let occurredOn: string;
      let description: string;
      let debit: number;
      let credit: number;

      if (format === "westpac") {
        occurredOn = parseDmyToIso(cells[1] ?? "");
        description = (cells[2] ?? "").trim();
        debit = parseMoneyToCents(cells[3] ?? "");
        credit = parseMoneyToCents(cells[4] ?? "");
      } else {
        occurredOn = parseDMonYToIso(cells[0] ?? "");
        description = (cells[1] ?? "").trim();
        debit = parseMoneyToCents(cells[2] ?? "");
        credit = parseMoneyToCents(cells[3] ?? "");
      }

      const amountCents = credit - debit;

      // A row with no amount and no description is a blank line, not a
      // transaction; a real bank row always has both.
      if (amountCents === 0 && description === "") {
        continue;
      }
      if (amountCents === 0) {
        throw new Error("has neither a debit nor a credit amount");
      }
      if (description === "") {
        throw new Error("has no description");
      }

      const balanceCents =
        balanceIndex >= 0 ? parseBalanceToCents(cells[balanceIndex] ?? "") : null;

      parsed.push({ occurredOn, description, amountCents, balanceCents });
    } catch (error) {
      return {
        ok: false,
        error: `Row ${index + 1}: ${
          error instanceof Error ? error.message : "could not be parsed"
        }.`,
      };
    }
  }

  return { ok: true, format, rows: parsed };
}

/**
 * The outcome of checking that a statement's running balance is internally
 * consistent — the FIN-8 balance check (opening balance + imported sum should
 * equal the closing balance).
 */
export type StatementBalanceCheck =
  | { kind: "unavailable" }
  | { kind: "reconciled"; openingCents: number; closingCents: number }
  | {
      kind: "mismatch";
      openingCents: number;
      closingCents: number;
      expectedClosingCents: number;
      differenceCents: number;
    };

/**
 * Checks a statement against itself, in the file's own row order.
 *
 * The opening balance is not a column — it is derived from the first row's
 * running balance minus that row's own net. Because the two banks export in
 * opposite orders (Westpac's data export is newest-first, Great Southern's app
 * export oldest-first), the direction is detected by comparing the first and
 * last row dates rather than assumed. A mismatch means the balance column does
 * not move by the visible transactions — a missing row in the middle, a
 * truncated file, or a mangled balance — and is reported as a warning, never a
 * refusal.
 */
export function reconcileStatementBalance(
  rows: Array<{
    occurredOn: string;
    amountCents: number;
    balanceCents: number | null;
  }>,
): StatementBalanceCheck {
  if (rows.length === 0 || rows.some((row) => row.balanceCents === null)) {
    return { kind: "unavailable" };
  }

  const first = rows[0];
  const last = rows[rows.length - 1];

  const oldestFirst = first.occurredOn <= last.occurredOn;
  const openingRow = oldestFirst ? first : last;
  const closingRow = oldestFirst ? last : first;

  const openingCents = (openingRow.balanceCents as number) - openingRow.amountCents;
  const closingCents = closingRow.balanceCents as number;
  const sumCents = rows.reduce((total, row) => total + row.amountCents, 0);
  const expectedClosingCents = openingCents + sumCents;

  if (expectedClosingCents === closingCents) {
    return { kind: "reconciled", openingCents, closingCents };
  }

  return {
    kind: "mismatch",
    openingCents,
    closingCents,
    expectedClosingCents,
    differenceCents: closingCents - expectedClosingCents,
  };
}
