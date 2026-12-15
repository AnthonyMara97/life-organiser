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
 * `action` is what the human said the row is: `internal` links two transfer
 * legs to a named counterparty account (no category, D32); `categorised`
 * files it as ordinary income/expense under a category and, because the human
 * confirmed it, writes the merchant rule (the "remember" step, D39).
 * `counterpartyAccountId` is required for `internal`, `categoryId` for
 * `categorised`.
 */
export const reviewDecisionSchema = z.object({
  id: z.string().min(1, "Choose a transaction"),
  action: z.enum(["internal", "categorised"]),
  counterpartyAccountId: z.string().min(1, "Choose the other account").optional(),
  categoryId: z.string().min(1, "Choose a category").optional(),
});

export const reviewDecisionsSchema = z.array(reviewDecisionSchema).max(500);
