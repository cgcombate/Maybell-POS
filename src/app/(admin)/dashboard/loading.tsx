export default function DashboardLoading() {
  return (
    <div aria-busy="true" aria-label="Loading dashboard" className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="h-5 w-44 animate-pulse rounded bg-slate-200/80" />
        <div className="h-4 w-36 animate-pulse rounded bg-slate-200/80" />
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2">
        <div className="flex items-center gap-3">
          <div className="h-8 w-52 animate-pulse rounded bg-slate-200/80" />
          <div className="h-8 w-36 animate-pulse rounded bg-slate-200/80" />
        </div>
        <div className="h-7 w-24 animate-pulse rounded bg-slate-200/80" />
      </div>

      {/* KPI cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="rounded-md border border-slate-200 bg-white p-3">
            <div className="h-3 w-20 animate-pulse rounded bg-slate-200/80" />
            <div className="mt-2 h-6 w-24 animate-pulse rounded bg-slate-200/80" />
            <div className="mt-1.5 h-3 w-16 animate-pulse rounded bg-slate-200/80" />
          </div>
        ))}
      </div>

      {/* Chart + Breakdown */}
      <div className="grid gap-3 xl:grid-cols-3">
        <div className="rounded-md border border-slate-200 bg-white xl:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
            <div className="h-4 w-24 animate-pulse rounded bg-slate-200/80" />
            <div className="h-3 w-28 animate-pulse rounded bg-slate-200/80" />
          </div>
          <div className="p-3">
            <div className="h-60 w-full animate-pulse rounded bg-slate-200/80" />
          </div>
        </div>
        <div className="rounded-md border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
            <div className="h-4 w-28 animate-pulse rounded bg-slate-200/80" />
            <div className="h-3 w-16 animate-pulse rounded bg-slate-200/80" />
          </div>
          <div className="space-y-3 p-3">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="space-y-1.5">
                <div className="h-3 w-full animate-pulse rounded bg-slate-200/80" />
                <div className="h-2 w-3/4 animate-pulse rounded bg-slate-200/80" />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Tables */}
      <div className="rounded-md border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-3 py-2">
          <div className="h-4 w-36 animate-pulse rounded bg-slate-200/80" />
        </div>
        <div className="space-y-2 p-3">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="h-8 w-full animate-pulse rounded bg-slate-200/80" />
          ))}
        </div>
      </div>
    </div>
  );
}
