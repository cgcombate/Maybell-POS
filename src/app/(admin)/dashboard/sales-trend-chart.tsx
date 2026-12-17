"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";

import { formatDatePHT } from "@/lib/datetime";
import { formatPeso } from "@/lib/format";
import type { DailySalesPoint } from "@/lib/queries/dashboard";

function formatAxisPeso(value: number): string {
  if (Math.abs(value) >= 1000) {
    const thousands = value / 1000;
    return `₱${thousands.toFixed(Number.isInteger(thousands) ? 0 : 1)}k`;
  }
  return `₱${Math.round(value)}`;
}

function formatDateKeyLabel(value: string, short = false): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const formatted = formatDatePHT(`${value}T00:00:00+08:00`);
  return short ? (formatted.split(",")[0] ?? value) : formatted;
}

function TrendTooltip({
  active,
  payload,
  label,
}: Partial<TooltipContentProps<number, string>>) {
  if (!active || !payload || payload.length === 0) return null;

  const point = payload[0]?.payload as DailySalesPoint | undefined;
  const transactions = point?.transactions ?? 0;

  return (
    <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-sm">
      <p className="font-mono text-[11px] text-slate-500">
        {formatDateKeyLabel(String(label ?? ""))}
      </p>
      <p className="mt-0.5 font-semibold tabular-nums text-slate-900">
        {formatPeso(point?.revenue ?? 0)}
      </p>
      <p className="tabular-nums text-slate-600">
        {transactions} transaction{transactions === 1 ? "" : "s"}
      </p>
    </div>
  );
}

export function SalesTrendChart({ data }: { data: DailySalesPoint[] }) {
  const tickInterval = data.length > 14 ? 2 : 0;

  return (
    <div className="h-60 w-full" style={{ fontVariantNumeric: "tabular-nums" }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="#e2e8f0" />
          <XAxis
            dataKey="date"
            interval={tickInterval}
            tickLine={false}
            axisLine={{ stroke: "#cbd5e1" }}
            tick={{ fontSize: 11, fill: "#64748b" }}
            tickFormatter={(value: string) => formatDateKeyLabel(value, true)}
          />
          <YAxis
            width={60}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "#64748b" }}
            tickFormatter={(value: number) => formatAxisPeso(value)}
          />
          <Tooltip
            content={<TrendTooltip />}
            cursor={{ fill: "#f1f5f9" }}
            isAnimationActive={false}
          />
          <Bar
            dataKey="revenue"
            name="Net Revenue"
            fill="#1d4ed8"
            activeBar={{ fill: "#1e40af" }}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
