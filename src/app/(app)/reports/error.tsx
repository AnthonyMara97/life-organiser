"use client";

import { RouteError } from "@/components/ui/route-error";

export default function ReportsError({ reset }: { reset: () => void }) {
  return <RouteError title="Could not load the reports" reset={reset} />;
}
