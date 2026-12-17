export default function StudentDashboardLoading() {
  return (
    <div className="min-h-screen bg-light-surface-subtle">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        <div className="h-14 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="h-56 animate-pulse rounded-md border border-light-outline-variant bg-light-surface lg:col-span-8" />
          <div className="h-56 animate-pulse rounded-md border border-light-outline-variant bg-light-surface lg:col-span-4" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="h-32 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
          <div className="h-32 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
          <div className="h-32 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
        </div>
      </div>
    </div>
  );
}
