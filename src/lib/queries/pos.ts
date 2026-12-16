import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/types/actions";
import type { Database } from "@/types/database";
import type { OtherBranchStock, PosProduct, RecentSale } from "@/types/pos";

/** Active catalog with live stock counts for a specific branch. */
export async function fetchPosCatalog(
  supabase: SupabaseClient<Database>,
  branchId: string,
): Promise<ActionResult<PosProduct[]>> {
  const [productsResult, inventoryResult, categoriesResult] = await Promise.all([
    supabase
      .from("products")
      .select("id, sku, barcode, name, category_id, unit, selling_price")
      .eq("is_active", true)
      .order("name"),
    supabase
      .from("branch_inventory")
      .select("product_id, quantity")
      .eq("branch_id", branchId),
    supabase.from("categories").select("id, name"),
  ]);

  const loadError =
    productsResult.error ?? inventoryResult.error ?? categoriesResult.error;
  if (loadError) return { ok: false, error: loadError.message };

  const stock = new Map(
    (inventoryResult.data ?? []).map((row) => [row.product_id, row.quantity]),
  );
  const categoryNames = new Map(
    (categoriesResult.data ?? []).map((row) => [row.id, row.name]),
  );

  const catalog: PosProduct[] = (productsResult.data ?? []).map((product) => ({
    id: product.id,
    sku: product.sku,
    barcode: product.barcode,
    name: product.name,
    categoryName: categoryNames.get(product.category_id ?? "") ?? "Uncategorized",
    unit: product.unit,
    selling_price: Number(product.selling_price),
    stock: stock.get(product.id) ?? 0,
  }));

  return { ok: true, data: catalog };
}

/** Read-only stock counts for every branch other than the cashier's own. */
export async function fetchOtherBranchStock(
  supabase: SupabaseClient<Database>,
  branchId: string,
): Promise<ActionResult<OtherBranchStock[]>> {
  const [branchesResult, inventoryResult] = await Promise.all([
    supabase
      .from("branches")
      .select("id, name, code")
      .neq("id", branchId)
      .order("name"),
    supabase.from("branch_inventory").select("branch_id, product_id, quantity"),
  ]);

  const loadError = branchesResult.error ?? inventoryResult.error;
  if (loadError) return { ok: false, error: loadError.message };

  const rows = branchesResult.data ?? [];
  const quantitiesByBranch = new Map<string, Record<string, number>>();
  for (const branch of rows) quantitiesByBranch.set(branch.id, {});
  for (const row of inventoryResult.data ?? []) {
    const bucket = quantitiesByBranch.get(row.branch_id);
    if (bucket) bucket[row.product_id] = row.quantity;
  }

  const data: OtherBranchStock[] = rows.map((branch) => ({
    branchId: branch.id,
    branchName: branch.name,
    branchCode: branch.code,
    quantities: quantitiesByBranch.get(branch.id) ?? {},
  }));

  return { ok: true, data };
}

/** Recent sales for a branch (for reprint and void). */
export async function fetchRecentBranchSales(
  branchId: string,
  limit: number,
): Promise<ActionResult<RecentSale[]>> {
  const admin = createAdminClient();
  const { data: salesRows, error: salesError } = await admin
    .from("sales")
    .select("id, receipt_no, created_at, total_amount, payment_method, status, cashier_id")
    .eq("branch_id", branchId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (salesError) return { ok: false, error: salesError.message };

  const sales = salesRows ?? [];
  if (sales.length === 0) return { ok: true, data: [] };

  const saleIds = sales.map((sale) => sale.id);
  const cashierIds = Array.from(new Set(sales.map((sale) => sale.cashier_id)));

  const [itemsResult, profilesResult] = await Promise.all([
    admin.from("sale_items").select("sale_id, quantity").in("sale_id", saleIds),
    admin.from("profiles").select("id, full_name").in("id", cashierIds),
  ]);

  if (itemsResult.error) return { ok: false, error: itemsResult.error.message };
  if (profilesResult.error) return { ok: false, error: profilesResult.error.message };

  const itemCounts = new Map<string, number>();
  for (const row of itemsResult.data ?? []) {
    itemCounts.set(row.sale_id, (itemCounts.get(row.sale_id) ?? 0) + row.quantity);
  }
  const names = new Map(
    (profilesResult.data ?? []).map((row) => [row.id, row.full_name]),
  );

  const data: RecentSale[] = sales.map((sale) => ({
    id: sale.id,
    receipt_no: sale.receipt_no,
    created_at: sale.created_at,
    total_amount: Number(sale.total_amount),
    payment_method: sale.payment_method,
    status: sale.status,
    cashierName: names.get(sale.cashier_id) ?? "Unknown",
    itemCount: itemCounts.get(sale.id) ?? 0,
  }));

  return { ok: true, data };
}
