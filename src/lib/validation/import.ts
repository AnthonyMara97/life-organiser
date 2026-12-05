import { z } from "zod";

/**
 * The shape of a CSV import arriving from the browser.
 *
 * The client reads each file's text and sends it with the account it was
 * mapped to. The server re-validates everything: the file content is untrusted
 * input, and the account must belong to the session's household (checked in the
 * action, not here).
 */
export const importEntrySchema = z.object({
  accountId: z.string().min(1, "Choose an account"),
  fileName: z.string().trim().min(1, "Name the file").max(200),
  content: z.string().min(1, "The file is empty").max(5_000_000, "File too large"),
});

export const importEntriesSchema = z.array(importEntrySchema).min(1).max(20);

export type ImportEntry = z.infer<typeof importEntrySchema>;

/**
 * One row's decision from the review screen.
 *
 * `action` is what the human said the row is: an internal transfer, an incoming
 * payment (external income), or an outgoing one (external transfer/expense).
 *
 * An `internal` decision names *both* the counterparty account and the exact
 * counterpart row (`counterpartId`): a transfer is never paired from an account
 * and an amount alone, because several rows can qualify. The other leg must
 * decide the mirror image — the server checks that (src/lib/import-settlement).
 * `incoming` / `outgoing` carry neither field, and a decision with fields it
 * should not have is rejected rather than quietly trimmed. Rows classified
 * `ordinary` are auto-confirmed and carry no decision.
 */
const internalDecisionSchema = z.strictObject({
  id: z.string().min(1, "Choose a transaction"),
  action: z.literal("internal"),
  counterpartyAccountId: z.string().min(1, "Choose the other account"),
  counterpartId: z.string().min(1, "Choose the matching transaction"),
});

const externalDecisionSchema = z.strictObject({
  id: z.string().min(1, "Choose a transaction"),
  action: z.enum(["incoming", "outgoing"]),
  counterpartyAccountId: z.undefined().optional(),
  counterpartId: z.undefined().optional(),
});

export const reviewDecisionSchema = z.discriminatedUnion("action", [
  internalDecisionSchema,
  externalDecisionSchema,
]);

export const reviewDecisionsSchema = z.array(reviewDecisionSchema).max(500);

export const importBatchIdSchema = z.string().min(1).max(100);

export type ReviewDecision = z.infer<typeof reviewDecisionSchema>;
export type InternalReviewDecision = z.infer<typeof internalDecisionSchema>;
