"use client";

import { RouteError } from "@/components/ui/route-error";

export default function TransactionsError({ reset }: { reset: () => void }) {
  return <RouteError title="Could not load transactions" reset={reset} />;
}
