"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import {
  copyPreviousBudget,
  createBudgetMonth,
  removeBudgetLine,
  setBudgetLine,
  type BudgetActionResult,
} from "@/actions/budgets";
import { budgetBarState } from "@/lib/budget-maths";
import { formatCents } from "@/lib/money";
import type {
  BudgetLineView,
  BudgetOverview as BudgetOverviewData,
} from "@/server/budgets";

const fieldClass =
  "mt-1 w-full rounded-md border border-line bg-canvas px-3 py-2 text-base text-ink placeholder:text-ink-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const primaryButton =
  "rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60";
const secondaryButton =
  "rounded-md border border-line px-4 py-2 text-sm font-medium text-ink-muted hover:bg-accent-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60";
const smallButton =
  "rounded-md border border-line px-2.5 py-1 text-xs font-medium text-ink-muted hover:bg-accent-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60";

/** Cents back to a dollars string for an editable input ("400.00"). */
function toInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

function BudgetBar({
  allocatedCents,
  spentCents,
}: {
  allocatedCents: number;
  spentCents: number;
}) {
  const { percent, overBudget } = budgetBarState(allocatedCents, spentCents);
  return (
    <div
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={`${percent}% used`}
      className="h-2 w-full overflow-hidden rounded-full bg-accent-soft"
    >
      <div
        className={`h-full rounded-full ${overBudget ? "bg-danger" : "bg-accent"}`}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

function LineRow({
  line,
  editing,
  editAmount,
  isPending,
  onEdit,
  onAmountChange,
  onSave,
  onCancel,
  onRemove,
}: {
  line: BudgetLineView;
  editing: boolean;
  editAmount: string;
  isPending: boolean;
  onEdit: () => void;
  onAmountChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  onRemove: () => void;
}) {
  return (
    <li className="rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink">{line.categoryName}</p>
          <p className="mt-0.5 text-xs text-ink-muted">
            Spent <span className="tabular-nums">{formatCents(line.spentCents)}</span>{" "}
            of <span className="tabular-nums">{formatCents(line.allocatedCents)}</span>
            {line.overBudget
              ? ` · over by ${formatCents(line.spentCents - line.allocatedCents)}`
              : ` · ${formatCents(line.remainingCents)} left`}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={onEdit} className={smallButton}>
            Edit
          </button>
          <button type="button" onClick={onRemove} className={smallButton}>
            Remove
          </button>
        </div>
      </div>

      <div className="mt-3">
        <BudgetBar
          allocatedCents={line.allocatedCents}
          spentCents={line.spentCents}
        />
      </div>

      {editing ? (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="block min-w-32 flex-1 text-xs font-medium text-ink-muted">
            Amount
            <input
              value={editAmount}
              onChange={(event) => onAmountChange(event.target.value)}
              inputMode="decimal"
              autoFocus
              className={fieldClass}
            />
          </label>
          <button type="button" onClick={onSave} disabled={isPending} className={primaryButton}>
            Save
          </button>
          <button type="button" onClick={onCancel} className={secondaryButton}>
            Cancel
          </button>
        </div>
      ) : null}

      {line.children.length > 0 ? (
        <ul className="mt-3 space-y-1 border-t border-line pt-2">
          {line.children.map((child) => (
            <li
              key={child.categoryId}
              className="flex items-center justify-between gap-2 text-sm"
            >
              <span className="text-ink-muted">↳ {child.name}</span>
              <span className="tabular-nums text-ink-muted">
                {formatCents(child.spentCents)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function BudgetOverview({
  month,
  overview,
}: {
  month: string;
  overview: BudgetOverviewData;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [addCategoryId, setAddCategoryId] = useState("");
  const [addAmount, setAddAmount] = useState("");

  const run = (action: () => Promise<BudgetActionResult>) => {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setEditingLineId(null);
      setEditAmount("");
      setAddCategoryId("");
      setAddAmount("");
      router.refresh();
    });
  };

  const period = overview.period;

  if (period === null) {
    return (
      <div className="space-y-6">
        {error ? (
          <p role="alert" className="rounded-lg border border-line bg-surface px-4 py-3 text-sm text-danger">
            {error}
          </p>
        ) : null}

        <section className="rounded-lg border border-dashed border-line bg-surface px-6 py-12 text-center">
          <p className="text-sm font-medium text-ink">
            No budget for this month yet.
          </p>
          <p className="mx-auto mt-2 max-w-sm text-xs leading-relaxed text-ink-muted">
            Start with a blank month, or copy last month&rsquo;s categories and
            amounts in one click.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => run(() => createBudgetMonth(month))}
              disabled={isPending}
              className={primaryButton}
            >
              Start empty
            </button>
            {overview.canCopyFrom ? (
              <button
                type="button"
                onClick={() => run(() => copyPreviousBudget(month))}
                disabled={isPending}
                className={secondaryButton}
              >
                Copy {overview.canCopyFrom.label}
              </button>
            ) : null}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error ? (
        <p role="alert" className="rounded-lg border border-line bg-surface px-4 py-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <section
        aria-label="Budget summary"
        className="grid gap-3 sm:grid-cols-3"
      >
        <div className="rounded-lg border border-line bg-surface p-4">
          <p className="text-xs text-ink-muted">Allocated</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
            {formatCents(overview.totalAllocatedCents)}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-4">
          <p className="text-xs text-ink-muted">Spent</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
            {formatCents(overview.totalSpentCents)}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-4">
          <p className="text-xs text-ink-muted">Unbudgeted</p>
          <p
            className={`mt-1 text-lg font-semibold tabular-nums ${
              overview.unbudgetedCents > 0 ? "text-danger" : "text-ink"
            }`}
          >
            {formatCents(overview.unbudgetedCents)}
          </p>
        </div>
      </section>

      <section className="rounded-lg border border-line bg-surface p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium text-ink">Categories</h2>
          <p className="text-xs text-ink-muted">
            Spent rolls up from subcategories
          </p>
        </div>

        {overview.lines.length === 0 ? (
          <p className="mt-2 text-sm text-ink-muted">
            No lines yet. Add a category below to start budgeting.
          </p>
        ) : (
          <ul className="mt-2 space-y-3">
            {overview.lines.map((line) => (
              <LineRow
                key={line.lineId}
                line={line}
                editing={editingLineId === line.lineId}
                editAmount={editAmount}
                isPending={isPending}
                onEdit={() => {
                  setEditingLineId(line.lineId);
                  setEditAmount(toInput(line.allocatedCents));
                }}
                onAmountChange={setEditAmount}
                onSave={() =>
                  run(() => setBudgetLine(period.id, line.categoryId, editAmount))
                }
                onCancel={() => setEditingLineId(null)}
                onRemove={() => run(() => removeBudgetLine(line.lineId))}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-line bg-surface p-4">
        <h2 className="text-sm font-medium text-ink">Add a category</h2>

        {overview.availableCategories.length === 0 ? (
          <p className="mt-2 text-sm text-ink-muted">
            Every active expense category is already budgeted.
          </p>
        ) : (
          <form
            className="mt-3 grid gap-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              if (!addCategoryId) {
                setError("Choose a category.");
                return;
              }
              run(() => setBudgetLine(period.id, addCategoryId, addAmount));
            }}
          >
            <label className="block text-xs font-medium text-ink-muted">
              Category
              <select
                value={addCategoryId}
                onChange={(event) => setAddCategoryId(event.target.value)}
                className={fieldClass}
              >
                <option value="" disabled>
                  Choose a category
                </option>
                {overview.availableCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-medium text-ink-muted">
              Amount
              <input
                value={addAmount}
                onChange={(event) => setAddAmount(event.target.value)}
                inputMode="decimal"
                placeholder="0.00"
                className={fieldClass}
              />
            </label>

            <button type="submit" disabled={isPending} className={primaryButton}>
              {isPending ? "Saving…" : "Add"}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
