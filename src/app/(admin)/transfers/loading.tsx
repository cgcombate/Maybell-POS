export default function TransfersLoading() {
  return (
    <div aria-busy="true" aria-label="Loading stock transfers" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="h-5 w-44 animate-pulse rounded bg-slate-200/80" />
        <div className="h-7 w-28 animate-pulse rounded bg-slate-200/80" />
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2">
        <div className="h-8 w-48 animate-pulse rounded bg-slate-200/80" />
        <div className="h-8 min-w-48 flex-1 animate-pulse rounded bg-slate-200/80" />
        <div className="h-7 w-16 animate-pulse rounded bg-slate-200/80" />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="h-7 w-24 animate-pulse rounded bg-slate-200/80" />
        ))}
      </div>

      <div className="rounded-md border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
          <div className="h-4 w-24 animate-pulse rounded bg-slate-200/80" />
          <div className="h-3 w-20 animate-pulse rounded bg-slate-200/80" />
        </div>
        <div className="space-y-2 p-3">
          {Array.from({ length: 7 }).map((_, index) => (
            <div key={index} className="h-10 w-full animate-pulse rounded bg-slate-200/80" />
          ))}
        </div>
      </div>
    </div>
  );
}
