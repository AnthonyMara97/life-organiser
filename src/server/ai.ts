import { db } from "@/lib/db";

/**
 * AI usage accounting and the monthly cap (AI-4). Every Jev/API call writes a
 * row here so the cap is enforceable and the spend auditable.
 */

/**
 * Jev's cost for one call, in integer cents. Jev is $0.042 per 1M input tokens
 * and free on output (D41). Sub-cent costs are rounded up to 1 cent so the cap
 * errs on the safe side — a single call is trivially cheap, but the cap must
 * still bite if calls run away.
 */
export function estimateJevCostCents(inputTokens: number): number {
  if (inputTokens <= 0) return 0;
  // $0.042 / 1e6 tokens × 100 cents-per-dollar = 0.042 / 1e4 cents per token.
  return Math.max(1, Math.ceil((inputTokens * 0.042) / 10_000));
}

const DEFAULT_MONTHLY_BUDGET_CENTS = 500; // $5 AUD — generous for two people.

export function aiMonthlyBudgetCents(): number {
  const raw = process.env.AI_MONTHLY_BUDGET_CENTS;
  const parsed = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(parsed) && parsed >= 0
    ? parsed
    : DEFAULT_MONTHLY_BUDGET_CENTS;
}

export async function recordAiUsage(input: {
  householdId: string;
  userId: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostCents: number;
  feature: string;
}): Promise<string> {
  const row = await db.aiUsage.create({ data: input });
  return row.id;
}

/** Total estimated spend (cents) for the current calendar month. */
export async function monthlyAiSpendCents(householdId: string): Promise<number> {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const aggregate = await db.aiUsage.aggregate({
    where: { householdId, createdAt: { gte: monthStart } },
    _sum: { estimatedCostCents: true },
  });
  return aggregate._sum.estimatedCostCents ?? 0;
}

export async function isOverMonthlyAiCap(householdId: string): Promise<boolean> {
  return (await monthlyAiSpendCents(householdId)) >= aiMonthlyBudgetCents();
}
