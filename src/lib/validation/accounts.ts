import { z } from "zod";

/**
 * Account creation, validated on the server.
 *
 * `bankRef` is the account's own reference (last 4–5 digits of the account
 * number), used to match the counterparty named in an imported transfer's
 * narrative. It is optional — an account can exist before its reference is
 * recorded — but the import's transfer suggestion is weaker without it.
 */
export const accountInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name the account")
    .max(60, "Keep it under 60 characters"),
  type: z.enum(
    ["transaction", "savings", "cash", "credit"],
    "Choose an account type",
  ),
  bankRef: z
    .string()
    .trim()
    .max(20, "Keep the reference under 20 characters")
    .optional()
    .transform((value) => (value ? value : null)),
});

export type AccountInput = z.infer<typeof accountInputSchema>;
