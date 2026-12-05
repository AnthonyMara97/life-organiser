/**
 * Settling an import review: which rows become transfer pairs, and which are
 * confirmed as they are.
 *
 * This is the pure half of "finish". It takes the batch's pending rows, the set
 * of rows that needed a human decision, and the decisions the human sent, and
 * either returns a plan that is safe to write or says why not. It never guesses:
 * a transfer is paired only when two rows name *each other*, so the plan is the
 * same however many rows happen to share an amount, and an incomplete or
 * self-contradicting review is refused whole instead of being repaired.
 *
 * The rules a pair must satisfy:
 *
 * - both rows are candidates in this batch and both decided `internal`;
 * - each names the other's id *and* account id, and the accounts differ;
 * - the amounts are equal and opposite in sign (and not zero);
 * - no row is claimed by a second row — one-to-one.
 *
 * There is deliberately no date window. The classifier only suggests matches
 * within three days; a human can pair a transfer that cleared later.
 *
 * Writing the plan (one transaction, refuse if anything moved) lives in
 * `src/server/import.ts`.
 */

import type {
  InternalReviewDecision,
  ReviewDecision,
} from "@/lib/validation/import";

/** One pending row of the batch, just the fields settlement checks. */
export type SettlementRow = {
  id: string;
  accountId: string;
  amountCents: number;
};

export type SettlementPlan = {
  /** Each internal transfer: the money-out leg and the money-in leg. */
  pairs: Array<{ outflow: SettlementRow; inflow: SettlementRow }>;
  /** Rows the human settled as incoming or outgoing, in row order. */
  externalIds: string[];
  /**
   * Every row that is not in a pair — ordinary rows and external decisions —
   * confirmed as they stand, in row order.
   */
  confirmIds: string[];
};

export type SettlementResult =
  | { ok: true; plan: SettlementPlan }
  | { ok: false; message: string };

function reject(message: string): SettlementResult {
  return { ok: false, message };
}

const RELOAD = "Reload the review and try again.";

/**
 * @param rows every live row of the batch (all of them must be pending).
 * @param candidateIds the rows that need a human decision — the ones the
 *   classifier did not call `ordinary`.
 * @param decisions what the human decided, already shape-validated.
 */
export function planSettlement(
  rows: SettlementRow[],
  candidateIds: ReadonlySet<string>,
  decisions: ReviewDecision[],
): SettlementResult {
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const decisionById = new Map<string, ReviewDecision>();

  for (const decision of decisions) {
    if (decisionById.has(decision.id)) {
      return reject(`A transaction has more than one decision. ${RELOAD}`);
    }
    if (!rowById.has(decision.id) || !candidateIds.has(decision.id)) {
      return reject(
        `A decision refers to a transaction that is not waiting for review in this import. ${RELOAD}`,
      );
    }
    decisionById.set(decision.id, decision);
  }

  for (const id of candidateIds) {
    if (!decisionById.has(id)) {
      return reject(
        "Every transaction that needs review must be decided before you finish.",
      );
    }
  }

  // Internal decisions with the two rows they join, collected as they pass the
  // per-decision checks.
  const links: Array<{
    row: SettlementRow;
    other: SettlementRow;
    otherDecision: InternalReviewDecision;
    decision: InternalReviewDecision;
  }> = [];
  const claims = new Map<string, number>();

  for (const decision of decisions) {
    const row = rowById.get(decision.id);
    if (!row) continue;

    if (decision.action !== "internal") {
      // Direction is the one fact an external decision can contradict. The
      // classifier calls zero "in", so zero may be incoming but never outgoing.
      const isMoneyIn = row.amountCents >= 0;
      if ((decision.action === "incoming") !== isMoneyIn) {
        return reject(
          "An incoming payment must be money in, and an outgoing one money out.",
        );
      }
      continue;
    }

    if (decision.counterpartId === row.id) {
      return reject("A transaction cannot be matched with itself.");
    }

    const other = rowById.get(decision.counterpartId);
    if (!other) {
      return reject(
        "A transfer's matching transaction is not part of this import.",
      );
    }
    if (!candidateIds.has(other.id)) {
      return reject(
        "A transfer's matching transaction is not one of the transactions waiting for review.",
      );
    }

    const otherDecision = decisionById.get(other.id);
    if (otherDecision?.action !== "internal") {
      return reject(
        "A transfer's matching transaction was marked as incoming or outgoing, not as a transfer.",
      );
    }

    if (other.accountId === row.accountId) {
      return reject("A transfer must be between two different accounts.");
    }
    if (decision.counterpartyAccountId !== other.accountId) {
      return reject(
        "The account chosen for a transfer is not the account of its matching transaction.",
      );
    }
    if (row.amountCents === 0 || row.amountCents + other.amountCents !== 0) {
      return reject(
        "A transfer's two sides must be the same amount in opposite directions.",
      );
    }

    claims.set(other.id, (claims.get(other.id) ?? 0) + 1);
    links.push({ row, other, otherDecision, decision });
  }

  for (const count of claims.values()) {
    if (count > 1) {
      return reject(
        "Two transactions are matched to the same transaction. Each can be in only one transfer.",
      );
    }
  }

  const pairs: SettlementPlan["pairs"] = [];
  const paired = new Set<string>();

  for (const { row, other, otherDecision, decision } of links) {
    // Both sides must say it: the other row has to name this one right back.
    if (
      otherDecision.counterpartId !== row.id ||
      otherDecision.counterpartyAccountId !== row.accountId
    ) {
      return reject(
        "A transfer must be confirmed from both sides, and its matching transaction is matched to a different one.",
      );
    }

    // Reciprocity makes every pair appear twice; record it from one side.
    if (decision.id < other.id) {
      const [outflow, inflow] =
        row.amountCents < 0 ? [row, other] : [other, row];
      pairs.push({ outflow, inflow });
      paired.add(row.id);
      paired.add(other.id);
    }
  }

  const externalIds: string[] = [];
  const confirmIds: string[] = [];
  for (const row of rows) {
    if (paired.has(row.id)) continue;
    confirmIds.push(row.id);
    if (decisionById.has(row.id)) {
      externalIds.push(row.id);
    }
  }

  return { ok: true, plan: { pairs, externalIds, confirmIds } };
}
