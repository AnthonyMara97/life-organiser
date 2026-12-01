/**
 * Transfer classification for imported rows.
 *
 * The bank gives no transaction type, so a transfer is recognised from three
 * signals, in decreasing trust:
 *
 * 1. Another account's number appears in the narrative — matched by hashing
 *    each digit-run and comparing to the account's stored hash (D33).
 * 2. A matching leg elsewhere in the batch — opposite sign, equal cents, within
 *    three days, in a *different* account, and that leg also looks like money
 *    moving rather than a merchant purchase.
 * 3. The bank's own transfer words.
 *
 * "Fast Pymt" and "Osko" are the instant-payment *rails*, not transfer markers:
 * they carry wages and gifts as often as money between the household's own
 * accounts. They are treated as "money movement" — enough to make a row a
 * *possible* transfer leg, never enough to confirm one on their own.
 *
 * Every row is classified into one of:
 *
 * - `ordinary`  — no transfer signal; an ordinary income/expense row.
 * - `internal`  — money between two tracked accounts, with a guessed
 *                 counterparty and a confidence level.
 * - `incoming`  — money in, transfer-like, no tracked counterparty.
 * - `outgoing`  — money out, transfer-like, no tracked counterparty.
 *
 * This is "suggest, never confirm": the classification is a guess the review
 * screen prefills, and a human tick decides.
 */

import {
  accountNumberCandidates,
  accountNumberHash,
} from "@/lib/account-ref";

export type AccountRef = {
  id: string;
  name: string;
  /** sha256 hash of the account's full number (D33); never the number itself. */
  bankRef: string | null;
};

/** One imported row, just the fields classification needs. */
export type RowRef = {
  accountId: string;
  description: string;
  amountCents: number;
  /** Calendar day as ISO "YYYY-MM-DD". */
  occurredOn: string;
};

export type Classification =
  | { kind: "ordinary" }
  | {
      kind: "internal";
      counterpartyAccountId: string;
      counterpartyName: string;
      confidence: "high" | "medium" | "low";
    }
  | { kind: "incoming" }
  | { kind: "outgoing" };

/**
 * Words the bank itself uses to mark a transfer — the strong, "the bank said
 * transfer" signal.
 */
export const TRANSFER_MARKER =
  /\btransfer\b|\btfr\b|fee\s*free\s*txn|auto\s*payment/i;

/**
 * Money-movement words. Broader than TRANSFER_MARKER: these say "money moved",
 * which makes a row a *possible* transfer leg but is not proof (wages and gifts
 * arrive on the same rails). Merchant purchases ("card purchase", "EFTPOS",
 * "BPAY") carry none of these, so they can never be mistaken for a leg.
 */
const MONEY_MOVEMENT =
  /transfer|tfr|fee\s*free\s*txn|auto\s*payment|fast\s*pymt|osko|deposit|withdrawal/i;

const MATCH_WINDOW_DAYS = 3;

function daysBetween(a: string, b: string): number {
  const aMs = new Date(`${a}T00:00:00.000Z`).getTime();
  const bMs = new Date(`${b}T00:00:00.000Z`).getTime();
  return Math.abs(aMs - bMs) / 86_400_000;
}

/** True when the description looks like money moving, not a merchant purchase. */
export function isTransferLike(description: string): boolean {
  return MONEY_MOVEMENT.test(description);
}

function hasSurname(description: string, surnames: string[]): boolean {
  const text = description.toLowerCase();
  return surnames.some((surname) => surname.length >= 3 && text.includes(surname));
}

/** Words too common to count as a distinctive reference between two legs. */
const STOPWORDS = new Set([
  "fee", "free", "txn", "transfer", "to", "from", "payment", "fast", "pymt",
  "osko", "deposit", "withdrawal", "auto", "ref", "the", "and", "for", "with",
  "of", "in", "out", "card", "purchase", "payw", "mobile", "online", "bpay",
]);

function distinctiveWords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  return new Set(words.filter((word) => word.length >= 3 && !STOPWORDS.has(word)));
}

function sharedWordCount(a: string, b: string): number {
  const wordsA = distinctiveWords(a);
  const wordsB = distinctiveWords(b);
  let count = 0;
  for (const word of wordsA) {
    if (wordsB.has(word)) count += 1;
  }
  return count;
}

/**
 * Finds the best matching leg in the batch: opposite sign, equal cents, within
 * the window, in a *different* account, and itself money-movement. When several
 * rows qualify, the closest date wins, with shared reference words as a
 * tiebreaker — never an arbitrary "first" match.
 */
function findAmountMatch(row: RowRef, batchRows: RowRef[]): RowRef | null {
  const candidates = batchRows.filter((other) => {
    if (other.accountId === row.accountId) return false;
    if (other.amountCents !== -row.amountCents) return false;
    if (daysBetween(row.occurredOn, other.occurredOn) > MATCH_WINDOW_DAYS) return false;
    return isTransferLike(other.description);
  });

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const dayDiff =
      daysBetween(row.occurredOn, a.occurredOn) -
      daysBetween(row.occurredOn, b.occurredOn);
    if (dayDiff !== 0) return dayDiff;
    return (
      sharedWordCount(row.description, b.description) -
      sharedWordCount(row.description, a.description)
    );
  });

  return candidates[0];
}

/**
 * Classifies one imported row.
 *
 * @param memberSurnames surnames of the household members, used only to raise
 *   the confidence of an amount-and-date match (a leg naming a household
 *   member is more likely a genuine transfer).
 */
export function classifyImportedRow(
  row: RowRef,
  accounts: AccountRef[],
  batchRows: RowRef[],
  memberSurnames: string[] = [],
): Classification {
  const direction: "in" | "out" = row.amountCents >= 0 ? "in" : "out";
  const text = row.description.toLowerCase();

  // 1. Another account's number in the narrative → internal, high confidence.
  for (const account of accounts) {
    if (account.id === row.accountId) continue;
    if (!account.bankRef) continue;
    const matched = accountNumberCandidates(row.description).some(
      (candidate) => accountNumberHash(candidate) === account.bankRef,
    );
    if (matched) {
      return {
        kind: "internal",
        counterpartyAccountId: account.id,
        counterpartyName: account.name,
        confidence: "high",
      };
    }
  }

  const hasMarker = TRANSFER_MARKER.test(text);

  // 2. Amount + date match across the batch, for money-movement rows.
  if (isTransferLike(row.description)) {
    const match = findAmountMatch(row, batchRows);
    if (match) {
      const counterparty = accounts.find((account) => account.id === match.accountId);
      if (counterparty) {
        const nameBoost =
          hasSurname(row.description, memberSurnames) ||
          hasSurname(match.description, memberSurnames);
        return {
          kind: "internal",
          counterpartyAccountId: counterparty.id,
          counterpartyName: counterparty.name,
          confidence: nameBoost ? "medium" : "low",
        };
      }
    }
  }

  // 3. The bank said "transfer" but there is no counterpart → one-sided.
  if (hasMarker) {
    return direction === "in" ? { kind: "incoming" } : { kind: "outgoing" };
  }

  // 4. Nothing transfer-like → ordinary.
  return { kind: "ordinary" };
}
