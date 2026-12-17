export default function SettingsLoading() {
  return (
    <div aria-busy="true" aria-label="Loading settings" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="h-5 w-32 animate-pulse rounded bg-slate-200/80" />
        <div className="h-7 w-28 animate-pulse rounded bg-slate-200/80" />
      </div>

      <div className="rounded-md border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
          <div className="h-4 w-28 animate-pulse rounded bg-slate-200/80" />
          <div className="h-3 w-20 animate-pulse rounded bg-slate-200/80" />
        </div>
        <div className="space-y-2 p-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-9 w-full animate-pulse rounded bg-slate-200/80" />
          ))}
        </div>
      </div>

      <div className="rounded-md border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
          <div className="h-4 w-36 animate-pulse rounded bg-slate-200/80" />
          <div className="h-3 w-20 animate-pulse rounded bg-slate-200/80" />
        </div>
        <div className="grid grid-cols-2 gap-px bg-slate-200 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="space-y-2 bg-white p-3">
              <div className="h-3 w-20 animate-pulse rounded bg-slate-200/80" />
              <div className="h-6 w-14 animate-pulse rounded bg-slate-200/80" />
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-md border border-red-200 bg-red-50/40 p-3">
        <div className="h-4 w-28 animate-pulse rounded bg-red-200/70" />
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {Array.from({ length: 2 }).map((_, index) => (
            <div key={index} className="space-y-2 rounded-md border border-red-200 bg-white p-3">
              <div className="h-4 w-44 animate-pulse rounded bg-slate-200/80" />
              <div className="h-3 w-full animate-pulse rounded bg-slate-200/80" />
              <div className="h-7 w-40 animate-pulse rounded bg-slate-200/80" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
