/**
 * Merchant extraction and normalisation — the "detect" step of the Week 8
 * merchant system (D39).
 *
 * Two pure functions drive it:
 *
 * - `extractMerchant` pulls a best-effort merchant name out of a raw bank
 *   narrative by stripping the bank's boilerplate (payment rails, terminal and
 *   reference digits, dates). It is deliberately conservative: it exists to
 *   compute a stable rule key and to seed the ABN lookup, never as the source
 *   of truth. Jev is the authoritative merchant extractor (D41); this function
 *   only has to be *stable* — the same store's repeat purchases must land on
 *   the same key — not perfect.
 * - `normaliseMerchantKey` turns a merchant name into the exact-match key a
 *   `MerchantRule` is stored under (D39): lowercased, whitespace collapsed,
 *   punctuation and legal suffixes ("Pty Ltd", "Limited", "Inc" …) stripped.
 */

// Legal-suffix words dropped from the *end* of a merchant key. "Group" is
// deliberately absent: "Sanyi Group" is more specific than "Sanyi" and still a
// stable key on its own.
const LEGAL_SUFFIXES = new Set([
  "pty",
  "ltd",
  "limited",
  "inc",
  "incorporated",
  "plc",
  "llc",
  "corp",
  "corporation",
  "co",
  "company",
]);

// Bank boilerplate that precedes the merchant in a narrative, lowercased.
// Ordered most-specific first so "debit card purchase" wins over
// "card purchase" and "deposit-osko payment" over "deposit".
const RAIL_PREFIXES = [
  "debit card purchase",
  "card purchase payw",
  "card purchase visa",
  "card purchase",
  "eftpos debit",
  "eftpos",
  "bpay bpay",
  "bpay",
  "epayment from",
  "fast pymt in",
  "fast pymt out",
  "deposit-osko payment",
  "deposit online",
  "deposit",
  "withdrawal-osko payment",
  "withdrawal mobile",
  "withdrawal",
  "fee free txn",
  "auto payment",
  "transfer",
  "tfr",
] as const;

/**
 * Strips one leading rail (a known payment-marker phrase) when it ends at a
 * word boundary — a separator confirms it, so "card" never matches "cardigan".
 */
function stripRail(text: string): string {
  const lower = text.toLowerCase();
  for (const prefix of RAIL_PREFIXES) {
    if (!lower.startsWith(prefix)) continue;
    const rest = text.slice(prefix.length);
    if (rest.length === 0 || /^[\s:/]+/.test(rest)) {
      return rest.replace(/^[\s:/]+/, "");
    }
  }
  return text;
}

/** Removes `dd/mm`, `dd/mm/yy` and `dd/mm/yyyy` date tokens. */
function stripDateTokens(text: string): string {
  return text.replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, " ");
}

/**
 * Removes 4+ digit runs — terminal/store numbers, BPAY and ePayment references,
 * card numbers, account numbers. Short runs ("7 Eleven") are kept.
 */
function stripLongDigitRuns(text: string): string {
  return text.replace(/\b\d{4,}\b/g, " ");
}

/**
 * Best-effort merchant name from a raw narrative. Returns "" when nothing
 * merchant-like survives (a bare rail, a transfer to a person, …).
 */
export function extractMerchant(description: string): string {
  let text = description.trim().replace(/\s+/g, " ");
  text = stripRail(text);
  // "REF: <digits>" and the word "ref" carry no merchant signal.
  text = text.replace(/\bref\b\s*:?\s*/gi, " ");
  text = stripDateTokens(text);
  text = stripLongDigitRuns(text);
  // A possessive apostrophe joins, never splits: "Walker's" → "Walkers".
  text = text.replace(/[''`´]/g, "");
  return text.replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
}

/**
 * The exact-match key a `MerchantRule` is stored under (D39).
 */
export function normaliseMerchantKey(value: string): string {
  const words = value
    .toLowerCase()
    .replace(/[''`´]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  while (words.length > 0 && LEGAL_SUFFIXES.has(words[words.length - 1])) {
    words.pop();
  }

  return words.join(" ");
}
