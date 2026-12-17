import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTimePHT } from "@/lib/datetime";
import { formatPeso } from "@/lib/format";
import {
  DASHBOARD_RANGE_LABELS,
  fetchDashboardData,
  isDashboardRange,
  type DashboardData,
} from "@/lib/queries/dashboard";
import { createClient } from "@/lib/supabase/server";
import type { PaymentMethod, SaleStatus } from "@/types/database";

import { DashboardToolbar } from "./dashboard-toolbar";
import { SalesTrendChart } from "./sales-trend-chart";

type DashboardSearchParams = Promise<{
  branch?: string;
  range?: string;
}>;

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  ewallet: "E-Wallet",
  other: "Other",
};

const SALE_STATUS_META: Record<
  SaleStatus,
  { label: string; variant: "success" | "warning" | "danger" }
> = {
  completed: { label: "Completed", variant: "success" },
  pending: { label: "Pending", variant: "warning" },
  voided: { label: "Voided", variant: "danger" },
};

function KpiCard({
  label,
  value,
  hint,
  valueClassName,
}: {
  label: string;
  value: string;
  hint?: string;
  valueClassName?: string;
}) {
  return (
    <Card className="p-3">
      <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
        {label}
      </p>
      <p
        className={cn(
          "mt-1 text-lg font-semibold leading-tight tabular-nums text-slate-900",
          valueClassName,
        )}
      >
        {value}
      </p>
      {hint ? (
        <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">{hint}</p>
      ) : null}
    </Card>
  );
}

type BreakdownRow = {
  key: string;
  label: string;
  sublabel?: string;
  total: number;
  count: number;
};

