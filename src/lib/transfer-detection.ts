/**
 * Transfer detection for imported rows.
 *
 * The bank gives no transaction type, so a transfer is recognised from two
 * signals only: a keyword in the narrative, or the counterparty's bank
 * reference appearing in it. Amount + date alone must NOT be trusted — real
 * exports showed that produces false positives (see
 * docs/reference/csv-import-findings.md).
 *
 * This is a pure "suggest, never confirm" function: it flags a row as a
 * candidate and names the most likely counterparty, and the review screen asks
 * a human to confirm before anything is paired.
 */

export type AccountRef = {
  id: string;
  name: string;
  /** The account's own reference (last 4–5 digits), or null if unset. */
  bankRef: string | null;
};

export type TransferCandidate = {
  direction: "in" | "out";
  counterpartyAccountId: string | null;
  counterpartyName: string | null;
};

/**
 * Words that mark a row as a possible transfer. Broad on purpose: recall
 * matters more than precision here, because the human decides. "Fast Pymt" and
 * "Osko" are included because they are the person-to-person transfer rails, even
 * though some of those payments are external rather than between accounts.
 */
export const TRANSFER_KEYWORD =
  /tfr\b|transfer|fee\s*free\s*txn|fast\s*pymt|osko/i;

/**
 * Suggests whether a row is a transfer and, if so, where the other leg is.
 *
 * A bank reference in the narrative is the strongest signal and names the
 * counterparty; a keyword alone flags the row but leaves the counterparty for
 * the human to choose. Returns null when neither signal is present.
 */
export function detectTransferCandidate(
  description: string,
  amountCents: number,
  otherAccounts: AccountRef[],
): TransferCandidate | null {
  const text = description.toLowerCase();
  const direction: "in" | "out" = amountCents < 0 ? "out" : "in";

  for (const account of otherAccounts) {
    const ref = account.bankRef?.trim().toLowerCase();
    if (ref && ref.length > 0 && text.includes(ref)) {
      return {
        direction,
        counterpartyAccountId: account.id,
        counterpartyName: account.name,
      };
    }
  }

  if (TRANSFER_KEYWORD.test(text)) {
    return {
      direction,
      counterpartyAccountId: null,
      counterpartyName: null,
    };
  }

  return null;
}
