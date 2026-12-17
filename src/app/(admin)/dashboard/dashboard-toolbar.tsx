"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { startNavigationProgress } from "@/components/ui/navigation-progress";
import { Select } from "@/components/ui/select";
import {
  DASHBOARD_RANGES,
  DASHBOARD_RANGE_LABELS,
  type DashboardBranch,
  type DashboardRange,
} from "@/lib/queries/dashboard";

import { DashboardLiveRefresh } from "./dashboard-live-refresh";

export function DashboardToolbar({
  branches,
  selectedBranchId,
  range,
}: {
  branches: DashboardBranch[];
  selectedBranchId: string | null;
  range: DashboardRange;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const navigate = (nextBranchId: string, nextRange: DashboardRange) => {
    const params = new URLSearchParams();
    if (nextBranchId !== "all") params.set("branch", nextBranchId);
    if (nextRange !== "7d") params.set("range", nextRange);
    const query = params.toString();
    startNavigationProgress();
    startTransition(() => {
      router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
          Branch
          <Select
            name="branch"
            aria-label="Branch filter"
            value={selectedBranchId ?? "all"}
            disabled={isPending}
            onChange={(event) => navigate(event.target.value, range)}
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
          Range
          <Select
            name="range"
            aria-label="Date range filter"
            value={range}
            disabled={isPending}
            onChange={(event) =>
              navigate(selectedBranchId ?? "all", event.target.value as DashboardRange)
            }
            className="w-32"
          >
            {DASHBOARD_RANGES.map((value) => (
              <option key={value} value={value}>
                {DASHBOARD_RANGE_LABELS[value]}
              </option>
            ))}
          </Select>
        </label>
      </div>

      <div className="flex items-center gap-2">
        <span
          className={cn(
            "text-[11px] font-medium text-slate-500",
            !isPending && "invisible",
          )}
          aria-hidden={!isPending || undefined}
        >
          Updating…
        </span>
        <DashboardLiveRefresh />
        <Button
          size="sm"
          variant="secondary"
          loading={isPending}
          loadingText="Refreshing…"
          onClick={() => {
            startNavigationProgress();
            startTransition(() => router.refresh());
          }}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>
    </div>
  );
}
