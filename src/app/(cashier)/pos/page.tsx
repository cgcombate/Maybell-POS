import { redirect } from "next/navigation";

import { signOut } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  fetchOtherBranchStock,
  fetchPosCatalog,
  fetchRecentBranchSales,
} from "@/lib/queries/pos";
import { createClient, getAccountStatus } from "@/lib/supabase/server";

import { PosWorkspace } from "./pos-workspace";

export default async function PosPage() {
  // Server-side check in addition to the proxy guard.
  const { profile, deactivated } = await getAccountStatus();

  if (!profile) redirect(deactivated ? "/login?error=deactivated" : "/login");

  if (!profile.branch_id) {
    return (
      <main className="flex min-h-screen items-center justify-center p-4">
        <Card className="w-full max-w-md p-4">
          <h1 className="text-sm font-semibold text-slate-900">Register unavailable</h1>
          <p role="alert" className="mt-2 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            Your account has no branch assigned. Ask an administrator to assign a branch before
            opening the POS.
          </p>
          <form action={signOut} className="mt-3">
            <Button type="submit" variant="secondary" size="sm">
              Sign Out
            </Button>
          </form>
        </Card>
      </main>
    );
  }

  const supabase = await createClient();

  const [branchResult, shiftResult, catalogResult, otherBranchesResult, recentResult] =
    await Promise.all([
      supabase
        .from("branches")
        .select("id, name, code, address")
        .eq("id", profile.branch_id)
        .maybeSingle(),
      supabase
        .from("cash_shifts")
        .select("id, branch_id, cashier_id, opened_at, starting_cash, status")
        .eq("cashier_id", profile.id)
        .eq("status", "open")
        .order("opened_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      fetchPosCatalog(supabase, profile.branch_id),
      fetchOtherBranchStock(supabase, profile.branch_id),
      fetchRecentBranchSales(profile.branch_id, 25),
    ]);

  if (branchResult.error) {
    return (
      <main className="p-4">
        <Card className="p-4">
          <p role="alert" className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            Could not load branch: {branchResult.error.message}
          </p>
        </Card>
      </main>
    );
  }

  const branch = branchResult.data;
  const loadError =
    shiftResult.error?.message ??
    (catalogResult.ok ? null : catalogResult.error) ??
    (otherBranchesResult.ok ? null : otherBranchesResult.error) ??
    (recentResult.ok ? null : recentResult.error);

  return (
    <PosWorkspace
      profile={{ id: profile.id, fullName: profile.full_name, role: profile.role }}
      branch={{
        id: profile.branch_id,
        name: branch?.name ?? "Branch",
        code: branch?.code ?? "",
        address: branch?.address ?? null,
      }}
      initialShift={
        shiftResult.data
          ? {
              id: shiftResult.data.id,
              branch_id: shiftResult.data.branch_id,
              cashier_id: shiftResult.data.cashier_id,
              opened_at: shiftResult.data.opened_at,
              starting_cash: Number(shiftResult.data.starting_cash),
              status: shiftResult.data.status,
            }
          : null
      }
      initialCatalog={catalogResult.ok ? catalogResult.data : []}
      initialOtherBranches={otherBranchesResult.ok ? otherBranchesResult.data : []}
      initialRecentSales={recentResult.ok ? recentResult.data : []}
      loadError={loadError}
    />
  );
}
