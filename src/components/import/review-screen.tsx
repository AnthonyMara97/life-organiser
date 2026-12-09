"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { finishImportReview } from "@/actions/import";
import { formatDayLabel } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import type { ReviewRow } from "@/server/import";

type Account = { id: string; name: string };
type Action = "internal" | "incoming" | "outgoing";

type RowState = {
  action: Action;
  counterpartyAccountId: string;
  reviewed: boolean;
};

const selectClass =
  "mt-1 w-full rounded-md border border-line bg-canvas px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function suggestedState(row: ReviewRow): RowState {
  const classification = row.classification;
  if (classification.kind === "internal") {
    return {
      action: "internal",
      counterpartyAccountId: classification.counterpartyAccountId,
      reviewed: false,
    };
  }
  if (classification.kind === "incoming") {
    return { action: "incoming", counterpartyAccountId: "", reviewed: false };
  }
  return { action: "outgoing", counterpartyAccountId: "", reviewed: false };
}

export function ReviewScreen({
  batchId,
  rows,
  accounts,
}: {
  batchId: string;
  rows: ReviewRow[];
  accounts: Account[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [state, setState] = useState<Record<string, RowState>>(() => {
    const initial: Record<string, RowState> = {};
    for (const row of rows) {
      if (row.classification.kind !== "ordinary") {
        initial[row.id] = suggestedState(row);
      }
    }
    return initial;
  });
  const [error, setError] = useState<string | null>(null);

  const candidates = rows.filter((row) => row.classification.kind !== "ordinary");
  const ordinary = rows.filter((row) => row.classification.kind === "ordinary");

  const canFinish = candidates.every((row) => {
    const current = state[row.id];
    return (
      current?.reviewed &&
      (current.action !== "internal" || current.counterpartyAccountId !== "")
    );
  });

  const update = (id: string, patch: Partial<RowState>) =>
    setState((previous) => ({
      ...previous,
      [id]: { ...previous[id], ...patch },
    }));

  const handleFinish = () => {
    const decisions = candidates.map((row) => {
      const current = state[row.id];
      return {
        id: row.id,
        action: current.action,
        counterpartyAccountId:
          current.action === "internal"
            ? current.counterpartyAccountId
            : undefined,
      };
    });

    startTransition(async () => {
      const result = await finishImportReview(batchId, decisions);
      if (result.ok) {
        if (result.oneSidedCount) {
          toast.success("Import confirmed", {
            description: `${result.linkedCount ?? 0} transfer${
              result.linkedCount === 1 ? "" : "s"
            } linked · ${result.oneSidedCount} left one-sided`,
          });
        } else {
          toast.success("Import confirmed");
        }
        router.push("/transactions");
      } else {
        setError(result.message ?? "Could not finish the review.");
      }
    });
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-ink-muted">
        {candidates.length} transaction{candidates.length === 1 ? "" : "s"} need
        your confirmation · {ordinary.length} auto-confirmed as ordinary.
      </p>

      <ul className="space-y-3">
        {candidates.map((row) => {
          const current = state[row.id];
          const classification = row.classification;
          const isGuessed =
            classification.kind === "internal" &&
            classification.confidence !== "high";

          return (
            <li
              key={row.id}
              className="rounded-lg border border-line bg-surface p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm text-ink">{row.description}</p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {formatDayLabel(row.occurredOn)} · {row.accountName}
                  </p>
                </div>
                <span
                  className={`whitespace-nowrap text-sm tabular-nums ${
                    row.amountCents < 0 ? "text-danger" : "text-ink"
                  }`}
                >
                  {formatCents(row.amountCents)}
                </span>
              </div>

              <div className="mt-3 grid gap-3 border-t border-line pt-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-ink-muted">
                  This transaction is
                  <select
                    value={current.action}
                    onChange={(event) =>
                      update(row.id, { action: event.target.value as Action })
                    }
                    className={selectClass}
                  >
                    <option value="internal">An internal transfer</option>
                    <option value="incoming">An incoming payment</option>
                    <option value="outgoing">An external transfer</option>
                  </select>
                </label>

                {current.action === "internal" ? (
                  <label className="block text-xs font-medium text-ink-muted">
                    To or from account
                    <select
                      value={current.counterpartyAccountId}
                      onChange={(event) =>
                        update(row.id, {
                          counterpartyAccountId: event.target.value,
                        })
                      }
                      className={selectClass}
                    >
                      <option value="" disabled>
                        Choose the other account
                      </option>
                      {accounts
                        .filter((account) => account.id !== row.accountId)
                        .map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.name}
                          </option>
                        ))}
                    </select>
                  </label>
                ) : null}

                {isGuessed ? (
                  <p className="text-xs text-ink-muted sm:col-span-2">
                    Guessed from a matching amount and date — check the account.
                  </p>
                ) : null}

                <label className="flex items-center gap-2 text-sm text-ink sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={current.reviewed}
                    onChange={(event) =>
                      update(row.id, { reviewed: event.target.checked })
                    }
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  Confirmed
                </label>
              </div>
            </li>
          );
        })}
      </ul>

      {ordinary.length > 0 ? (
        <details className="rounded-lg border border-dashed border-line bg-surface px-4 py-3">
          <summary className="cursor-pointer text-sm text-ink-muted">
            {ordinary.length} auto-confirmed transaction
            {ordinary.length === 1 ? "" : "s"} — not transfers
          </summary>
          <ul className="mt-3 space-y-2">
            {ordinary.map((row) => (
              <li
                key={row.id}
                className="flex items-start justify-between gap-2 text-sm"
              >
                <span className="min-w-0">
                  <span className="text-ink">{row.description}</span>
                  <span className="ml-2 text-xs text-ink-muted">
                    {formatDayLabel(row.occurredOn)} · {row.accountName}
                  </span>
                </span>
                <span
                  className={`whitespace-nowrap tabular-nums ${
                    row.amountCents < 0 ? "text-danger" : "text-ink"
                  }`}
                >
                  {formatCents(row.amountCents)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        onClick={handleFinish}
        disabled={isPending || !canFinish}
        className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
      >
        {isPending ? "Saving…" : "Finish and confirm"}
      </button>
    </div>
  );
}
