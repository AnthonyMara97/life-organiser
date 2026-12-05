"use server";

import { z } from "zod";

import { auth } from "@/lib/auth";
import type { AiSuggestion } from "@/lib/ai-review-types";
import { AiReviewError, assessImportRow } from "@/server/ai-reconcile";
import { listImportReview } from "@/server/import";
import { getHouseholdModel } from "@/server/household-model";

const id = z.string().min(1).max(128);
// Per-process protection against two tabs spending the same user's allowance
// simultaneously. Go enforces the subscription limits across server instances.
const inFlight = new Set<string>();

/** Only identifiers cross the client boundary. Rebuild the evidence from the
 * signed-in household's pending import; the model never receives DB access. */
export async function suggestImportRow(batchId: string, rowId: string): Promise<
  { ok: true; suggestion: AiSuggestion } | { ok: false; message: string }
> {
  const session = await auth();
  const householdId = session?.user?.householdId;
  const userId = session?.user?.id;
  if (!householdId || !userId) return { ok: false, message: "Your session expired. Sign in again." };
  if (!id.safeParse(batchId).success || !id.safeParse(rowId).success) {
    return { ok: false, message: "Invalid import or transaction." };
  }
  const key = process.env.OPENCODE_GO_API_KEY?.trim();
  if (!key) return { ok: false, message: "OpenCode Go is not configured. Add OPENCODE_GO_API_KEY to .env.local, or continue reviewing manually." };
  if (inFlight.has(userId)) return { ok: false, message: "Another AI review request is running. Wait for it to finish, then resume." };
  inFlight.add(userId);
  try {
    const rows = await listImportReview(householdId, batchId);
    const row = rows.find((item) => item.id === rowId);
    if (!row || row.classification.kind === "ordinary") {
      return { ok: false, message: "This transaction is not awaiting review in this import. Refresh to see its current state." };
    }
    const model = await getHouseholdModel(householdId);
    return { ok: true, suggestion: await assessImportRow(row, rows, key, model) };
  } catch (error) {
    return { ok: false, message: error instanceof AiReviewError ? error.message : "The AI review failed. No ledger changes were made. Resume or review manually." };
  } finally {
    inFlight.delete(userId);
  }
}
