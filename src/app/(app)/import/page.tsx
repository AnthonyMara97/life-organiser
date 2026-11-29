import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ImportForm } from "@/components/import/import-form";
import { auth } from "@/lib/auth";
import { listAccounts } from "@/server/accounts";

export const metadata: Metadata = { title: "Import — Life Organiser" };

export default async function ImportPage() {
  const session = await auth();
  const householdId = session?.user?.householdId;

  if (!householdId) {
    redirect("/login");
  }

  const accounts = await listAccounts(householdId);
  const active = accounts
    .filter((account) => !account.archived)
    .map((account) => ({ id: account.id, name: account.name }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-ink md:text-2xl">Import</h1>
          <p className="text-sm text-ink-muted">
            Bring in a bank CSV, one file per account.
          </p>
        </div>
        <Link
          href="/accounts"
          className="text-xs text-ink-muted underline-offset-4 hover:text-ink hover:underline"
        >
          ← Accounts
        </Link>
      </div>

      {active.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line bg-surface px-4 py-3 text-sm text-ink-muted">
          Create your accounts first, then come back to import.
        </p>
      ) : (
        <ImportForm accounts={active} />
      )}
    </div>
  );
}
