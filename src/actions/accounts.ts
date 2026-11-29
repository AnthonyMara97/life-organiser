"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { accountInputSchema } from "@/lib/validation/accounts";

export type AccountFormState = {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
  values?: { name: string; type: string; bankRef: string };
  savedAt?: number;
};

function fieldErrorsFrom(
  issues: readonly { path: PropertyKey[]; message: string }[],
) {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

/**
 * Creates an account.
 *
 * The household comes from the session; the name and type come from the form.
 * `bankRef` is stored as-is (masked display is the render layer's job, D33).
 */
export async function createAccount(
  _previousState: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const session = await auth();
  const householdId = session?.user?.householdId;

  const values = {
    name: String(formData.get("name") ?? ""),
    type: String(formData.get("type") ?? "transaction"),
    bankRef: String(formData.get("bankRef") ?? ""),
  };

  if (!householdId) {
    return {
      status: "error",
      message: "Your session expired. Sign in again.",
      values,
    };
  }

  const parsed = accountInputSchema.safeParse(values);

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
      values,
    };
  }

  await db.account.create({
    data: {
      householdId,
      name: parsed.data.name,
      type: parsed.data.type,
      bankRef: parsed.data.bankRef,
    },
  });

  revalidatePath("/accounts");
  revalidatePath("/import");
  return {
    status: "success",
    savedAt: Date.now(),
    values: { name: "", type: parsed.data.type, bankRef: "" },
  };
}
