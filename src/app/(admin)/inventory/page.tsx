import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/types/database";

import {
  InventoryWorkspace,
  type LedgerView,
  type ProductView,
} from "./inventory-workspace";

type InventorySearchParams = Promise<{
  branch?: string;
  q?: string;
  edit?: string;
}>;

type LedgerRow = Tables<"inventory_ledger">;

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: InventorySearchParams;
}) {
  const { branch: branchParam, q: searchParam, edit: editParam } = await searchParams;
  const supabase = await createClient();

  const [
    branchesResult,
    productsResult,
    categoriesResult,
    suppliersResult,
    inventoryResult,
    ledgerResult,
  ] = await Promise.all([
    supabase.from("branches").select("id, name, code").order("name"),
    supabase.from("products").select("*").eq("is_active", true).order("name"),
    supabase.from("categories").select("id, name").order("name"),
    supabase.from("suppliers").select("id, name").order("name"),
    supabase.from("branch_inventory").select("branch_id, product_id, quantity"),
    supabase
      .from("inventory_ledger")
      .select(
        "id, branch_id, product_id, delta, balance_after, reason, reference_id, created_by, notes, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(300),
  ]);

  const loadError =
    branchesResult.error ??
    productsResult.error ??
    categoriesResult.error ??
    suppliersResult.error ??
    inventoryResult.error ??
    ledgerResult.error;

  if (loadError) {
    return (
      <Card className="p-4">
        <p
          role="alert"
          className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
        >
          Could not load inventory: {loadError.message}
        </p>
      </Card>
    );
  }

  const branches = branchesResult.data ?? [];
  const products = productsResult.data ?? [];
  const categories = categoriesResult.data ?? [];
  const suppliers = suppliersResult.data ?? [];
  const inventory = inventoryResult.data ?? [];
  const ledger = ledgerResult.data ?? [];

  const selectedBranch = branches.find((branch) => branch.id === branchParam) ?? null;
  const branchId = selectedBranch?.id ?? null;

  const stock = new Map<string, number>();
  for (const row of inventory) {
    stock.set(`${row.branch_id}:${row.product_id}`, row.quantity);
  }

  const qtyFor = (branch: string, product: string) =>
    stock.get(`${branch}:${product}`) ?? 0;

  const term = (searchParam ?? "").trim().toLowerCase();
  const visibleProducts = term
    ? products.filter(
        (product) =>
          product.name.toLowerCase().includes(term) ||
          product.sku.toLowerCase().includes(term) ||
          (product.barcode ?? "").toLowerCase().includes(term),
      )
    : products;

  const categoryNames = new Map(
    categories.map((category) => [category.id, category.name]),
  );
  const supplierNames = new Map(
    suppliers.map((supplier) => [supplier.id, supplier.name]),
  );
  const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));
  const productNames = new Map(products.map((product) => [product.id, product.name]));

  const productViews: ProductView[] = visibleProducts.map((product) => {
    const quantities: Record<string, number> = {};
    for (const branch of branches) {
      quantities[branch.id] = qtyFor(branch.id, product.id);
    }

    return {
      id: product.id,
      name: product.name,
      sku: product.sku,
      barcode: product.barcode,
      category_id: product.category_id,
      supplier_id: product.supplier_id,
      unit: product.unit,
      cost_price: Number(product.cost_price),
      selling_price: Number(product.selling_price),
      min_stock_level: product.min_stock_level,
      is_active: product.is_active,
      categoryName: categoryNames.get(product.category_id ?? "") ?? "—",
      supplierName: supplierNames.get(product.supplier_id ?? "") ?? "—",
      quantities,
    };
  });

  const ledgerRows: LedgerView[] = ledger
    .filter((row: LedgerRow) => !branchId || row.branch_id === branchId)
    .map((row: LedgerRow) => ({
      id: row.id,
      created_at: row.created_at,
      productName: productNames.get(row.product_id) ?? row.product_id,
      branchName: branchNames.get(row.branch_id) ?? row.branch_id,
      delta: row.delta,
      reason: row.reason,
      notes: row.notes,
    }));

  const baseQuery = new URLSearchParams();
  if (branchId) baseQuery.set("branch", branchId);
  if (searchParam?.trim()) baseQuery.set("q", searchParam.trim());
  const filterSuffix = baseQuery.toString() ? `?${baseQuery.toString()}` : "";

  const editingProductId =
    editParam && products.some((product) => product.id === editParam) ? editParam : null;

  return (
    <InventoryWorkspace
      branches={branches}
      categories={categories}
      suppliers={suppliers}
      products={productViews}
      ledgerRows={ledgerRows}
      ledgerTotal={ledgerRows.length}
      selectedBranchId={branchId}
      selectedBranchName={selectedBranch?.name ?? null}
      searchQuery={searchParam ?? ""}
      initialEditProductId={editingProductId}
      clearEditHref={`/inventory${filterSuffix}`}
    />
  );
}
