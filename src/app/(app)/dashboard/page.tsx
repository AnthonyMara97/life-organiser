import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { MonthSelector } from "@/components/month-selector";
import { auth } from "@/lib/auth";
import {
  formatDayLabel,
  formatMonthLabel,
  isMonth,
  todayInTimeZone,
} from "@/lib/dates";
import { formatCents } from "@/lib/money";
import {
  getMonthOverview,
  getOutstandingCounts,
  getRecentActivity,
  listTransferPairs,
} from "@/server/dashboard";

export const metadata: Metadata = { title: "Dashboard — Life Organiser" };

function currentMonth(): string {
  return todayInTimeZone().slice(0, 7);
}

function monthHref(month: string): string {
  return `/dashboard?month=${month}`;
}

type SearchParams = { month?: string };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await auth();
  const householdId = session?.user?.householdId;

  if (!householdId) {
    redirect("/login");
  }

  const params = await searchParams;
  const month =
    params.month && isMonth(params.month) ? params.month : currentMonth();

  const [overview, outstanding, recent, transfers] = await Promise.all([
    getMonthOverview(householdId, month),
    getOutstandingCounts(householdId),
    getRecentActivity(householdId),
    listTransferPairs(householdId, month),
  ]);

  const monthLabel = formatMonthLabel(month);

  const needsAttention =
    outstanding.awaitingReviewCount > 0 || outstanding.uncategorisedCount > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-ink md:text-2xl">
            Dashboard
          </h1>
          <p className="text-sm text-ink-muted">{monthLabel}</p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/reports"
            className="text-xs font-medium text-ink-muted underline-offset-4 hover:text-ink hover:underline md:hidden"
          >
            Reports
          </Link>
          <MonthSelector month={month} getHref={monthHref} />
        </div>
      </div>

      <section
        aria-label={`${monthLabel} summary`}
        className="grid gap-3 sm:grid-cols-3"
      >
        <div className="rounded-lg border border-line bg-surface p-4">
          <p className="text-xs text-ink-muted">In</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
            {formatCents(overview.inCents)}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-4">
          <p className="text-xs text-ink-muted">Out</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-danger">
            {formatCents(overview.outCents)}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-4">
          <p className="text-xs text-ink-muted">Net</p>
          <p
            className={`mt-1 text-lg font-semibold tabular-nums ${
              overview.netCents < 0 ? "text-danger" : "text-ink"
            }`}
          >
            {formatCents(overview.netCents)}
          </p>
        </div>
      </section>

      {needsAttention ? (
        <section className="rounded-lg border border-line bg-surface p-4">
          <h2 className="text-sm font-medium text-ink">Needs attention</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {outstanding.awaitingReviewCount > 0 ? (
              <li>
                <Link
                  href="/import"
                  className="text-ink-muted underline-offset-4 hover:text-ink hover:underline"
                >
                  {outstanding.awaitingReviewCount} transaction
                  {outstanding.awaitingReviewCount === 1 ? "" : "s"} awaiting
                  review
                </Link>
              </li>
            ) : null}
            {outstanding.uncategorisedCount > 0 ? (
              <li>
                <Link
                  href={`/transactions?month=${month}`}
                  className="text-ink-muted underline-offset-4 hover:text-ink hover:underline"
                >
                  {outstanding.uncategorisedCount} transaction
                  {outstanding.uncategorisedCount === 1 ? "" : "s"} without a
                  category
                </Link>
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}

      <section className="rounded-lg border border-line bg-surface p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium text-ink">Recent activity</h2>
          <Link
            href={`/transactions?month=${month}`}
            className="text-xs text-ink-muted underline-offset-4 hover:text-ink hover:underline"
          >
            View all →
          </Link>
        </div>

        {recent.length === 0 ? (
          <p className="mt-2 text-sm text-ink-muted">
            Nothing yet. Add an account and import a statement to get going.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {recent.map((row) => (
              <li
                key={row.id}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm text-ink">
                    {row.description}
                    {row.status === "needs_review" ? (
                      <span className="ml-2 rounded-full border border-line px-2 py-0.5 text-[10px] uppercase tracking-wide text-ink-muted">
                        Needs review
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {formatDayLabel(row.occurredOn)} ·{" "}
                    {[row.categoryName, row.accountName].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <span
                  className={`whitespace-nowrap text-sm tabular-nums ${
                    row.amountCents < 0 ? "text-danger" : "text-ink"
                  }`}
                >
                  {formatCents(row.amountCents)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-line bg-surface p-4">
        <h2 className="text-sm font-medium text-ink">
          Transfers between accounts
        </h2>

        {transfers.length === 0 ? (
          <p className="mt-2 text-sm text-ink-muted">
            No transfers in {monthLabel}. Money moved between your own accounts
            is excluded from the In and Out totals above.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {transfers.map((pair) => (
              <li
                key={pair.groupId}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-sm text-ink">
                    {pair.fromAccountName}{" "}
                    <span aria-hidden="true" className="text-ink-muted">
                      →
                    </span>{" "}
                    {pair.toAccountName}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {formatDayLabel(pair.occurredOn)} · net $0.00
                  </p>
                </div>
                <span className="whitespace-nowrap text-sm tabular-nums text-ink">
                  {formatCents(pair.amountCents)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
