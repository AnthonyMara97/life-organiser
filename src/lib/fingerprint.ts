import { createHash } from "node:crypto";

import { normaliseDescription } from "@/lib/csv-import";

/**
 * The dedupe key for an imported row (D31).
 *
 * It is a hash of the four things that make a bank transaction the same
 * transaction — the account, the day, the amount and the description — so two
 * exports of the same window compute the same fingerprint and the import can
 * recognise a repeat. It is NOT unique: a genuine second identical purchase
 * must survive, so dedupe is a multiset difference, not a uniqueness rule.
 */
export function transactionFingerprint(
  accountId: string,
  occurredOn: string,
  amountCents: number,
  description: string,
): string {
  const parts = [
    accountId,
    occurredOn,
    String(amountCents),
    normaliseDescription(description),
  ];

  return createHash("sha256").update(parts.join("|")).digest("hex");
}
