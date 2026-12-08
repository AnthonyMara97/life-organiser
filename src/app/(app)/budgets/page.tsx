import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { BudgetOverview } from "@/components/budgets/budget-overview";
import { MonthSelector } from "@/components/month-selector";
import { auth } from "@/lib/auth";
import { formatMonthLabel, isMonth, todayInTimeZone } from "@/lib/dates";
import { getBudgetOverview } from "@/server/budgets";

export const metadata: Metadata = { title: "Budgets — Life Organiser" };

function currentMonth(): string {
  return todayInTimeZone().slice(0, 7);
}

export default async function BudgetsPage({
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

  const overview = await getBudgetOverview(householdId, month);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-ink md:text-2xl">
            Budgets
          </h1>
          <p className="text-sm text-ink-muted">{formatMonthLabel(month)}</p>
        </div>
        <MonthSelector month={month} getHref={(m) => `/budgets?month=${m}`} />
      </div>

      <BudgetOverview month={month} overview={overview} />
    </div>
  );
}
