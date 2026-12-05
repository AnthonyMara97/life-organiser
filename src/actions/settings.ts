"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { listDecisionModels, modelIdPattern } from "@/server/decision-models";
import { setHouseholdModel } from "@/server/household-model";

const modelIdSchema = z.string().regex(modelIdPattern);

export type ModelFormState = {
  status: "idle" | "error" | "success";
  message?: string;
};

/**
 * Saves the household's decision model for future AI review requests.
 *
 * The submitted id is never trusted: it is checked against the provider's
 * catalogue as it is right now, so a hand-made request naming a chat model, an
 * embedding model, a retired model or nonsense is refused. If the catalogue
 * cannot be read nothing is saved — the stored choice is left exactly as it
 * was rather than guessed at.
 */
export async function saveHouseholdModel(
  _previousState: ModelFormState,
  formData: FormData,
): Promise<ModelFormState> {
  const session = await auth();
  const householdId = session?.user?.householdId;

  if (!householdId) {
    return { status: "error", message: "Your session expired. Sign in again." };
  }

  const parsed = modelIdSchema.safeParse(formData.get("modelId"));
  if (!parsed.success) {
    return { status: "error", message: "Choose a model from the list." };
  }
  const modelId = parsed.data;

  const catalog = await listDecisionModels();
  if (!catalog.ok) {
    return {
      status: "error",
      message: "The model catalogue could not be reached, so nothing was changed. Try again shortly.",
    };
  }
  if (!catalog.models.some((model) => model.id === modelId)) {
    return {
      status: "error",
      message: "That model is not available for decisions right now. Reload the page for the current list.",
    };
  }

  try {
    await setHouseholdModel(householdId, modelId);
  } catch {
    return { status: "error", message: "The model could not be saved. Nothing was changed." };
  }

  revalidatePath("/settings");
  return { status: "success" };
}
