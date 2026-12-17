export default function StudentQrLoading() {
  return (
    <div className="min-h-screen bg-light-surface-subtle">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-4">
        <div className="h-24 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="h-96 animate-pulse rounded-md border border-light-outline-variant bg-light-surface lg:col-span-7" />
          <div className="h-64 animate-pulse rounded-md border border-light-outline-variant bg-light-surface lg:col-span-5" />
        </div>
      </div>
    </div>
  );
}
