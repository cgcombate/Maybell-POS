import type { SupabaseClient } from "@supabase/supabase-js";

import { manilaDateKey } from "@/lib/queries/dashboard";
import type {
  Database,
  LedgerReason,
  PaymentMethod,
} from "@/types/database";

export const REPORT_VIEWS = ["sales", "valuation", "ledger"] as const;
export type ReportView = (typeof REPORT_VIEWS)[number];

export const REPORT_VIEW_LABELS: Record<ReportView, string> = {
  sales: "Sales & Shift Reconciliation",
  valuation: "Inventory Valuation",
  ledger: "Inventory Ledger Audit",
};

export const REPORT_PRESETS = ["today", "7d", "30d", "month"] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];

export const REPORT_PRESET_LABELS: Record<ReportPreset, string> = {
  today: "Today",
  "7d": "7 Days",
  "30d": "30 Days",
  month: "This Month",
};

export const LEDGER_REASON_FILTERS = [
  "all",
  "sale",
  "void",
  "adjustment",
  "transfer_out",
  "transfer_in",
] as const;
export type LedgerReasonFilter = (typeof LEDGER_REASON_FILTERS)[number];

export const LEDGER_REASON_LABELS: Record<LedgerReasonFilter, string> = {
  all: "All Movements",
  sale: "Sale",
  void: "Void",
  adjustment: "Restock / Adjustment",
  transfer_out: "Transfer Out",
  transfer_in: "Transfer In",
};

const PAYMENT_METHODS: PaymentMethod[] = ["cash", "card", "ewallet", "other"];
const MANILA_OFFSET = "+08:00";
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export type ReportBranch = { id: string; name: string; code: string };

export type ReportRange = {
  from: string;
  to: string;
  start: string;
  end: string;
  preset: ReportPreset | null;
};

export type ReportFilters = {
  branchId: string | null;
  view: ReportView;
  reason: LedgerReasonFilter;
  preset?: string | null;
  from?: string | null;
  to?: string | null;
};

export type PaymentBreakdownRow = {
  method: PaymentMethod;
  total: number;
  count: number;
};

export type ShiftAuditRow = {
  id: string;
  branchName: string;
  cashierName: string;
  openedAt: string | null;
  closedAt: string | null;
  startingFloat: number;
  expectedCash: number;
  countedCash: number | null;
  variance: number | null;
  status: string;
};

export type SalesReport = {
  netRevenue: number;
  completedCount: number;
  voidedTotal: number;
  voidedCount: number;
  paymentBreakdown: PaymentBreakdownRow[];
  shifts: ShiftAuditRow[];
};

export type ValuationRow = {
  branchId: string;
  branchName: string;
  branchCode: string;
  skuCount: number;
  totalUnits: number;
  costValue: number;
  retailValue: number;
  margin: number;
};

export type ValuationReport = {
  rows: ValuationRow[];
  totals: Omit<ValuationRow, "branchId" | "branchName" | "branchCode">;
};

export type LedgerAuditRow = {
  id: string;
  createdAt: string | null;
  branchName: string;
  productName: string;
  sku: string;
  delta: number;
  balanceAfter: number;
  reason: LedgerReason;
  notes: string | null;
  createdByName: string;
  referenceId: string | null;
};

export type ReportsData = {
  branches: ReportBranch[];
  selectedBranchId: string | null;
  range: ReportRange;
  view: ReportView;
  reason: LedgerReasonFilter;
  sales: SalesReport;
  valuation: ValuationReport;
  ledger: LedgerAuditRow[];
};

