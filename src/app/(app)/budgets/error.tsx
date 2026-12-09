"use client";

import { RouteError } from "@/components/ui/route-error";

export default function BudgetsError({ reset }: { reset: () => void }) {
  return <RouteError title="Could not load budgets" reset={reset} />;
}
