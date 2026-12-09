"use client";

import { RouteError } from "@/components/ui/route-error";

export default function ReviewError({ reset }: { reset: () => void }) {
  return <RouteError title="Could not load the import review" reset={reset} />;
}
