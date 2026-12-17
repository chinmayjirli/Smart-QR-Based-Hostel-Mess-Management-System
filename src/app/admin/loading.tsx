export default function AdminRouteLoading() {
  return (
    <div className="min-h-screen bg-light-surface-subtle p-4 sm:p-6 lg:pl-72">
      <div className="mx-auto max-w-7xl space-y-4">
        <div className="h-14 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="h-24 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
          <div className="h-24 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
          <div className="h-24 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
          <div className="h-24 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
        </div>
        <div className="h-72 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
      </div>
    </div>
  );
}
