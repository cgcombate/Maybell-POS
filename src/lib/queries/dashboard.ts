import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, PaymentMethod, SaleStatus } from "@/types/database";

export const DASHBOARD_RANGES = ["today", "7d", "30d"] as const;
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];

export const DASHBOARD_RANGE_LABELS: Record<DashboardRange, string> = {
  today: "Today",
  "7d": "7 Days",
  "30d": "30 Days",
};

const PAYMENT_METHODS: PaymentMethod[] = ["cash", "card", "ewallet", "other"];
const MANILA_TIME_ZONE = "Asia/Manila";
const MANILA_OFFSET = "+08:00";

export type DashboardFilters = {
  branchId: string | null;
  range: DashboardRange;
};

export type DashboardBranch = {
  id: string;
  name: string;
  code: string;
};

export type DashboardKpis = {
  netRevenue: number;
  completedTransactions: number;
  averageTicket: number;
  voidedSales: number;
  lowStockSkus: number;
  openTransfers: number;
};

export type DailySalesPoint = {
  date: string;
  revenue: number;
  transactions: number;
};

export type PaymentBreakdown = {
  method: PaymentMethod;
  total: number;
  count: number;
};

export type BranchPerformance = {
  branchId: string;
  branchName: string;
  branchCode: string;
  revenue: number;
  transactions: number;
};

export type TopProduct = {
  productId: string;
  name: string;
  sku: string;
  unitsSold: number;
  revenue: number;
};

export type LowStockAlert = {
  branchId: string;
  branchName: string;
  productId: string;
  name: string;
  sku: string;
  quantity: number;
  minStock: number;
  status: "Out" | "Low";
};

export type RecentTransaction = {
  id: string;
  receiptNo: string;
  createdAt: string | null;
  branchName: string;
  paymentMethod: PaymentMethod;
  total: number;
  status: SaleStatus;
};

export type DashboardRangeBounds = {
  range: DashboardRange;
  days: string[];
  start: string;
  end: string;
};

export type DashboardData = {
  branches: DashboardBranch[];
  selectedBranchId: string | null;
  range: DashboardRangeBounds;
  kpis: DashboardKpis;
  dailyTrend: DailySalesPoint[];
  paymentBreakdown: PaymentBreakdown[];
  branchPerformance: BranchPerformance[];
  topProducts: TopProduct[];
  lowStockAlerts: LowStockAlert[];
  recentTransactions: RecentTransaction[];
};

