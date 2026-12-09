"use client";

import { RouteError } from "@/components/ui/route-error";

export default function AccountsError({ reset }: { reset: () => void }) {
  return <RouteError title="Could not load accounts" reset={reset} />;
}
