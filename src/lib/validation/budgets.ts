import { z } from "zod";

import { isMonth } from "@/lib/dates";

/**
 * Budget input, validated on the server.
 *
 * A month arrives as "YYYY-MM" from the month selector. A line's amount arrives
 * as a dollars string ("400.00") and is parsed to cents in the action with
 * `parseCents`, the same boundary every other money field uses.
 */

/** A "YYYY-MM" month. */
export const budgetMonthSchema = z
  .string()
  .trim()
  .refine(isMonth, "Use a month like 2026-11");

export const budgetLineInputSchema = z.object({
  periodId: z.string().min(1, "Choose a budget month"),
  categoryId: z.string().min(1, "Choose a category"),
  amount: z.string().trim().min(1, "Enter an amount"),
});

export type BudgetLineInput = z.infer<typeof budgetLineInputSchema>;
