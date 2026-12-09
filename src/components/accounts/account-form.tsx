"use client";

import { useActionState } from "react";

import { createAccount, type AccountFormState } from "@/actions/accounts";

const initialState: AccountFormState = { status: "idle" };

const fieldClass =
  "mt-1 w-full rounded-md border border-line bg-canvas px-3 py-2 text-base text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function AccountForm() {
  const [state, formAction, pending] = useActionState(
    createAccount,
    initialState,
  );

  const error = (field: string) => state.fieldErrors?.[field];

  // Remount with submitted values so the form keeps the user's input on error.
  const formKey = state.values ? JSON.stringify(state.values) : "initial";

  return (
    <form
      key={formKey}
      action={formAction}
      className="grid gap-3 sm:grid-cols-3"
    >
      <label className="block text-xs font-medium text-ink-muted">
        Name
        <input
          name="name"
          maxLength={60}
          autoComplete="off"
          required
          placeholder="Joint spendings"
          defaultValue={state.values?.name ?? ""}
          aria-invalid={error("name") ? true : undefined}
          className={fieldClass}
        />
        {error("name") ? (
          <span role="alert" className="mt-1 block text-xs text-danger">
            {error("name")}
          </span>
        ) : null}
      </label>

      <label className="block text-xs font-medium text-ink-muted">
        Type
        <select
          name="type"
          defaultValue={state.values?.type ?? "transaction"}
          className={fieldClass}
        >
          <option value="transaction">Transaction</option>
          <option value="savings">Savings</option>
          <option value="cash">Cash</option>
          <option value="credit">Credit card</option>
        </select>
      </label>

      <label className="block text-xs font-medium text-ink-muted">
        Account number (hashed, never stored)
        <input
          name="bankRef"
          maxLength={20}
          inputMode="numeric"
          autoComplete="off"
          placeholder="52229774"
          defaultValue={state.values?.bankRef ?? ""}
          aria-invalid={error("bankRef") ? true : undefined}
          className={fieldClass}
        />
        {error("bankRef") ? (
          <span role="alert" className="mt-1 block text-xs text-danger">
            {error("bankRef")}
          </span>
        ) : null}
      </label>

      {state.message ? (
        <p role="alert" className="text-sm text-danger sm:col-span-3">
          {state.message}
        </p>
      ) : null}

      <div className="sm:col-span-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
        >
          {pending ? "Saving…" : "Add account"}
        </button>
      </div>
    </form>
  );
}
