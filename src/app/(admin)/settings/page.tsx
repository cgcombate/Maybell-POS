import { redirect } from "next/navigation";

import { Card } from "@/components/ui/card";
import { createClient, getAccountStatus } from "@/lib/supabase/server";

import {
  SettingsWorkspace,
  type BranchSettingsView,
  type DatabaseOverview,
} from "./settings-workspace";

export default async function SettingsPage() {
  const { profile, deactivated } = await getAccountStatus();
  if (!profile) redirect(deactivated ? "/login?error=deactivated" : "/login");
  if (profile.role !== "admin") redirect("/pos");

  const supabase = await createClient();

  const [
    branchesResult,
    profilesResult,
    productsResult,
    inventoryResult,
    completedSalesResult,
    voidedSalesResult,
    shiftsResult,
    transfersResult,
  ] = await Promise.all([
    supabase
      .from("branches")
      .select("id, name, code, address, is_warehouse")
      .order("name"),
    supabase.from("profiles").select("id, branch_id, is_active"),
    supabase.from("products").select("id, is_active"),
    supabase.from("branch_inventory").select("branch_id, product_id, quantity"),
    supabase
      .from("sales")
      .select("id", { count: "exact", head: true })
      .eq("status", "completed"),
    supabase
      .from("sales")
      .select("id", { count: "exact", head: true })
      .eq("status", "voided"),
    supabase.from("cash_shifts").select("id", { count: "exact", head: true }),
    supabase.from("stock_transfers").select("id", { count: "exact", head: true }),
  ]);

  const loadError =
    branchesResult.error ??
    profilesResult.error ??
    productsResult.error ??
    inventoryResult.error ??
    completedSalesResult.error ??
    voidedSalesResult.error ??
    shiftsResult.error ??
    transfersResult.error;

  if (loadError) {
    return (
      <Card className="p-4">
        <p
          role="alert"
          className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
        >
          Could not load settings: {loadError.message}
        </p>
      </Card>
    );
  }

  const branches = branchesResult.data ?? [];
  const profiles = profilesResult.data ?? [];
  const products = productsResult.data ?? [];
  const inventory = inventoryResult.data ?? [];

  const activeProductIds = new Set(
    products.filter((product) => product.is_active !== false).map((product) => product.id),
  );

  const staffCountByBranch = new Map<string, number>();
  for (const profileRow of profiles) {
    if (!profileRow.branch_id) continue;
    staffCountByBranch.set(
      profileRow.branch_id,
      (staffCountByBranch.get(profileRow.branch_id) ?? 0) + 1,
    );
  }

  const activeSkusByBranch = new Map<string, Set<string>>();
  for (const row of inventory) {
    if (row.quantity <= 0 || !activeProductIds.has(row.product_id)) continue;
    const set = activeSkusByBranch.get(row.branch_id) ?? new Set<string>();
    set.add(row.product_id);
    activeSkusByBranch.set(row.branch_id, set);
  }

  const branchViews: BranchSettingsView[] = branches.map((branch) => ({
    id: branch.id,
    name: branch.name,
    code: branch.code,
    address: branch.address,
    isWarehouse: branch.is_warehouse === true,
    staffCount: staffCountByBranch.get(branch.id) ?? 0,
    activeSkuCount: activeSkusByBranch.get(branch.id)?.size ?? 0,
  }));

  const overview: DatabaseOverview = {
    branches: branches.length,
    products: products.length,
    completedSales: completedSalesResult.count ?? 0,
    voidedSales: voidedSalesResult.count ?? 0,
    cashShifts: shiftsResult.count ?? 0,
    transfers: transfersResult.count ?? 0,
  };

  return <SettingsWorkspace branches={branchViews} overview={overview} />;
}