function BreakdownPanel({
  title,
  rows,
  emptyMessage,
}: {
  title: string;
  rows: BreakdownRow[];
  emptyMessage: string;
}) {
  const total = rows.reduce((sum, row) => sum + row.total, 0);

  return (
    <Card className="flex flex-col">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <span className="font-mono text-xs tabular-nums text-slate-500">
          {formatPeso(total)}
        </span>
      </CardHeader>
      <CardContent className="flex-1">
        {total === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">{emptyMessage}</p>
        ) : (
          <div className="space-y-3">
            {rows.map((row) => {
              const percentage = total > 0 ? (row.total / total) * 100 : 0;
              return (
                <div key={row.key} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-900">{row.label}</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatPeso(row.total)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-slate-100">
                      <div
                        className="h-full bg-blue-700"
                        style={{ width: `${Math.min(100, percentage)}%` }}
                      />
                    </div>
                    <span className="w-24 text-right font-mono text-[11px] tabular-nums text-slate-500">
                      {percentage.toFixed(1)}% · {row.count} tx
                    </span>
                  </div>
                  {row.sublabel ? (
                    <p className="font-mono text-[11px] text-slate-500">{row.sublabel}</p>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DashboardError({ message }: { message: string }) {
  return (
    <Card className="p-4">
      <p
        role="alert"
        className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
      >
        Could not load dashboard: {message}
      </p>
    </Card>
  );
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: DashboardSearchParams;
}) {
  const { branch: branchParam, range: rangeParam } = await searchParams;
  const range = isDashboardRange(rangeParam) ? rangeParam : "7d";
  const supabase = await createClient();

  let data: DashboardData;
  try {
    data = await fetchDashboardData(supabase, {
      branchId: branchParam ?? null,
      range,
    });
  } catch (error) {
    return (
      <DashboardError
        message={error instanceof Error ? error.message : String(error)}
      />
    );
  }

  const selectedBranch = data.selectedBranchId
    ? (data.branches.find((branch) => branch.id === data.selectedBranchId) ?? null)
    : null;
  const branchLabel = selectedBranch?.name ?? "All Branches";
  const rangeLabel = DASHBOARD_RANGE_LABELS[data.range.range];

  const branchRows: BreakdownRow[] = data.branchPerformance.map((branch) => ({
    key: branch.branchId,
    label: branch.branchName,
    sublabel: branch.branchCode,
    total: branch.revenue,
    count: branch.transactions,
  }));

  const paymentRows: BreakdownRow[] = data.paymentBreakdown.map((payment) => ({
    key: payment.method,
    label: PAYMENT_LABELS[payment.method],
    total: payment.total,
    count: payment.count,
  }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h2 className="text-base font-semibold text-slate-900">Dashboard</h2>
          <span className="text-xs text-slate-500">
            {branchLabel} · {rangeLabel}
          </span>
        </div>
        <span className="text-xs tabular-nums text-slate-500">
          {data.range.days[0]} → {data.range.days[data.range.days.length - 1]}
        </span>
      </div>

      <DashboardToolbar
        branches={data.branches}
        selectedBranchId={data.selectedBranchId}
        range={data.range.range}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="Net Revenue"
          value={formatPeso(data.kpis.netRevenue)}
          hint={`${data.kpis.completedTransactions} completed`}
        />
        <KpiCard
          label="Completed Transactions"
          value={data.kpis.completedTransactions.toLocaleString("en-US")}
          hint="Voided excluded"
        />
        <KpiCard
          label="Average Ticket"
          value={formatPeso(data.kpis.averageTicket)}
          hint="Per completed sale"
        />
        <KpiCard
          label="Voided Sales"
          value={data.kpis.voidedSales.toLocaleString("en-US")}
          hint="Not in revenue"
          valueClassName={data.kpis.voidedSales > 0 ? "text-rose-700" : undefined}
        />
        <KpiCard
          label="Low-Stock SKUs"
          value={data.kpis.lowStockSkus.toLocaleString("en-US")}
          hint="Qty <= min stock"
          valueClassName={data.kpis.lowStockSkus > 0 ? "text-amber-700" : undefined}
        />
        <KpiCard
          label="Open Transfers"
          value={data.kpis.openTransfers.toLocaleString("en-US")}
          hint="Pending + in transit"
        />
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Sales Trend</CardTitle>
            <span className="text-xs text-slate-500">
              Net revenue · {rangeLabel}
            </span>
          </CardHeader>
          <CardContent>
            <SalesTrendChart data={data.dailyTrend} />
          </CardContent>
        </Card>

        {selectedBranch ? (
          <BreakdownPanel
            title="Payment Methods"
            rows={paymentRows}
            emptyMessage="No completed sales in this range."
          />
        ) : (
          <BreakdownPanel
            title="Branch Revenue"
            rows={branchRows}
            emptyMessage="No completed sales in this range."
          />
        )}
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader>
            <div className="flex items-center gap-2">
              <CardTitle>Low-Stock Alerts</CardTitle>
              <Badge variant={data.lowStockAlerts.length > 0 ? "warning" : "neutral"}>
                {data.lowStockAlerts.length}
              </Badge>
            </div>
            <div className="flex items-center gap-1.5">
              <Link
                href="/inventory"
                className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900"
              >
                Inventory
                <ArrowRight className="h-3 w-3" />
              </Link>
              <Link
                href="/transfers"
                className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900"
              >
                Transfers
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </CardHeader>
          {data.lowStockAlerts.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-slate-500">
              No low-stock items for this selection.
            </p>
          ) : (
            <div className="max-h-80 overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Branch</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead className="text-right">Stock</TableHead>
                    <TableHead className="text-right">Min</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.lowStockAlerts.map((alert) => (
                    <TableRow key={`${alert.branchId}:${alert.productId}`}>
                      <TableCell className="whitespace-nowrap text-xs text-slate-700">
                        {alert.branchName}
                      </TableCell>
                      <TableCell className="text-xs font-medium text-slate-900">
                        {alert.name}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs text-slate-600">
                        {alert.sku}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs font-semibold tabular-nums text-slate-900">
                        {alert.quantity}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums text-slate-600">
                        {alert.minStock}
                      </TableCell>
                      <TableCell>
                        <Badge variant={alert.status === "Out" ? "danger" : "warning"}>
                          {alert.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader>
            <CardTitle>Top-Selling Products</CardTitle>
            <span className="text-xs text-slate-500">Top 10 · {rangeLabel}</span>
          </CardHeader>
          {data.topProducts.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-slate-500">
              No completed sales in this range.
            </p>
          ) : (
            <div className="max-h-80 overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Product</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead className="text-right">Units</TableHead>
                    <TableHead className="text-right">Revenue</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.topProducts.map((product) => (
                    <TableRow key={product.productId}>
                      <TableCell className="text-xs font-medium text-slate-900">
                        {product.name}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs text-slate-600">
                        {product.sku}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                        {product.unitsSold.toLocaleString("en-US")}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-mono text-xs tabular-nums text-slate-900">
                        {formatPeso(product.revenue)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Recent Transactions</CardTitle>
          <span className="text-xs tabular-nums text-slate-500">Latest 10</span>
        </CardHeader>
        {data.recentTransactions.length === 0 ? (
          <p className="px-3 py-8 text-center text-xs text-slate-500">
            No transactions in this range.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Ref #</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Branch</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.recentTransactions.map((sale) => {
                  const statusMeta = SALE_STATUS_META[sale.status];
                  return (
                    <TableRow key={sale.id}>
                      <TableCell className="whitespace-nowrap font-mono text-xs font-medium text-slate-900">
                        {sale.receiptNo}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-slate-600">
                        {formatDateTimePHT(sale.createdAt)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-slate-700">
                        {sale.branchName}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-slate-700">
                        {PAYMENT_LABELS[sale.paymentMethod]}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-mono text-xs font-medium tabular-nums text-slate-900">
                        {formatPeso(sale.total)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}
