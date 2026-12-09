// The shared skeleton for every data screen's loading state. A server
// component: it is only inert placeholder boxes, so there is nothing to
// hydrate. Each route's `loading.tsx` renders this with no further work.
export function PageSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="h-7 w-40 animate-pulse rounded bg-accent-soft" />
        <div className="h-4 w-64 animate-pulse rounded bg-accent-soft" />
      </div>
      <div className="h-40 animate-pulse rounded-lg border border-line bg-surface" />
      <div className="h-72 animate-pulse rounded-lg border border-line bg-surface" />
    </div>
  );
}
