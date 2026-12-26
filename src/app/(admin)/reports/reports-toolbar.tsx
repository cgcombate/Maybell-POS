"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Download, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Input } from "@/components/ui/input";
import { startNavigationProgress } from "@/components/ui/navigation-progress";
import { Select } from "@/components/ui/select";
import { downloadCsv } from "@/lib/csv";
import {
  LEDGER_REASON_FILTERS,
  LEDGER_REASON_LABELS,
  REPORT_PRESET_LABELS,
  REPORT_PRESETS,
  REPORT_VIEWS,
  REPORT_VIEW_LABELS,
  type LedgerReasonFilter,
  type ReportBranch,
  type ReportPreset,
  type ReportRange,
  type ReportView,
} from "@/lib/queries/reports";

type CsvRow = Array<string | number | null | undefined>;

type NavState = {
  branchId: string | null;
  view: ReportView;
  reason: LedgerReasonFilter;
  preset: ReportPreset | null;
  from: string;
  to: string;
};

type ReportsToolbarProps = {
  branches: ReportBranch[];
  selectedBranchId: string | null;
  view: ReportView;
  range: ReportRange;
  reason: LedgerReasonFilter;
  exportRows: CsvRow[];
  exportFilename: string;
};

export function ReportsToolbar(props: ReportsToolbarProps) {
  // Remount the toolbar when the server-selected range changes so the date
  // inputs re-initialize from the new range without a state-sync effect.
  return (
    <ReportsToolbarContent
      key={`${props.range.from}|${props.range.to}`}
      {...props}
    />
  );
}

function ReportsToolbarContent({
  branches,
  selectedBranchId,
  view,
  range,
  reason,
  exportRows,
  exportFilename,
}: ReportsToolbarProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);

  function navigate(next: NavState) {
    const params = new URLSearchParams();
    if (next.branchId) params.set("branch", next.branchId);
    params.set("view", next.view);
    if (next.preset) {
      params.set("preset", next.preset);
    } else {
      params.set("from", next.from);
      params.set("to", next.to);
    }
    if (next.reason !== "all") params.set("reason", next.reason);
    startNavigationProgress();
    startTransition(() => {
      router.push(`/reports?${params.toString()}`, { scroll: false });
    });
  }

  function currentState(): NavState {
    return {
      branchId: selectedBranchId,
      view,
      reason,
      preset: range.preset,
      from: range.from,
      to: range.to,
    };
  }

  function handleBranchChange(value: string) {
    navigate({
      ...currentState(),
      branchId: value === "all" ? null : value,
    });
  }

  function handlePreset(preset: ReportPreset) {
    navigate({
      ...currentState(),
      preset,
      from: range.from,
      to: range.to,
    });
  }

  function handleApplyDates() {
    if (!from || !to) return;
    let nextFrom = from;
    let nextTo = to;
    if (nextFrom > nextTo) {
      [nextFrom, nextTo] = [nextTo, nextFrom];
      setFrom(nextFrom);
      setTo(nextTo);
    }
    navigate({
      ...currentState(),
      preset: null,
      from: nextFrom,
      to: nextTo,
    });
  }

  return (
    <div className="space-y-2 rounded-md border border-slate-200 bg-white px-3 py-2 print:hidden">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
          Branch
          <Select
            name="branch"
            aria-label="Branch filter"
            value={selectedBranchId ?? "all"}
            disabled={isPending}
            onChange={(event) => handleBranchChange(event.target.value)}
            className="w-48"
          >
            <option value="all">All Branches</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name} ({branch.code})
              </option>
            ))}
          </Select>
        </label>

        <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
          From
          <Input
            name="from"
            type="date"
            aria-label="Date from"
            value={from}
            disabled={isPending}
            onChange={(event) => setFrom(event.target.value)}
            className="w-36 font-mono text-xs tabular-nums"
          />
        </label>
        <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
          To
          <Input
            name="to"
            type="date"
            aria-label="Date to"
            value={to}
            disabled={isPending}
            onChange={(event) => setTo(event.target.value)}
            className="w-36 font-mono text-xs tabular-nums"
          />
        </label>
        <Button
          size="sm"
          variant="secondary"
          loading={isPending}
          loadingText="Applying…"
          onClick={handleApplyDates}
        >
          Apply Dates
        </Button>

        <div className="flex flex-wrap items-center gap-1">
          {REPORT_PRESETS.map((preset) => {
            const active = range.preset === preset;
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={active}
                disabled={isPending}
                onClick={() => handlePreset(preset)}
                className={cn(
                  "inline-flex h-7 items-center rounded border px-2 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
                  active
                    ? "border-blue-700 bg-blue-700 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
                )}
              >
                {REPORT_PRESET_LABELS[preset]}
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => downloadCsv(exportFilename, exportRows)}
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
          <Button size="sm" variant="secondary" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" />
            Print Report
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2">
        <div
          role="tablist"
          aria-label="Report views"
          className="flex flex-wrap items-center gap-1.5"
        >
          {REPORT_VIEWS.map((tab) => {
            const active = view === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={isPending}
                onClick={() =>
                  navigate({ ...currentState(), view: tab, preset: range.preset })
                }
                className={cn(
                  "inline-flex h-7 items-center rounded border px-2.5 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
                  active
                    ? "border-blue-700 bg-blue-700 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
                )}
              >
                {REPORT_VIEW_LABELS[tab]}
              </button>
            );
          })}
        </div>

        {view === "ledger" ? (
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            Movement
            <Select
              name="reason"
              aria-label="Ledger reason filter"
              value={reason}
              disabled={isPending}
              onChange={(event) =>
                navigate({
                  ...currentState(),
                  reason: event.target.value as LedgerReasonFilter,
                })
              }
              className="w-48"
            >
              {LEDGER_REASON_FILTERS.map((value) => (
                <option key={value} value={value}>
                  {LEDGER_REASON_LABELS[value]}
                </option>
              ))}
            </Select>
          </label>
        ) : (
          <span className="inline-grid justify-items-end font-mono text-[11px] tabular-nums text-slate-500">
            <span
              className={cn("col-start-1 row-start-1", isPending && "invisible")}
              aria-hidden={isPending || undefined}
            >
              {range.from} → {range.to}
            </span>
            <span
              className={cn(
                "col-start-1 row-start-1",
                !isPending && "invisible",
              )}
              aria-hidden={!isPending || undefined}
            >
              Updating…
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
