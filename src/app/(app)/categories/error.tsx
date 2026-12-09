"use client";

import { RouteError } from "@/components/ui/route-error";

export default function CategoriesError({ reset }: { reset: () => void }) {
  return <RouteError title="Could not load categories" reset={reset} />;
}