export function isDashboardRange(value: string | null | undefined): value is DashboardRange {
  return value === "today" || value === "7d" || value === "30d";
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** YYYY-MM-DD for the given instant in Asia/Manila (UTC+08:00, no DST). */
export function manilaDateKey(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: MANILA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((part) => part.type === "year")?.value ?? "1970";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  const day = parts.find((part) => part.type === "day")?.value ?? "01";

  return `${year}-${month}-${day}`;
}

function addDays(dateKey: string, delta: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

/**
 * Inclusive day range ending today (Asia/Manila). The query end is "now" so
 * today's chart and KPIs stay current.
 */
export function resolveDashboardRange(
  range: DashboardRange,
  now: Date = new Date(),
): DashboardRangeBounds {
  const span = range === "today" ? 1 : range === "7d" ? 7 : 30;
  const todayKey = manilaDateKey(now);
  const days = Array.from({ length: span }, (_, index) =>
    addDays(todayKey, index - (span - 1)),
  );

  return {
    range,
    days,
    start: new Date(`${days[0]}T00:00:00${MANILA_OFFSET}`).toISOString(),
    end: now.toISOString(),
  };
}

function assertNoError(error: { message: string } | null, label: string): void {
  if (error) throw new Error(`${label}: ${error.message}`);
}

type SaleItemRow = {
  sale_id: string;
  product_id: string;
  quantity: number;
  line_total: number;
};

async function fetchSaleItems(
  supabase: SupabaseClient<Database>,
  saleIds: string[],
): Promise<SaleItemRow[]> {
  if (saleIds.length === 0) return [];

  const rows: SaleItemRow[] = [];
  const chunkSize = 200;

  for (let index = 0; index < saleIds.length; index += chunkSize) {
    const chunk = saleIds.slice(index, index + chunkSize);
    const { data, error } = await supabase
      .from("sale_items")
      .select("sale_id, product_id, quantity, line_total")
      .in("sale_id", chunk);

    assertNoError(error, "Could not load sale items");
    rows.push(...(data ?? []));
  }

  return rows;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function fetchDashboardData(
  supabase: SupabaseClient<Database>,
  filters: DashboardFilters,
): Promise<DashboardData> {
  const range = resolveDashboardRange(filters.range);
  const candidateBranchId =
    filters.branchId && UUID_RE.test(filters.branchId) ? filters.branchId : null;

  const [
    branchesResult,
    productsResult,
    salesResult,
    transfersResult,
    inventoryResult,
  ] = await Promise.all([
    supabase.from("branches").select("id, name, code").order("name"),
    supabase
      .from("products")
      .select("id, name, sku, min_stock_level, is_active")
      .order("name"),
    (() => {
      let query = supabase
        .from("sales")
        .select(
          "id, receipt_no, branch_id, total_amount, payment_method, status, created_at",
        )
        .gte("created_at", range.start)
        .lte("created_at", range.end);

      if (candidateBranchId) query = query.eq("branch_id", candidateBranchId);

      return query.order("created_at", { ascending: false });
    })(),
    (() => {
      let query = supabase
        .from("stock_transfers")
        .select("id, status, from_branch_id, to_branch_id")
        .in("status", ["pending", "in_transit"]);

      if (candidateBranchId) {
        query = query.or(
          `from_branch_id.eq.${candidateBranchId},to_branch_id.eq.${candidateBranchId}`,
        );
      }

      return query;
    })(),
    (() => {
      let query = supabase
        .from("branch_inventory")
        .select("branch_id, product_id, quantity");

      if (candidateBranchId) query = query.eq("branch_id", candidateBranchId);

      return query;
    })(),
  ]);

  assertNoError(branchesResult.error, "Could not load branches");
  const branches = (branchesResult.data ?? []) as DashboardBranch[];
  const branchMap = new Map(branches.map((branch) => [branch.id, branch]));

  if (candidateBranchId && !branchMap.has(candidateBranchId)) {
    return fetchDashboardData(supabase, { ...filters, branchId: null });
  }
  const selectedBranchId = candidateBranchId;

  assertNoError(productsResult.error, "Could not load products");
  assertNoError(salesResult.error, "Could not load sales");
  assertNoError(transfersResult.error, "Could not load open transfers");
  assertNoError(inventoryResult.error, "Could not load branch inventory");

  const products = productsResult.data ?? [];
  const sales = salesResult.data ?? [];
  const openTransfers = transfersResult.data ?? [];
  const inventory = inventoryResult.data ?? [];

  const productMap = new Map(products.map((product) => [product.id, product]));

  const completedSales = sales.filter((sale) => sale.status === "completed");
  const voidedSales = sales.filter((sale) => sale.status === "voided").length;

  const netRevenue = round2(
    completedSales.reduce((sum, sale) => sum + Number(sale.total_amount), 0),
  );
  const completedTransactions = completedSales.length;
  const averageTicket =
    completedTransactions > 0 ? round2(netRevenue / completedTransactions) : 0;

  const dailyMap = new Map(
    range.days.map((date) => [date, { date, revenue: 0, transactions: 0 }]),
  );
  for (const sale of completedSales) {
    const key = manilaDateKey(sale.created_at ?? new Date());
    const point = dailyMap.get(key);
    if (!point) continue;
    point.revenue += Number(sale.total_amount);
    point.transactions += 1;
  }
  const dailyTrend = range.days.map((date) => {
    const point = dailyMap.get(date)!;
    return {
      date: point.date,
      revenue: round2(point.revenue),
      transactions: point.transactions,
    };
  });

  const paymentMap = new Map(
    PAYMENT_METHODS.map((method) => [
      method,
      { method, total: 0, count: 0 },
    ]),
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

  const branchRevenue = new Map<string, { revenue: number; transactions: number }>();
  for (const branch of branches) {
    branchRevenue.set(branch.id, { revenue: 0, transactions: 0 });
  }
  for (const sale of completedSales) {
    const entry = branchRevenue.get(sale.branch_id);
    if (!entry) continue;
    entry.revenue += Number(sale.total_amount);
    entry.transactions += 1;
  }
  const branchPerformance: BranchPerformance[] = branches
    .map((branch) => {
      const entry = branchRevenue.get(branch.id)!;
      return {
        branchId: branch.id,
        branchName: branch.name,
        branchCode: branch.code,
        revenue: round2(entry.revenue),
        transactions: entry.transactions,
      };
    })
    .sort(
      (left, right) =>
        right.revenue - left.revenue ||
        right.transactions - left.transactions ||
        left.branchName.localeCompare(right.branchName),
    );

  const saleItems = await fetchSaleItems(
    supabase,
    completedSales.map((sale) => sale.id),
  );
  const productTotals = new Map<string, { unitsSold: number; revenue: number }>();
  for (const item of saleItems) {
    const entry = productTotals.get(item.product_id) ?? { unitsSold: 0, revenue: 0 };
    entry.unitsSold += Number(item.quantity);
    entry.revenue += Number(item.line_total);
    productTotals.set(item.product_id, entry);
  }
  const topProducts: TopProduct[] = [...productTotals.entries()]
    .map(([productId, totals]) => {
      const product = productMap.get(productId);
      return {
        productId,
        name: product?.name ?? "Unknown product",
        sku: product?.sku ?? productId,
        unitsSold: totals.unitsSold,
        revenue: round2(totals.revenue),
      };
    })
    .sort(
      (left, right) =>
        right.revenue - left.revenue ||
        right.unitsSold - left.unitsSold ||
        left.name.localeCompare(right.name),
    )
    .slice(0, 10);

  const lowStockAlerts: LowStockAlert[] = [];
  for (const row of inventory) {
    const product = productMap.get(row.product_id);
    if (!product || product.is_active === false) continue;

    const quantity = Number(row.quantity ?? 0);
    const minStock = Number(product.min_stock_level ?? 0);
    if (quantity > minStock) continue;

    const branch = branchMap.get(row.branch_id);
    lowStockAlerts.push({
      branchId: row.branch_id,
      branchName: branch?.name ?? "Unknown branch",
      productId: row.product_id,
      name: product.name,
      sku: product.sku,
      quantity,
      minStock,
      status: quantity <= 0 ? "Out" : "Low",
    });
  }
  lowStockAlerts.sort(
    (left, right) =>
      left.quantity - right.quantity ||
      left.branchName.localeCompare(right.branchName) ||
      left.name.localeCompare(right.name),
  );

  const recentTransactions: RecentTransaction[] = sales.slice(0, 10).map((sale) => ({
    id: sale.id,
    receiptNo: sale.receipt_no,
    createdAt: sale.created_at,
    branchName: branchMap.get(sale.branch_id)?.name ?? "Unknown branch",
    paymentMethod: sale.payment_method,
    total: Number(sale.total_amount),
    status: sale.status,
  }));

  return {
    branches,
    selectedBranchId,
    range,
    kpis: {
      netRevenue,
      completedTransactions,
      averageTicket,
      voidedSales,
      lowStockSkus: lowStockAlerts.length,
      openTransfers: openTransfers.length,
    },
    dailyTrend,
    paymentBreakdown,
    branchPerformance,
    topProducts,
    lowStockAlerts,
    recentTransactions,
  };
}
