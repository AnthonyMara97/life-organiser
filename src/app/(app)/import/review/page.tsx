import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ReviewScreen } from "@/components/import/review-screen";
import { auth } from "@/lib/auth";
import { listAccounts } from "@/server/accounts";
import { listImportReview } from "@/server/import";

export const metadata: Metadata = { title: "Review import — Life Organiser" };

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ batch?: string }>;
}) {
  const session = await auth();
  const householdId = session?.user?.householdId;

  if (!householdId) {
    redirect("/login");
  }

  const { batch } = await searchParams;
  if (!batch) {
    redirect("/import");
  }

  const [rows, accounts] = await Promise.all([
    listImportReview(householdId, batch),
    listAccounts(householdId),
  ]);

  if (rows.length === 0) {
    redirect("/import");
  }

  const activeAccounts = accounts
    .filter((account) => !account.archived)
    .map((account) => ({ id: account.id, name: account.name }));

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-ink md:text-2xl">
          Review import
        </h1>
        <p className="text-sm text-ink-muted">
          {rows.length} transaction{rows.length === 1 ? "" : "s"} imported.
        </p>
      </div>

      <ReviewScreen batchId={batch} rows={rows} accounts={activeAccounts} />
    </div>
  );
}
