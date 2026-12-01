import { z } from "zod";

/**
 * Account creation, validated on the server.
 *
 * `bankRef` is the full account number as it appears in the bank's statements
 * (e.g. the digits in "Transfer To: 814282 52229774"). It is optional — an
 * account can exist before its number is recorded — but without it the import
 * can't match that account's transfers by number. The server stores only a
 * one-way hash, never the number itself (D33).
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
    .max(20, "Keep the account number under 20 characters")
    .optional()
    .transform((value) => (value ? value.replace(/\s/g, "") : null)),
});

export type AccountInput = z.infer<typeof accountInputSchema>;
