import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ModelForm } from "@/components/settings/model-form";
import { auth } from "@/lib/auth";
import { listDecisionModels } from "@/server/decision-models";
import { getHouseholdModel } from "@/server/household-model";

export const metadata: Metadata = { title: "Settings — Life Organiser" };
// The catalogue is live provider data: every load asks again.
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await auth();
  const householdId = session?.user?.householdId;

  if (!householdId) {
    redirect("/login");
  }

  const [current, catalog] = await Promise.all([
    getHouseholdModel(householdId),
    listDecisionModels(),
  ]);
  const listed = catalog.ok && catalog.models.some((model) => model.id === current);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-ink md:text-2xl">Settings</h1>
        <p className="text-sm text-ink-muted">Shared by everyone in your household.</p>
      </div>

      <section className="rounded-lg border border-line bg-surface p-4">
        <h2 className="text-sm font-medium text-ink">AI review model</h2>
        <p className="mt-1 text-xs leading-relaxed text-ink-muted">
          The OpenCode Go decision model that suggests answers while you review
          an import. A change applies to requests made from now on. Drafts that
          already exist keep the suggestion they were made with.
        </p>

        <p className="mt-3 text-sm text-ink">
          Current model:{" "}
          <code className="break-all rounded bg-canvas px-1.5 py-0.5 text-xs">{current}</code>
        </p>

        {!catalog.ok ? (
          <p role="status" className="mt-3 rounded-md border border-dashed border-line px-3 py-2 text-xs leading-relaxed text-ink-muted">
            {catalog.message} Your current model is unchanged and still used;
            reload the page to try again.
          </p>
        ) : (
          <>
            {!listed ? (
              <p role="status" className="mt-3 rounded-md border border-dashed border-line px-3 py-2 text-xs leading-relaxed text-ink-muted">
                <code className="break-all">{current}</code> is not in the
                current catalogue of compatible models. It stays saved until
                you choose another, but AI review requests may fail with it.
              </p>
            ) : null}
            {catalog.models.length === 0 ? (
              <p className="mt-3 text-xs text-ink-muted">
                The catalogue lists no compatible decision models right now.
              </p>
            ) : (
              <ModelForm current={current} models={catalog.models} />
            )}
          </>
        )}
      </section>
    </div>
  );
}
