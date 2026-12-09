"use client";

import { RouteError } from "@/components/ui/route-error";

export default function DashboardError({ reset }: { reset: () => void }) {
  return <RouteError title="Could not load the dashboard" reset={reset} />;
}
