"use client";

import { useActionState, useState } from "react";

import { saveHouseholdModel } from "@/actions/settings";
import type { ModelFormState } from "@/actions/settings";

const initialState: ModelFormState = { status: "idle" };

type ModelOption = { id: string; name: string; description: string | null };

// Only ids, names and descriptions reach the browser; the provider key and the
// raw catalogue stay on the server.
export function ModelForm({
  current,
  models,
}: {
  current: string;
  models: ModelOption[];
}) {
  const [state, formAction, pending] = useActionState(
    saveHouseholdModel,
    initialState,
  );
  // An unavailable current model is not preselected: the user must pick a
  // real one, and nothing is written until they do.
  const [selected, setSelected] = useState(
    models.some((model) => model.id === current) ? current : "",
  );

  return (
    <form action={formAction} className="mt-3 space-y-3">
      <fieldset className="space-y-2">
        <legend className="sr-only">Decision model</legend>
        {models.map((model) => (
          <label
            key={model.id}
            className="flex min-h-12 cursor-pointer items-start gap-3 rounded-md border border-line bg-canvas p-3 has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring"
          >
            <input
              type="radio"
              name="modelId"
              value={model.id}
              checked={selected === model.id}
              onChange={() => setSelected(model.id)}
              className="mt-1 size-4 shrink-0 accent-current"
            />
            <span className="min-w-0 text-sm">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium text-ink">{model.name}</span>
                <code className="break-all text-xs text-ink-muted">{model.id}</code>
                {model.id === current ? (
                  <span className="rounded-full border border-line px-2 py-0.5 text-[10px] uppercase tracking-wide text-ink-muted">
                    Current
                  </span>
                ) : null}
              </span>
              {model.description ? (
                <span className="mt-1 block text-xs leading-relaxed text-ink-muted">
                  {model.description}
                </span>
              ) : null}
            </span>
          </label>
        ))}
      </fieldset>

      {state.status === "error" && state.message ? (
        <p role="alert" className="text-sm text-danger">
          {state.message}
        </p>
      ) : null}
      {state.status === "success" ? (
        <p role="status" className="text-sm text-ink-muted">
          Saved. New AI review requests will use this model.
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending || selected === "" || selected === current}
        className="w-full rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60 sm:w-auto"
      >
        {pending ? "Saving…" : "Save model"}
      </button>
    </form>
  );
}
