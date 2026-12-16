export default function ReportsLoading() {
  return (
    <div aria-busy="true" aria-label="Loading reports" className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="h-5 w-44 animate-pulse rounded bg-slate-200/80" />
        <div className="h-4 w-36 animate-pulse rounded bg-slate-200/80" />
      </div>

      <div className="space-y-2 rounded-md border border-slate-200 bg-white px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="h-8 w-48 animate-pulse rounded bg-slate-200/80" />
          <div className="h-8 w-36 animate-pulse rounded bg-slate-200/80" />
          <div className="h-8 w-36 animate-pulse rounded bg-slate-200/80" />
          <div className="h-7 w-24 animate-pulse rounded bg-slate-200/80" />
          <div className="ml-auto flex gap-2">
            <div className="h-7 w-24 animate-pulse rounded bg-slate-200/80" />
            <div className="h-7 w-24 animate-pulse rounded bg-slate-200/80" />
          </div>
        </div>
        <div className="flex items-center gap-2 border-t border-slate-200 pt-2">
          <div className="h-7 w-44 animate-pulse rounded bg-slate-200/80" />
          <div className="h-7 w-36 animate-pulse rounded bg-slate-200/80" />
          <div className="h-7 w-40 animate-pulse rounded bg-slate-200/80" />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="rounded-md border border-slate-200 bg-white p-3">
            <div className="h-3 w-24 animate-pulse rounded bg-slate-200/80" />
            <div className="mt-2 h-6 w-28 animate-pulse rounded bg-slate-200/80" />
          </div>
        ))}
      </div>

      <div className="rounded-md border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-3 py-2">
          <div className="h-4 w-36 animate-pulse rounded bg-slate-200/80" />
        </div>
        <div className="space-y-2 p-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="h-9 w-full animate-pulse rounded bg-slate-200/80" />
          ))}
        </div>
      </div>
    </div>
  );
}
