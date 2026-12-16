export default function PosLoading() {
  return (
    <div aria-busy="true" aria-label="Loading POS register" className="flex min-h-screen flex-col bg-slate-100">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-3">
        <div className="h-4 w-56 animate-pulse rounded bg-slate-200/80" />
        <div className="flex items-center gap-2">
          <div className="h-7 w-28 animate-pulse rounded bg-slate-200/80" />
          <div className="h-7 w-20 animate-pulse rounded bg-slate-200/80" />
        </div>
      </header>

      <main className="flex-1 p-3">
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          {/* Cart skeleton */}
          <section className="rounded-md border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
              <div className="h-4 w-16 animate-pulse rounded bg-slate-200/80" />
              <div className="h-3 w-14 animate-pulse rounded bg-slate-200/80" />
            </div>
            <div className="space-y-3 p-3">
              <div className="h-36 w-full animate-pulse rounded bg-slate-200/80" />
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px]">
                <div className="h-28 animate-pulse rounded bg-slate-200/80" />
                <div className="h-28 animate-pulse rounded bg-slate-200/80" />
              </div>
            </div>
          </section>

          {/* Catalog skeleton */}
          <section className="rounded-md border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
              <div className="h-4 w-28 animate-pulse rounded bg-slate-200/80" />
              <div className="h-7 w-36 animate-pulse rounded bg-slate-200/80" />
            </div>
            <div className="space-y-2 p-3">
              <div className="flex items-center gap-2">
                <div className="h-8 flex-1 animate-pulse rounded bg-slate-200/80" />
                <div className="h-7 w-36 animate-pulse rounded bg-slate-200/80" />
              </div>
              <div className="space-y-2 pt-1">
                {Array.from({ length: 8 }).map((_, index) => (
                  <div key={index} className="h-10 w-full animate-pulse rounded bg-slate-200/80" />
                ))}
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
