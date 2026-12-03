import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AccountForm } from "@/components/accounts/account-form";
import { auth } from "@/lib/auth";
import { formatCents } from "@/lib/money";
import { listAccountsWithBalances } from "@/server/accounts";

export const metadata: Metadata = { title: "Accounts — Life Organiser" };

const typeLabel: Record<string, string> = {
  transaction: "Transaction",
  savings: "Savings",
  cash: "Cash",
  credit: "Credit card",
};

export default async function AccountsPage() {
  const session = await auth();
  const householdId = session?.user?.householdId;

  if (!householdId) {
    redirect("/login");
  }

  const accounts = await listAccountsWithBalances(householdId);
  const active = accounts.filter((account) => !account.archived);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-ink md:text-2xl">Accounts</h1>
          <p className="text-sm text-ink-muted">
            {active.length} account{active.length === 1 ? "" : "s"}
          </p>
        </div>
        <Link
          href="/import"
          className="text-xs text-ink-muted underline-offset-4 hover:text-ink hover:underline"
        >
          Import statements →
        </Link>
      </div>

      <p className="rounded-lg border border-dashed border-line bg-surface px-4 py-3 text-xs leading-relaxed text-ink-muted">
        Each account records a bank reference as a one-way hash, used only to
        match transfers between accounts on import — the number itself is never
        stored or shown (D34).
      </p>

      <AccountForm />

      <section className="rounded-lg border border-line bg-surface p-4">
        <h2 className="text-sm font-medium text-ink">Your accounts</h2>
        {accounts.length === 0 ? (
          <p className="mt-2 text-xs text-ink-muted">
            No accounts yet. Add the first one above.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {accounts.map((account) => (
              <li
                key={account.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-baseline gap-2 text-sm text-ink">
                    <span className="font-medium">{account.name}</span>
                    {account.archived ? (
                      <span className="rounded-full border border-line px-2 py-0.5 text-[10px] uppercase tracking-wide text-ink-muted">
                        Archived
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {typeLabel[account.type]}
                    {account.bankRef ? " · account number set" : " · no account number"}
                  </p>
                </div>
                <span
                  className={`whitespace-nowrap text-sm tabular-nums ${
                    account.balanceCents < 0 ? "text-danger" : "text-ink"
                  }`}
                >
                  {formatCents(account.balanceCents)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
