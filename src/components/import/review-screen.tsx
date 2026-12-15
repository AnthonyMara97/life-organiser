"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { finishImportReview } from "@/actions/import";
import { formatDayLabel } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import type { ReviewRow } from "@/server/import";

type Account = { id: string; name: string };
type CategoryOption = {
  id: string;
  name: string;
  kind: "income" | "expense";
  parentName: string | null;
};
type Action = "internal" | "categorised";

type RowState = {
  action: Action;
  counterpartyAccountId: string;
  categoryId: string;
  reviewed: boolean;
};

const selectClass =
  "mt-1 w-full rounded-md border border-line bg-canvas px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function suggestedState(row: ReviewRow): RowState {
  if (row.classification.kind === "internal") {
    return {
      action: "internal",
      counterpartyAccountId: row.classification.counterpartyAccountId,
      categoryId: "",
      reviewed: false,
    };
  }
  return {
    action: "categorised",
    counterpartyAccountId: "",
    categoryId: row.categoryId ?? "",
    reviewed: false,
  };
}

function categoryLabel(category: CategoryOption): string {
  return category.parentName
    ? `${category.name} (${category.parentName})`
    : category.name;
}

export function ReviewScreen({
  batchId,
  rows,
  accounts,
  categories,
}: {
  batchId: string;
  rows: ReviewRow[];
  accounts: Account[];
  categories: CategoryOption[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [state, setState] = useState<Record<string, RowState>>(() => {
    const initial: Record<string, RowState> = {};
    for (const row of rows) {
      if (row.status === "needs_review") {
        initial[row.id] = suggestedState(row);
      }
    }
    return initial;
  });
  const [error, setError] = useState<string | null>(null);

  const pending = rows.filter((row) => row.status === "needs_review");
  const autoConfirmed = rows.filter((row) => row.status === "confirmed");

  const incomeCategories = categories.filter((category) => category.kind === "income");
  const expenseCategories = categories.filter((category) => category.kind === "expense");

  const canFinish = pending.every((row) => {
    const current = state[row.id];
    if (!current?.reviewed) return false;
    if (current.action === "internal") return current.counterpartyAccountId !== "";
    return current.categoryId !== "";
  });

  const update = (id: string, patch: Partial<RowState>) =>
    setState((previous) => ({
      ...previous,
      [id]: { ...previous[id], ...patch },
    }));

  const handleFinish = () => {
    const decisions = pending.map((row) => {
      const current = state[row.id];
      return {
        id: row.id,
        action: current.action,
        counterpartyAccountId:
          current.action === "internal"
            ? current.counterpartyAccountId
            : undefined,
        categoryId:
          current.action === "categorised" ? current.categoryId : undefined,
      };
    });

    startTransition(async () => {
      const result = await finishImportReview(batchId, decisions);
      if (result.ok) {
        const parts: string[] = [];
        if (result.linkedCount) {
          parts.push(
            `${result.linkedCount} transfer${result.linkedCount === 1 ? "" : "s"} linked`,
          );
        }
        if (result.categorisedCount) {
          parts.push(`${result.categorisedCount} categorised`);
        }
        if (result.oneSidedCount) {
          parts.push(`${result.oneSidedCount} left one-sided`);
        }
        toast.success("Import confirmed", { description: parts.join(" · ") });
        router.push("/transactions");
      } else {
        setError(result.message ?? "Could not finish the review.");
      }
    });
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-ink-muted">
        {pending.length} transaction{pending.length === 1 ? "" : "s"} need
        your confirmation · {autoConfirmed.length} auto-confirmed by the
        merchant system.
      </p>

      <ul className="space-y-3">
        {pending.map((row) => {
          const current = state[row.id];
          const classification = row.classification;
          const isGuessedTransfer =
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
                    {row.merchant ? ` · ${row.merchant}` : ""}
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
                    <option value="categorised">An income or expense</option>
                    <option value="internal">An internal transfer</option>
                  </select>
                </label>

                {current.action === "categorised" ? (
                  <label className="block text-xs font-medium text-ink-muted">
                    Category
                    <select
                      value={current.categoryId}
                      onChange={(event) =>
                        update(row.id, { categoryId: event.target.value })
                      }
                      className={selectClass}
                    >
                      <option value="" disabled>
                        Choose a category
                      </option>
                      <optgroup label="Income">
                        {incomeCategories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {categoryLabel(category)}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Expenses">
                        {expenseCategories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {categoryLabel(category)}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </label>
                ) : (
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
                )}

                {isGuessedTransfer ? (
                  <p className="text-xs text-ink-muted sm:col-span-2">
                    Guessed from a matching amount and date — check the account.
                  </p>
                ) : null}

                {current.action === "categorised" && row.categoryName ? (
                  <p className="text-xs text-ink-muted sm:col-span-2">
                    Suggested: {row.categoryName}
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

      {autoConfirmed.length > 0 ? (
        <details className="rounded-lg border border-dashed border-line bg-surface px-4 py-3">
          <summary className="cursor-pointer text-sm text-ink-muted">
            {autoConfirmed.length} auto-confirmed transaction
            {autoConfirmed.length === 1 ? "" : "s"} — matched a rule or passed
            the 80% gate
          </summary>
          <ul className="mt-3 space-y-2">
            {autoConfirmed.map((row) => (
              <li
                key={row.id}
                className="flex items-start justify-between gap-2 text-sm"
              >
                <span className="min-w-0">
                  <span className="text-ink">{row.description}</span>
                  <span className="ml-2 text-xs text-ink-muted">
                    {formatDayLabel(row.occurredOn)} · {row.accountName}
                    {row.categoryName ? ` · ${row.categoryName}` : ""}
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
