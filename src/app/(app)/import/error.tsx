"use client";

import { RouteError } from "@/components/ui/route-error";

export default function ImportError({ reset }: { reset: () => void }) {
  return <RouteError title="Could not load the import screen" reset={reset} />;
}