const REASON_MAP: Record<LedgerReasonFilter, LedgerReason[] | null> = {
  all: null,
  sale: ["sale"],
  void: ["void"],
  adjustment: ["adjustment", "initial"],
  transfer_out: ["transfer_out"],
  transfer_in: ["transfer_in"],
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function addDays(dateKey: string, delta: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function isDateKey(value: string | null | undefined): value is string {
  if (!value || !DATE_KEY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isReportView(value: string | null | undefined): value is ReportView {
  return REPORT_VIEWS.includes(value as ReportView);
}

export function isReportPreset(value: string | null | undefined): value is ReportPreset {
  return REPORT_PRESETS.includes(value as ReportPreset);
}

export function isLedgerReasonFilter(
  value: string | null | undefined,
): value is LedgerReasonFilter {
  return LEDGER_REASON_FILTERS.includes(value as LedgerReasonFilter);
}

/**
 * Resolves inclusive Asia/Manila day bounds. Explicit from/to dates win over a
 * preset; otherwise the preset (default 7 days) decides the window.
 */
export function resolveReportRange(
  input: { preset?: string | null; from?: string | null; to?: string | null },
  now: Date = new Date(),
): ReportRange {
  const today = manilaDateKey(now);
  let from: string;
  let to: string;
  let preset: ReportPreset | null = null;

  if (isDateKey(input.from) && isDateKey(input.to)) {
    from = input.from;
    to = input.to;
    if (from > to) [from, to] = [to, from];
  } else if (isReportPreset(input.preset)) {
    preset = input.preset;
    to = today;
    if (preset === "today") from = today;
    else if (preset === "7d") from = addDays(today, -6);
    else if (preset === "30d") from = addDays(today, -29);
    else from = `${today.slice(0, 7)}-01`;
  } else {
    preset = "7d";
    to = today;
    from = addDays(today, -6);
  }

  return {
    from,
    to,
    start: new Date(`${from}T00:00:00${MANILA_OFFSET}`).toISOString(),
    end: new Date(`${to}T23:59:59.999${MANILA_OFFSET}`).toISOString(),
    preset,
  };
}

function assertNoError(error: { message: string } | null, label: string): void {
  if (error) throw new Error(`${label}: ${error.message}`);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function fetchReportsData(
  supabase: SupabaseClient<Database>,
  filters: ReportFilters,
): Promise<ReportsData> {
  const range = resolveReportRange(filters);
  const reason = isLedgerReasonFilter(filters.reason) ? filters.reason : "all";
  const candidateBranchId =
    filters.branchId && UUID_RE.test(filters.branchId) ? filters.branchId : null;
  const reasons = REASON_MAP[reason];

  const [
    branchesResult,
    salesResult,
    shiftsResult,
    profilesResult,
    inventoryResult,
    productsResult,
    ledgerResult,
  ] = await Promise.all([
    supabase.from("branches").select("id, name, code").order("name"),
    (() => {
      let query = supabase
        .from("sales")
        .select(
          "id, receipt_no, branch_id, cashier_id, shift_id, total_amount, payment_method, status, created_at",
        )
        .gte("created_at", range.start)
        .lte("created_at", range.end);

      if (candidateBranchId) query = query.eq("branch_id", candidateBranchId);
      return query.order("created_at", { ascending: false });
    })(),
    (() => {
      let query = supabase
        .from("cash_shifts")
        .select(
          "id, branch_id, cashier_id, opened_at, closed_at, starting_cash, expected_cash, counted_cash, status",
        )
        .lte("opened_at", range.end)
        .order("opened_at", { ascending: false });

      if (candidateBranchId) query = query.eq("branch_id", candidateBranchId);
      return query;
    })(),
    supabase.from("profiles").select("id, full_name"),
    (() => {
      let query = supabase
        .from("branch_inventory")
        .select("branch_id, product_id, quantity");
      if (candidateBranchId) query = query.eq("branch_id", candidateBranchId);
      return query;
    })(),
    supabase
      .from("products")
      .select("id, sku, name, cost_price, selling_price, is_active"),
    (() => {
      let query = supabase
        .from("inventory_ledger")
        .select(
          "id, branch_id, product_id, delta, balance_after, reason, reference_id, created_by, notes, created_at",
        )
        .gte("created_at", range.start)
        .lte("created_at", range.end);

      if (candidateBranchId) query = query.eq("branch_id", candidateBranchId);
      if (reasons) query = query.in("reason", reasons);
      return query.order("created_at", { ascending: false }).limit(1000);
    })(),
  ]);

  assertNoError(branchesResult.error, "Could not load branches");
  const branches = (branchesResult.data ?? []) as ReportBranch[];
  const branchMap = new Map(branches.map((branch) => [branch.id, branch]));

  if (candidateBranchId && !branchMap.has(candidateBranchId)) {
    return fetchReportsData(supabase, { ...filters, branchId: null });
  }
  const selectedBranchId = candidateBranchId;

  assertNoError(salesResult.error, "Could not load sales");
  assertNoError(shiftsResult.error, "Could not load cash shifts");
  assertNoError(profilesResult.error, "Could not load staff names");
  assertNoError(inventoryResult.error, "Could not load branch inventory");
  assertNoError(productsResult.error, "Could not load products");
  assertNoError(ledgerResult.error, "Could not load inventory ledger");

  const sales = salesResult.data ?? [];
  const shifts = shiftsResult.data ?? [];
  const profiles = profilesResult.data ?? [];
  const inventory = inventoryResult.data ?? [];
  const products = productsResult.data ?? [];
  const ledger = ledgerResult.data ?? [];

  const profileMap = new Map(profiles.map((profile) => [profile.id, profile.full_name]));
  const productMap = new Map(products.map((product) => [product.id, product]));

  const completedSales = sales.filter((sale) => sale.status === "completed");
  const voidedSales = sales.filter((sale) => sale.status === "voided");

  const netRevenue = round2(
    completedSales.reduce((sum, sale) => sum + Number(sale.total_amount), 0),
  );
  const voidedTotal = round2(
    voidedSales.reduce((sum, sale) => sum + Number(sale.total_amount), 0),
  );

  const paymentMap = new Map(
    PAYMENT_METHODS.map((method) => [method, { method, total: 0, count: 0 }]),
  );
  for (const sale of completedSales) {
    const entry = paymentMap.get(sale.payment_method);
    if (!entry) continue;
    entry.total += Number(sale.total_amount);
    entry.count += 1;
  }
  const paymentBreakdown = PAYMENT_METHODS.map((method) => {
    const entry = paymentMap.get(method)!;
    return { ...entry, total: round2(entry.total) };
  });

  const shiftCash = new Map<string, number>();
  for (const sale of completedSales) {
    if (sale.payment_method !== "cash" || !sale.shift_id) continue;
    shiftCash.set(
      sale.shift_id,
      (shiftCash.get(sale.shift_id) ?? 0) + Number(sale.total_amount),
    );
  }

  const shiftRows: ShiftAuditRow[] = shifts
    .filter((shift) => {
      const opened = shift.opened_at ?? "";
      return (
        opened >= range.start ||
        (shift.closed_at !== null && shift.closed_at >= range.start)
      );
    })
    .map((shift) => {
      const startingFloat = round2(Number(shift.starting_cash ?? 0));
      const computedExpected = round2(startingFloat + (shiftCash.get(shift.id) ?? 0));
      const expectedCash =
        shift.expected_cash !== null
          ? round2(Number(shift.expected_cash))
          : computedExpected;
      const countedCash =
        shift.counted_cash !== null ? round2(Number(shift.counted_cash)) : null;
      const variance =
        countedCash === null ? null : round2(countedCash - expectedCash);

      return {
        id: shift.id,
        branchName: branchMap.get(shift.branch_id)?.name ?? "Unknown branch",
        cashierName: profileMap.get(shift.cashier_id) ?? "Unknown cashier",
        openedAt: shift.opened_at,
        closedAt: shift.closed_at,
        startingFloat,
        expectedCash,
        countedCash,
        variance,
        status: shift.status,
      };
    })
    .sort((left, right) => (right.openedAt ?? "").localeCompare(left.openedAt ?? ""));

  const salesReport: SalesReport = {
    netRevenue,
    completedCount: completedSales.length,
    voidedTotal,
    voidedCount: voidedSales.length,
    paymentBreakdown,
    shifts: shiftRows,
  };

  const branchTotals = new Map<
    string,
    {
      branchId: string;
      branchName: string;
      branchCode: string;
      skuCount: number;
      totalUnits: number;
      costValue: number;
      retailValue: number;
      margin: number;
    }
  >();
  for (const branch of branches) {
    branchTotals.set(branch.id, {
      branchId: branch.id,
      branchName: branch.name,
      branchCode: branch.code,
      skuCount: 0,
      totalUnits: 0,
      costValue: 0,
      retailValue: 0,
      margin: 0,
    });
  }

  for (const row of inventory) {
    const quantity = Number(row.quantity ?? 0);
    if (quantity <= 0) continue;
    const product = productMap.get(row.product_id);
    if (!product || product.is_active === false) continue;
    const entry = branchTotals.get(row.branch_id);
    if (!entry) continue;

    const cost = quantity * Number(product.cost_price);
    const retail = quantity * Number(product.selling_price);
    entry.skuCount += 1;
    entry.totalUnits += quantity;
    entry.costValue += cost;
    entry.retailValue += retail;
    entry.margin += retail - cost;
  }

  const valuationRows = branches
    .filter((branch) => !selectedBranchId || branch.id === selectedBranchId)
    .map((branch) => {
      const entry = branchTotals.get(branch.id)!;
      return {
        ...entry,
        costValue: round2(entry.costValue),
        retailValue: round2(entry.retailValue),
        margin: round2(entry.margin),
      };
    });

  const valuationTotals = valuationRows.reduce(
    (totals, row) => ({
      skuCount: totals.skuCount + row.skuCount,
      totalUnits: totals.totalUnits + row.totalUnits,
      costValue: totals.costValue + row.costValue,
      retailValue: totals.retailValue + row.retailValue,
      margin: totals.margin + row.margin,
    }),
    { skuCount: 0, totalUnits: 0, costValue: 0, retailValue: 0, margin: 0 },
  );

  const valuationReport: ValuationReport = {
    rows: valuationRows,
    totals: {
      ...valuationTotals,
      costValue: round2(valuationTotals.costValue),
      retailValue: round2(valuationTotals.retailValue),
      margin: round2(valuationTotals.margin),
    },
  };

  const ledgerRows: LedgerAuditRow[] = ledger.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    branchName: branchMap.get(row.branch_id)?.name ?? "Unknown branch",
    productName: productMap.get(row.product_id)?.name ?? row.product_id,
    sku: productMap.get(row.product_id)?.sku ?? "—",
    delta: Number(row.delta),
    balanceAfter: Number(row.balance_after),
    reason: row.reason,
    notes: row.notes,
    createdByName: row.created_by
      ? (profileMap.get(row.created_by) ?? "Unknown user")
      : "System",
    referenceId: row.reference_id,
  }));

  return {
    branches,
    selectedBranchId,
    range,
    view: filters.view,
    reason,
    sales: salesReport,
    valuation: valuationReport,
    ledger: ledgerRows,
  };
}
