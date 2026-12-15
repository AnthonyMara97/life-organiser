import { redactDescription } from "@/lib/account-ref";
import { db } from "@/lib/db";
import { extractMerchant, normaliseMerchantKey } from "@/lib/merchant";
import { estimateJevCostCents, isOverMonthlyAiCap, recordAiUsage } from "@/server/ai";
import {
  isChoiceAnswer,
  isNoulAnswer,
  jevDecide,
  type JevChoiceQuestion,
  type JevNoulQuestion,
} from "@/server/jev";
import { lookupMerchant, type MerchantLookup } from "@/server/merchant-lookup";

/**
 * The merchant fallback chain (D39–D42), in trust order: exact rule match →
 * look-up facts → Jev → human. The chain only ever *classifies*; it never
 * writes a rule on its own — a `MerchantRule` is the human's confirmation
 * (the "remember" step), so only `upsertMerchantRule` called from a confirmed
 * decision writes one.
 */

/** One category as the Jev choice sees it. */
export type CategoryChoice = {
  id: string;
  name: string;
  kind: "income" | "expense";
  parentName: string | null;
};

export type MerchantResolution = {
  /** The clean merchant name for display, or null when none survived extraction. */
  merchant: string | null;
  /** The normalised rule key, or null when there is no merchant to key on. */
  merchantKey: string | null;
  /** The resolved category id — the rule's, or Jev's guess (pre-filled). */
  categoryId: string | null;
  /** 0–1. 1 for an exact rule match; Jev's calibrated confidence otherwise. */
  confidence: number;
  source: "rule" | "jev";
  /** Jev's tiebreak: P(internal transfer), or null on a rule hit. */
  internalTransferProbability: number | null;
  lookup: MerchantLookup;
};

/** The gate from D41: at or above this, the row auto-confirms. */
export const CONFIRMATION_THRESHOLD = 0.8;

function buildCriteria(categories: CategoryChoice[]): Record<string, string> {
  const criteria: Record<string, string> = {};
  for (const category of categories) {
    const kind = category.kind === "income" ? "income" : "expense";
    const parent = category.parentName ? `, under ${category.parentName}` : "";
    criteria[category.id] = `${category.name} (${kind}${parent})`;
  }
  return criteria;
}

export function findMerchantRule(householdId: string, merchantKey: string) {
  return db.merchantRule.findUnique({
    where: { householdId_merchantKey: { householdId, merchantKey } },
  });
}

export function upsertMerchantRule(input: {
  householdId: string;
  merchant: string;
  merchantKey: string;
  categoryId: string;
}) {
  return db.merchantRule.upsert({
    where: {
      householdId_merchantKey: {
        householdId: input.householdId,
        merchantKey: input.merchantKey,
      },
    },
    create: input,
    update: { merchant: input.merchant, categoryId: input.categoryId },
  });
}

export async function listMerchantRules(householdId: string) {
  const rules = await db.merchantRule.findMany({
    where: { householdId },
    select: { merchant: true, category: { select: { name: true } } },
    orderBy: { updatedAt: "desc" },
  });
  return rules.map((rule) => ({
    merchant: rule.merchant,
    categoryName: rule.category.name,
  }));
}

/**
 * Classifies one row through the chain. `categories` and `knownMerchants` are
 * loaded once per import (not per row) and passed in.
 */
export async function classifyMerchant(
  ctx: { householdId: string; userId: string },
  input: { description: string; amountCents: number },
  categories: CategoryChoice[],
  knownMerchants: string[],
): Promise<MerchantResolution> {
  const merchant = extractMerchant(input.description) || null;
  const merchantKey = merchant ? normaliseMerchantKey(merchant) : null;

  // 1. Exact rule match — a human-confirmed mapping, so maximum confidence.
  if (merchantKey) {
    const rule = await findMerchantRule(ctx.householdId, merchantKey);
    if (rule) {
      return {
        merchant: rule.merchant,
        merchantKey,
        categoryId: rule.categoryId,
        confidence: 1,
        source: "rule",
        internalTransferProbability: null,
        lookup: null,
      };
    }
  }

  // 2. Look-up facts (ABN) — never a category on their own.
  const lookup = merchant ? await lookupMerchant(merchant) : null;

  // Over the monthly cap: never auto-confirm on the model's word — hand the
  // row to the human without a guess.
  if (await isOverMonthlyAiCap(ctx.householdId)) {
    return {
      merchant,
      merchantKey,
      categoryId: null,
      confidence: 0,
      source: "jev",
      internalTransferProbability: null,
      lookup,
    };
  }

  // 3. Jev decides, grounded by the household's learned rules and the look-up.
  const categoryQuestion: JevChoiceQuestion = {
    type: "choice",
    instructions:
      "Categorise this bank transaction into the single best-fitting category. Prefer a specific child category over its parent. If nothing fits exactly, choose the closest match.",
    criteria: buildCriteria(categories),
  };
  const transferQuestion: JevNoulQuestion = {
    type: "noul",
    instructions:
      "Is this an internal transfer of money between the household's own bank accounts, rather than a purchase, a wage, a gift, or a payment to or from someone outside the household?",
  };

  const decision = await jevDecide({
    state: {
      description: redactDescription(input.description),
      amount_cents: input.amountCents,
      merchant: merchant ?? null,
      abn_lookup: lookup,
      known_merchants: knownMerchants.slice(0, 50),
    },
    questions: { category: categoryQuestion, transfer: transferQuestion },
  });

  const categoryAnswer = decision.answers.category;
  const transferAnswer = decision.answers.transfer;

  const categoryId = isChoiceAnswer(categoryAnswer)
    ? categoryAnswer.choice
    : null;
  const confidence = isChoiceAnswer(categoryAnswer)
    ? categoryAnswer.confidence
    : 0;
  const internalTransferProbability = isNoulAnswer(transferAnswer)
    ? transferAnswer.noul
    : null;

  const requestId = await recordAiUsage({
    householdId: ctx.householdId,
    userId: ctx.userId,
    model: decision.model,
    inputTokens: decision.inputTokens,
    outputTokens: decision.outputTokens,
    estimatedCostCents: estimateJevCostCents(decision.inputTokens),
    feature: "merchant-categorisation",
  });

  // Debug log — probabilities + threshold + request id, never the raw
  // description (the privacy rule).
  console.log(
    JSON.stringify({
      feature: "merchant-categorisation",
      model: decision.model,
      requestId,
      confidence: Number(confidence.toFixed(4)),
      threshold: CONFIRMATION_THRESHOLD,
      categoryId: categoryId ?? null,
      inputTokens: decision.inputTokens,
    }),
  );

  return {
    merchant,
    merchantKey,
    categoryId,
    confidence,
    source: "jev",
    internalTransferProbability,
    lookup,
  };
}
