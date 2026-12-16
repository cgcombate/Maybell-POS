"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { cn } from "@/components/ui/cn";
import { createClient } from "@/lib/supabase/client";

type LiveStatus = "connecting" | "live" | "offline";

const STATUS_META: Record<LiveStatus, { label: string; dot: string; text: string }> = {
  connecting: {
    label: "Connecting",
    dot: "bg-amber-500",
    text: "text-slate-600",
  },
  live: {
    label: "Live",
    dot: "bg-emerald-600",
    text: "text-slate-700",
  },
  offline: {
    label: "Offline",
    dot: "bg-rose-600",
    text: "text-rose-700",
  },
};

const WATCHED_TABLES = ["sales", "branch_inventory", "stock_transfers"] as const;

export function DashboardLiveRefresh() {
  const router = useRouter();
  const [status, setStatus] = useState<LiveStatus>("connecting");

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        router.refresh();
      }, 500);
    };

    let channel = supabase.channel("dashboard-live-refresh");
    for (const table of WATCHED_TABLES) {
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        scheduleRefresh,
      );
    }

    channel.subscribe((state) => {
      if (cancelled) return;
      if (state === "SUBSCRIBED") {
        setStatus("live");
      } else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") {
        setStatus("offline");
      }
    });

    return () => {
      cancelled = true;
      if (refreshTimer) clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [router]);

  const meta = STATUS_META[status];

  return (
    <span
      role="status"
      aria-live="polite"
      data-live-status={status}
      className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium"
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
      <span className={meta.text}>{meta.label}</span>
    </span>
  );
}
