/**
 * Transfer pairs, assembled from transfer legs.
 *
 * A transfer between two of the household's own accounts is two rows sharing a
 * `transferGroupId`: one leg is money out of the source account (negative),
 * the other is money into the destination (positive). Both legs are excluded
 * from income/expense totals, so a summary needs the pair, not the legs — the
 * amount that moved, and between which two accounts. This is pure and tested;
 * the database query that feeds it lives in `src/server/dashboard.ts`.
 */

export type TransferLeg = {
  groupId: string;
  amountCents: number;
  accountName: string;
  occurredOn: string; // ISO calendar day
};

export type TransferPairSummary = {
  groupId: string;
  /** The amount that moved, always positive. */
  amountCents: number;
  fromAccountName: string;
  toAccountName: string;
  /** The earliest of the two leg dates. */
  occurredOn: string;
};

/**
 * Groups legs by transfer id and reduces each group to the single pair a human
 * sees. The amount is the sum of the positive legs. A group missing a positive
 * or a negative side — which cannot happen in a correctly paired transfer — is
 * dropped rather than rendered as half a transfer.
 */
export function summariseTransferPairs(
  legs: TransferLeg[],
): TransferPairSummary[] {
  const byGroup = new Map<string, TransferLeg[]>();
  for (const leg of legs) {
    const group = byGroup.get(leg.groupId);
    if (group) {
      group.push(leg);
    } else {
      byGroup.set(leg.groupId, [leg]);
    }
  }

  const pairs: TransferPairSummary[] = [];
  for (const [groupId, group] of byGroup) {
    const incoming = group.filter((leg) => leg.amountCents > 0);
    const outgoing = group.filter((leg) => leg.amountCents < 0);
    if (incoming.length === 0 || outgoing.length === 0) {
      continue;
    }

    const amountCents = incoming.reduce((sum, leg) => sum + leg.amountCents, 0);
    // ISO days sort lexicographically in chronological order.
    const occurredOn = group.map((leg) => leg.occurredOn).sort()[0];

    pairs.push({
      groupId,
      amountCents,
      fromAccountName: outgoing[0].accountName,
      toAccountName: incoming[0].accountName,
      occurredOn,
    });
  }

  // Newest movement first, so the dashboard leads with what just happened.
  pairs.sort((a, b) => b.occurredOn.localeCompare(a.occurredOn));
  return pairs;
}
