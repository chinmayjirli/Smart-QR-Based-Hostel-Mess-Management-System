export default function RootLoading() {
  return (
    <div className="min-h-screen bg-light-surface-subtle p-4 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="h-14 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
        <div className="h-48 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
      </div>
    </div>
  );
}
