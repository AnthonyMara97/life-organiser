import Link from "next/link";

import {
  addMonthsClamped,
  formatMonthLabel,
  todayInTimeZone,
} from "@/lib/dates";

/**
 * The "← November 2026 →" control, shared by every month-scoped screen.
 *
 * Each page decides what a month link points at — the transactions screen has
 * to carry its filters along, the dashboard does not — so the component takes a
 * `getHref` callback rather than building URLs itself. The previous/next
 * arithmetic and the "This month" shortcut are identical everywhere, so they
 * live here once instead of being copied onto each page.
 */
type MonthSelectorProps = {
  month: string;
  /** Builds the link for a given "YYYY-MM" month, with the page's own params. */
  getHref: (month: string) => string;
};

const navLink =
  "rounded-md border border-line px-3 py-1.5 text-xs font-medium text-ink-muted hover:bg-accent-soft hover:text-ink";

export function MonthSelector({ month, getHref }: MonthSelectorProps) {
  const monthLabel = formatMonthLabel(month);
  const thisMonth = todayInTimeZone().slice(0, 7);
  const previousMonth = addMonthsClamped(`${month}-01`, -1).slice(0, 7);
  const nextMonth = addMonthsClamped(`${month}-01`, 1).slice(0, 7);

  return (
    <div className="flex items-center gap-1 text-sm">
      <Link
        href={getHref(previousMonth)}
        aria-label="Previous month"
        className={navLink}
      >
        ←
      </Link>
      <span className="min-w-36 text-center text-sm font-medium text-ink">
        {monthLabel}
      </span>
      <Link
        href={getHref(nextMonth)}
        aria-label="Next month"
        className={navLink}
      >
        →
      </Link>
      {month !== thisMonth ? (
        <Link
          href={getHref(thisMonth)}
          className="ml-2 text-xs text-ink-muted underline-offset-4 hover:text-ink hover:underline"
        >
          This month
        </Link>
      ) : null}
    </div>
  );
}
