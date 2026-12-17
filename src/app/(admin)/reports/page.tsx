import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatCsvDateTimePHT,
  formatDateTimePHT,
  getManilaDateKey,
} from "@/lib/datetime";
import { formatPeso } from "@/lib/format";
import {
  fetchReportsData,
  isLedgerReasonFilter,
  isReportPreset,
  isReportView,
  LEDGER_REASON_LABELS,
  REPORT_VIEW_LABELS,
  type LedgerReasonFilter,
  type ReportsData,
} from "@/lib/queries/reports";
import { createClient } from "@/lib/supabase/server";
import type { LedgerReason, PaymentMethod } from "@/types/database";

import { ReportsToolbar } from "./reports-toolbar";

type ReportsSearchParams = Promise<{
  branch?: string;
  view?: string;
  preset?: string;
  from?: string;
  to?: string;
  reason?: string;
}>;

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  ewallet: "E-Wallet",
  other: "Other",
};

const LEDGER_REASON_META: Record<
  LedgerReason,
  { label: string; variant: "neutral" | "info" | "success" | "warning" | "danger" }
> = {
  sale: { label: "Sale", variant: "info" },
  void: { label: "Void", variant: "danger" },
  transfer_out: { label: "Transfer Out", variant: "warning" },
  transfer_in: { label: "Transfer In", variant: "success" },
  adjustment: { label: "Adjustment", variant: "neutral" },
  initial: { label: "Initial", variant: "neutral" },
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
          "mt-1 font-mono text-lg font-semibold leading-tight tabular-nums text-slate-900",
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

function buildExportRows(data: ReportsData, branchLabel: string): Array<Array<string | number>> {
  const dateRange = `${data.range.from} to ${data.range.to}`;

  if (data.view === "sales") {
    return [
      ["Maybell POS - Sales & Shift Cash Reconciliation"],
      ["Branch", branchLabel],
      ["Date Range", dateRange],
      [],
      ["Metric", "Value"],
      ["Net Revenue", data.sales.netRevenue.toFixed(2)],
      ["Completed Sales", data.sales.completedCount],
      ["Voided Sales Total", data.sales.voidedTotal.toFixed(2)],
      ["Voided Sales Count", data.sales.voidedCount],
      [],
      ["Payment Method", "Total", "Count"],
      ...data.sales.paymentBreakdown.map((row) => [
        PAYMENT_LABELS[row.method],
        row.total.toFixed(2),
        row.count,
      ]),
      [],
      [
        "Shift ID",
        "Branch",
        "Cashier",
        "Opened",
        "Closed",
        "Starting Float",
        "Expected Cash",
        "Counted Cash",
        "Variance",
        "Status",
      ],
      ...data.sales.shifts.map((row) => [
        row.id.slice(0, 8).toUpperCase(),
        row.branchName,
        row.cashierName,
        formatCsvDateTimePHT(row.openedAt),
        row.closedAt ? formatCsvDateTimePHT(row.closedAt) : "",
        row.startingFloat.toFixed(2),
        row.expectedCash.toFixed(2),
        row.countedCash === null ? "" : row.countedCash.toFixed(2),
        row.variance === null ? "" : row.variance.toFixed(2),
        row.status,
      ]),
    ];
  }

  if (data.view === "valuation") {
    return [
      ["Maybell POS - Inventory Valuation"],
      ["Branch", branchLabel],
      ["As of", data.range.to],
      [],
      [
        "Branch",
        "Code",
        "SKU Count",
        "Total Units",
        "Total Cost Value",
        "Total Retail Value",
        "Potential Margin",
      ],
      ...data.valuation.rows.map((row) => [
        row.branchName,
        row.branchCode,
        row.skuCount,
        row.totalUnits,
        row.costValue.toFixed(2),
        row.retailValue.toFixed(2),
        row.margin.toFixed(2),
      ]),
      [
        "TOTAL",
        "",
        data.valuation.totals.skuCount,
        data.valuation.totals.totalUnits,
        data.valuation.totals.costValue.toFixed(2),
        data.valuation.totals.retailValue.toFixed(2),
        data.valuation.totals.margin.toFixed(2),
      ],
    ];
  }

  return [
    ["Maybell POS - Inventory Ledger Audit"],
    ["Branch", branchLabel],
    ["Date Range", dateRange],
    ["Movement Filter", LEDGER_REASON_LABELS[data.reason]],
    [],
    [
      "Timestamp",
      "Branch",
      "SKU",
      "Product",
      "Reason",
      "Delta",
      "Balance After",
      "Recorded By",
      "Notes",
      "Reference ID",
    ],
    ...data.ledger.map((row) => [
      formatCsvDateTimePHT(row.createdAt),
      row.branchName,
      row.sku,
      row.productName,
      LEDGER_REASON_META[row.reason].label,
      row.delta,
      row.balanceAfter,
      row.createdByName,
      row.notes ?? "",
      row.referenceId ?? "",
    ]),
  ];
}

function SalesReportView({ data }: { data: ReportsData }) {
  const paymentTotal = data.sales.paymentBreakdown.reduce(
    (sum, row) => sum + row.total,
    0,
  );

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Net Revenue"
          value={formatPeso(data.sales.netRevenue)}
          hint={`${data.sales.completedCount} completed sales`}
        />
        <KpiCard
          label="Completed Sales"
          value={data.sales.completedCount.toLocaleString("en-US")}
          hint="Voided excluded"
        />
        <KpiCard
          label="Voided Sales Total"
          value={formatPeso(data.sales.voidedTotal)}
          hint={`${data.sales.voidedCount} voided`}
          valueClassName={data.sales.voidedTotal > 0 ? "text-rose-700" : undefined}
        />
        <KpiCard
          label="Voided Count"
          value={data.sales.voidedCount.toLocaleString("en-US")}
          hint="Excluded from net revenue"
          valueClassName={data.sales.voidedCount > 0 ? "text-rose-700" : undefined}
        />
      </div>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Payment Method Breakdown</CardTitle>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatPeso(paymentTotal)}
          </span>
        </CardHeader>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Payment Method</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Transactions</TableHead>
                <TableHead className="text-right">Share</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.sales.paymentBreakdown.map((row) => {
                const share = paymentTotal > 0 ? (row.total / paymentTotal) * 100 : 0;
                return (
                  <TableRow key={row.method}>
                    <TableCell className="font-medium text-slate-900">
                      {PAYMENT_LABELS[row.method]}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                      {formatPeso(row.total)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs tabular-nums text-slate-700">
                      {row.count.toLocaleString("en-US")}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs tabular-nums text-slate-600">
                      {share.toFixed(1)}%
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Cash Shifts Audit</CardTitle>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {data.sales.shifts.length} shift{data.sales.shifts.length === 1 ? "" : "s"}
          </span>
        </CardHeader>
        <div className="report-scroll max-h-[60vh] overflow-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Shift ID</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Cashier</TableHead>
                <TableHead>Opened / Closed</TableHead>
                <TableHead className="text-right">Starting Float</TableHead>
                <TableHead className="text-right">Expected Cash</TableHead>
                <TableHead className="text-right">Counted Cash</TableHead>
                <TableHead className="text-right">Over / Short Variance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.sales.shifts.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell
                    colSpan={8}
                    className="py-6 text-center text-xs text-slate-500"
                  >
                    No cash shifts in this date range.
                  </TableCell>
                </TableRow>
              ) : (
                data.sales.shifts.map((row) => {
                  const varianceClass =
                    row.variance === null
                      ? "text-slate-400"
                      : row.variance > 0
                        ? "text-emerald-700"
                        : row.variance < 0
                          ? "text-rose-700"
                          : "text-slate-600";
                  const varianceLabel =
                    row.variance === null
                      ? "—"
                      : row.variance > 0
                        ? "Over"
                        : row.variance < 0
                          ? "Short"
                          : "Balanced";

                  return (
                    <TableRow key={row.id}>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <span
                            className="font-mono text-xs font-medium text-slate-900"
                            title={row.id}
                          >
                            {row.id.slice(0, 8).toUpperCase()}
                          </span>
                          <Badge variant={row.status === "closed" ? "neutral" : "info"}>
                            {row.status === "closed" ? "Closed" : "Open"}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-slate-700">
                        {row.branchName}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-slate-700">
                        {row.cashierName}
                      </TableCell>
                      <TableCell>
                        <div className="whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-700">
                          {formatDateTimePHT(row.openedAt)}
                        </div>
                        <div className="whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-500">
                          {row.closedAt ? formatDateTimePHT(row.closedAt) : "Still open"}
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums text-slate-700">
                        {formatPeso(row.startingFloat)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                        {formatPeso(row.expectedCash)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                        {row.countedCash === null ? "—" : formatPeso(row.countedCash)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div
                          className={cn(
                            "font-mono text-xs font-semibold tabular-nums",
                            varianceClass,
                          )}
                        >
                          {row.variance === null
                            ? "—"
                            : `${row.variance > 0 ? "+" : ""}${formatPeso(row.variance)}`}
                        </div>
                        <div className={cn("text-[11px]", varianceClass)}>
                          {varianceLabel}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </Card>
    </>
  );
}

function ValuationReportView({ data }: { data: ReportsData }) {
  const totals = data.valuation.totals;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <KpiCard
          label="SKU Count"
          value={totals.skuCount.toLocaleString("en-US")}
          hint="Active stocked SKUs"
        />
        <KpiCard
          label="Total Units"
          value={totals.totalUnits.toLocaleString("en-US")}
          hint="Across selected branches"
        />
        <KpiCard label="Total Cost Value" value={formatPeso(totals.costValue)} />
        <KpiCard label="Total Retail Value" value={formatPeso(totals.retailValue)} />
        <KpiCard
          label="Potential Margin"
          value={formatPeso(totals.margin)}
          valueClassName={totals.margin >= 0 ? "text-emerald-700" : "text-rose-700"}
        />
      </div>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Inventory Valuation by Branch</CardTitle>
          <span className="text-xs text-slate-500">
            Current stock × product cost / selling price
          </span>
        </CardHeader>
        <div className="report-scroll max-h-[65vh] overflow-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Branch</TableHead>
                <TableHead>Code</TableHead>
                <TableHead className="text-right">SKU Count</TableHead>
                <TableHead className="text-right">Total Units</TableHead>
                <TableHead className="text-right">Total Cost Value</TableHead>
                <TableHead className="text-right">Total Retail Value</TableHead>
                <TableHead className="text-right">Potential Margin</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.valuation.rows.map((row) => (
                <TableRow key={row.branchId}>
                  <TableCell className="whitespace-nowrap font-medium text-slate-900">
                    {row.branchName}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-slate-600">
                    {row.branchCode}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                    {row.skuCount.toLocaleString("en-US")}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                    {row.totalUnits.toLocaleString("en-US")}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                    {formatPeso(row.costValue)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                    {formatPeso(row.retailValue)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                    {formatPeso(row.margin)}
                  </TableCell>
                </TableRow>
              ))}
              <TableRow className="bg-slate-50 font-semibold hover:bg-slate-50">
                <TableCell className="whitespace-nowrap text-xs uppercase tracking-wider text-slate-700">
                  Total
                </TableCell>
                <TableCell />
                <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                  {totals.skuCount.toLocaleString("en-US")}
                </TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                  {totals.totalUnits.toLocaleString("en-US")}
                </TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                  {formatPeso(totals.costValue)}
                </TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                  {formatPeso(totals.retailValue)}
                </TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums text-slate-900">
                  {formatPeso(totals.margin)}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </Card>
    </>
  );
}

function LedgerReportView({ data }: { data: ReportsData }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Inventory Ledger Audit</CardTitle>
        <span className="font-mono text-xs tabular-nums text-slate-500">
          {data.ledger.length} row{data.ledger.length === 1 ? "" : "s"} ·{" "}
          {LEDGER_REASON_LABELS[data.reason]}
        </span>
      </CardHeader>
      <div className="report-scroll max-h-[65vh] overflow-auto">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Timestamp</TableHead>
              <TableHead>Branch</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Product</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead className="text-right">Delta</TableHead>
              <TableHead className="text-right">Balance After</TableHead>
              <TableHead>Recorded By</TableHead>
              <TableHead>Notes</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.ledger.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={9}
                  className="py-8 text-center text-xs text-slate-500"
                >
                  No inventory ledger movements match this filter.
                </TableCell>
              </TableRow>
            ) : (
              data.ledger.map((row) => {
                const meta = LEDGER_REASON_META[row.reason];
                return (
                  <TableRow key={row.id}>
                    <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-slate-600">
                      {formatDateTimePHT(row.createdAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-slate-700">
                      {row.branchName}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs text-slate-600">
                      {row.sku}
                    </TableCell>
                    <TableCell className="max-w-56 truncate text-xs font-medium text-slate-900" title={row.productName}>
                      {row.productName}
                    </TableCell>
                    <TableCell>
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-right font-mono text-xs font-medium tabular-nums",
                        row.delta > 0
                          ? "text-emerald-700"
                          : row.delta < 0
                            ? "text-rose-700"
                            : "text-slate-600",
                      )}
                    >
                      {row.delta > 0 ? `+${row.delta}` : row.delta}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs tabular-nums text-slate-700">
                      {row.balanceAfter}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-slate-700">
                      {row.createdByName}
                    </TableCell>
                    <TableCell
                      className="max-w-64 truncate text-xs text-slate-600"
                      title={row.notes ?? row.referenceId ?? undefined}
                    >
                      {row.notes ?? "—"}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: ReportsSearchParams;
}) {
  const params = await searchParams;
  const view = isReportView(params.view) ? params.view : "sales";
  const reason: LedgerReasonFilter = isLedgerReasonFilter(params.reason)
    ? params.reason
    : "all";
  const preset =
    params.from && params.to
      ? null
      : isReportPreset(params.preset)
        ? params.preset
        : "7d";

  const supabase = await createClient();

  let data: ReportsData;
  try {
    data = await fetchReportsData(supabase, {
      branchId: params.branch ?? null,
      view,
      reason,
      preset,
      from: params.from ?? null,
      to: params.to ?? null,
    });
  } catch (error) {
    return (
      <Card className="p-4">
        <p
          role="alert"
          className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
        >
          Could not load reports: {error instanceof Error ? error.message : String(error)}
        </p>
      </Card>
    );
  }

  const selectedBranch = data.selectedBranchId
    ? (data.branches.find((branch) => branch.id === data.selectedBranchId) ?? null)
    : null;
  const branchLabel = selectedBranch?.name ?? "All Branches";
  const exportDate = getManilaDateKey(new Date());
  const reportSlug =
    data.view === "sales"
      ? "sales-shift-reconciliation"
      : data.view === "valuation"
        ? "inventory-valuation"
        : "inventory-ledger-audit";
  const exportFilename = `maybell-${reportSlug}-${exportDate}.csv`;
  const exportRows = buildExportRows(data, branchLabel);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h2 className="text-base font-semibold text-slate-900">Reports</h2>
          <span className="text-xs text-slate-500">
            {branchLabel} · {REPORT_VIEW_LABELS[data.view]}
          </span>
        </div>
        <span className="font-mono text-xs tabular-nums text-slate-500">
          {data.range.from} → {data.range.to}
        </span>
      </div>

      <ReportsToolbar
        branches={data.branches}
        selectedBranchId={data.selectedBranchId}
        view={data.view}
        range={data.range}
        reason={data.reason}
        exportRows={exportRows}
        exportFilename={exportFilename}
      />

      <div className="report-print space-y-3">
        <div className="hidden items-baseline justify-between border-b border-slate-300 pb-1 print:flex">
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Maybell POS — {REPORT_VIEW_LABELS[data.view]}
            </p>
            <p className="text-xs text-slate-600">
              {branchLabel} · {data.range.from} to {data.range.to}
            </p>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-slate-500">
            Generated {exportDate}
          </span>
        </div>

        {data.view === "sales" ? <SalesReportView data={data} /> : null}
        {data.view === "valuation" ? <ValuationReportView data={data} /> : null}
        {data.view === "ledger" ? <LedgerReportView data={data} /> : null}
      </div>
    </div>
  );
}
