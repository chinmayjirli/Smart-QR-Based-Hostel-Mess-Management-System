export default function StudentMealsLoading() {
  return (
    <div className="min-h-screen bg-light-surface-subtle">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-4">
        <div className="h-24 animate-pulse rounded-lg border border-light-outline-variant bg-light-surface" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="h-64 animate-pulse rounded-lg border border-light-outline-variant bg-light-surface" />
          <div className="h-64 animate-pulse rounded-lg border border-light-outline-variant bg-light-surface" />
          <div className="h-64 animate-pulse rounded-lg border border-light-outline-variant bg-light-surface" />
        </div>
      </div>
    </div>
  );
}
