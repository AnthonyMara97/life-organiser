import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { MonthSelector } from "@/components/month-selector";
import {
  ComparisonChart,
  SpendByCategoryChart,
  TrendChart,
} from "@/components/reports/report-charts";
import { auth } from "@/lib/auth";
import { formatMonthLabel, isMonth, todayInTimeZone } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import {
  getMonthComparison,
  getSixMonthTrend,
  getSpendByCategory,
} from "@/server/reports";

export const metadata: Metadata = { title: "Reports — Life Organiser" };

function currentMonth(): string {
  return todayInTimeZone().slice(0, 7);
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const session = await auth();
  const householdId = session?.user?.householdId;

  if (!householdId) {
    redirect("/login");
  }

  const params = await searchParams;
  const month =
    params.month && isMonth(params.month) ? params.month : currentMonth();

  const [spend, trend, comparison] = await Promise.all([
    getSpendByCategory(householdId, month),
    getSixMonthTrend(householdId, month),
    getMonthComparison(householdId, month),
  ]);

  const monthLabel = formatMonthLabel(month);

  const hasTrend = trend.points.some(
    (point) => point.inCents !== 0 || point.outCents !== 0,
  );
  const hasComparison = comparison.rows.some(
    (row) => row.thisMonthCents !== 0 || row.lastMonthCents !== 0,
  );
  const comparisonRows = comparison.rows.slice(0, 8);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-ink md:text-2xl">
            Reports
          </h1>
          <p className="text-sm text-ink-muted">{monthLabel}</p>
        </div>
        <MonthSelector month={month} getHref={(m) => `/reports?month=${m}`} />
      </div>

      <section className="rounded-lg border border-line bg-surface p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium text-ink">Spend by category</h2>
          {spend.totalCents > 0 ? (
            <p className="text-xs text-ink-muted">
              Total{" "}
              <span className="tabular-nums">
                {formatCents(spend.totalCents)}
              </span>
            </p>
          ) : null}
        </div>

        {spend.rows.length === 0 ? (
          <p className="mt-2 text-sm text-ink-muted">
            No spending recorded in {monthLabel}. Add transactions or import a
            statement to see where the money went.
          </p>
        ) : (
          <>
            <SpendByCategoryChart rows={spend.rows} />
            <ol className="mt-3 divide-y divide-line">
              {spend.rows.map((row) => (
                <li
                  key={row.name}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <span className="text-ink">{row.name}</span>
                  <span className="whitespace-nowrap tabular-nums text-ink-muted">
                    {formatCents(row.spendCents)}
                    <span className="ml-2 inline-block w-10 text-right text-xs">
                      {row.percent}%
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      <section className="rounded-lg border border-line bg-surface p-4">
        <h2 className="text-sm font-medium text-ink">Six-month trend</h2>
        {hasTrend ? (
          <TrendChart points={trend.points} />
        ) : (
          <p className="mt-2 text-sm text-ink-muted">
            Nothing to trend yet. The last six months have no transactions.
          </p>
        )}
      </section>

      <section className="rounded-lg border border-line bg-surface p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium text-ink">
            This month vs last month
          </h2>
          <p className="text-xs text-ink-muted">
            Net {formatCents(comparison.thisNetCents)} vs{" "}
            {formatCents(comparison.lastNetCents)}
          </p>
        </div>

        {hasComparison ? (
          <>
            <ComparisonChart rows={comparisonRows} />
            {comparison.rows.length > comparisonRows.length ? (
              <p className="mt-2 text-xs text-ink-muted">
                Showing the top {comparisonRows.length} categories by this
                month&rsquo;s spend.
              </p>
            ) : null}
          </>
        ) : (
          <p className="mt-2 text-sm text-ink-muted">
            No spend in {monthLabel} or the month before.
          </p>
        )}
      </section>
    </div>
  );
}
