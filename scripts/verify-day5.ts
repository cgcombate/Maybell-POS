// scripts/verify-day5.ts
// Day 5 verification against the live Supabase project.
// Uses ONLY the anon client with a real admin session (never service_role).
// Run with: node --env-file=.env.local scripts/verify-day5.ts

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "../src/types/database";

type DashboardModule = typeof import("../src/lib/queries/dashboard");
type DashboardRange = DashboardModule["DASHBOARD_RANGES"][number];
type DashboardData = Awaited<ReturnType<DashboardModule["fetchDashboardData"]>>;

const REQUIRED_ENV = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "TEST_ADMIN_EMAIL",
  "TEST_ADMIN_PASSWORD",
] as const;

type EnvName = (typeof REQUIRED_ENV)[number];
type Check = { name: string; passed: boolean; detail: string };

const checks: Check[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function near(left: number, right: number, tolerance = 0.011): boolean {
  return Math.abs(left - right) <= tolerance;
}

function loadEnvFileIfPresent() {
  const envPath = resolve(process.cwd(), ".env.local");
  if (!existsSync(envPath)) return;
  const loader = (process as unknown as { loadEnvFile?: (path: string) => void })
    .loadEnvFile;
  if (!loader) return;
  try {
    loader.call(process, envPath);
  } catch {
    // Missing/invalid file is reported by loadEnv() below.
  }
}

function loadEnv(): Record<EnvName, string> {
  const missing = REQUIRED_ENV.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}. ` +
        "Add them to .env.local and run: node --env-file=.env.local scripts/verify-day5.ts",
    );
  }

  return Object.fromEntries(
    REQUIRED_ENV.map((name) => [name, process.env[name]!.trim()]),
  ) as Record<EnvName, string>;
}

async function runCheck(name: string, fn: () => Promise<void>): Promise<boolean> {
  try {
    await fn();
    checks.push({ name, passed: true, detail: "" });
    console.log(`[PASS] ${name}`);
    return true;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    checks.push({ name, passed: false, detail });
    console.log(`[FAIL] ${name} — ${detail}`);
    return false;
  }
}

async function sumCompletedRevenue(
  client: SupabaseClient<Database>,
  start: string,
  end: string,
  branchId: string | null,
): Promise<number> {
  let query = client
    .from("sales")
    .select("total_amount")
    .eq("status", "completed")
    .gte("created_at", start)
    .lte("created_at", end);
  if (branchId) query = query.eq("branch_id", branchId);

  const { data, error } = await query;
  assert(!error, `Direct completed revenue query failed: ${error?.message}`);
  return round2((data ?? []).reduce((sum, row) => sum + Number(row.total_amount), 0));
}

function rangeSpan(range: DashboardRange): number {
  return range === "today" ? 1 : range === "7d" ? 7 : 30;
}

function assertTrendShape(data: DashboardData, label: string) {
  const expectedDays = rangeSpan(data.range.range);
  assert(
    data.dailyTrend.length === expectedDays,
    `${label}: expected ${expectedDays} daily points, got ${data.dailyTrend.length}`,
  );
  assert(
    data.dailyTrend[0]?.date === data.range.days[0],
    `${label}: daily trend first date mismatch`,
  );
  assert(
    data.dailyTrend[data.dailyTrend.length - 1]?.date ===
      data.range.days[data.range.days.length - 1],
    `${label}: daily trend last date mismatch`,
  );

  const dates = new Set(data.dailyTrend.map((point) => point.date));
  assert(dates.size === expectedDays, `${label}: daily trend has duplicate dates`);

  for (let index = 1; index < data.dailyTrend.length; index += 1) {
    assert(
      data.dailyTrend[index].date > data.dailyTrend[index - 1].date,
      `${label}: daily trend dates are not ascending`,
    );
  }

  const trendRevenue = round2(
    data.dailyTrend.reduce((sum, point) => sum + point.revenue, 0),
  );
  const trendTransactions = data.dailyTrend.reduce(
    (sum, point) => sum + point.transactions,
    0,
  );
  assert(
    near(trendRevenue, data.kpis.netRevenue),
    `${label}: trend revenue ${trendRevenue} != net revenue ${data.kpis.netRevenue}`,
  );
  assert(
    trendTransactions === data.kpis.completedTransactions,
    `${label}: trend transactions ${trendTransactions} != KPI ${data.kpis.completedTransactions}`,
  );
}

async function main() {
  loadEnvFileIfPresent();
  const env = loadEnv();
  const admin = createClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  const dashboard = (await import(
    pathToFileURL(resolve(process.cwd(), "src/lib/queries/dashboard.ts")).href
  )) as DashboardModule;

  let adminUserId = "";
  const adminPin = process.env.TEST_ADMIN_PIN?.trim() || "1234";

  const signInOk = await runCheck("1. Admin sign-in via anon client", async () => {
    const { data, error } = await admin.auth.signInWithPassword({
      email: env.TEST_ADMIN_EMAIL,
      password: env.TEST_ADMIN_PASSWORD,
    });
    assert(!error, `Admin sign-in failed: ${error?.message}`);
    assert(data.user, "Admin sign-in returned no user");
    adminUserId = data.user.id;

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("role, is_active")
      .eq("id", adminUserId)
      .single();
    assert(!profileError, `Profile query failed: ${profileError?.message}`);
    assert(profile?.role === "admin", `Expected admin role, got ${profile?.role}`);
    assert(profile?.is_active !== false, "Test admin profile is inactive");
  });
  if (!signInOk || !adminUserId) return;

  const { data: branches, error: branchesError } = await admin
    .from("branches")
    .select("id, name, code")
    .order("name");
  assert(!branchesError, `Branch lookup failed: ${branchesError?.message}`);
  assert((branches ?? []).length > 0, "No branches found");

  const branchList = branches ?? [];

  await runCheck(
    "2. Dashboard queries run across all branches + each branch and today/7d/30d",
    async () => {
      const ranges: DashboardRange[] = ["today", "7d", "30d"];
      const branchFilters: Array<string | null> = [
        null,
        ...branchList.map((branch) => branch.id),
      ];

      for (const range of ranges) {
        const bounds = dashboard.resolveDashboardRange(range);
        for (const branchId of branchFilters) {
          const label = `${range}/${branchId ?? "all"}`;
          const data = await dashboard.fetchDashboardData(admin, { branchId, range });

          assert(
            data.range.range === range,
            `${label}: range mismatch (${data.range.range})`,
          );
          assertTrendShape(data, label);

          if (branchId) {
            assert(
              data.selectedBranchId === branchId,
              `${label}: selected branch was not applied`,
            );
            assert(
              data.lowStockAlerts.every((alert) => alert.branchId === branchId),
              `${label}: low-stock alerts include other branches`,
            );
            assert(
              data.recentTransactions.every((sale) =>
                branchList.some(
                  (branch) =>
                    branch.id === branchId && branch.name === sale.branchName,
                ),
              ),
              `${label}: recent transactions include other branches`,
            );
          } else {
            assert(
              data.selectedBranchId === null,
              `${label}: expected all-branches selection`,
            );
          }

          const directRevenue = await sumCompletedRevenue(
            admin,
            bounds.start,
            bounds.end,
            branchId,
          );
          assert(
            near(data.kpis.netRevenue, directRevenue),
            `${label}: net revenue ${data.kpis.netRevenue} != direct completed sum ${directRevenue}`,
          );

          assert(
            data.paymentBreakdown.length === 4,
            `${label}: expected 4 payment methods`,
          );
          const paymentSum = round2(
            data.paymentBreakdown.reduce((sum, row) => sum + row.total, 0),
          );
          assert(
            near(paymentSum, data.kpis.netRevenue),
            `${label}: payment totals ${paymentSum} != net revenue ${data.kpis.netRevenue}`,
          );

          if (!branchId) {
            const branchSum = round2(
              data.branchPerformance.reduce((sum, row) => sum + row.revenue, 0),
            );
            assert(
              near(branchSum, data.kpis.netRevenue, 0.05),
              `${label}: branch totals ${branchSum} != net revenue ${data.kpis.netRevenue}`,
            );
          }

          if (data.kpis.completedTransactions > 0) {
            assert(
              near(
                data.kpis.averageTicket,
                round2(data.kpis.netRevenue / data.kpis.completedTransactions),
              ),
              `${label}: average ticket mismatch`,
            );
          } else {
            assert(data.kpis.averageTicket === 0, `${label}: average ticket should be 0`);
          }
        }
      }
    },
  );

  // -------------------------------------------------------------------------
  // Controlled sale -> void check (revenue exclusion)
  // -------------------------------------------------------------------------
  let candidateBranchId: string | null = null;
  let candidateProductId: string | null = null;

  await runCheck(
    "3. Completed sale increases net revenue; voided sale is excluded from revenue",
    async () => {
      const { data: products, error: productsError } = await admin
        .from("products")
        .select("id, sku, name, selling_price, is_active")
        .order("name");
      assert(!productsError, `Product lookup failed: ${productsError?.message}`);
      const activeProducts = (products ?? []).filter(
        (product) => product.is_active !== false,
      );
      assert(activeProducts.length > 0, "No active products found");

      const { data: inventory, error: inventoryError } = await admin
        .from("branch_inventory")
        .select("branch_id, product_id, quantity")
        .order("quantity", { ascending: false });
      assert(!inventoryError, `Inventory lookup failed: ${inventoryError?.message}`);
      const productMap = new Map(activeProducts.map((product) => [product.id, product]));

      let source = (inventory ?? []).find(
        (row) => row.quantity >= 1 && productMap.has(row.product_id),
      );

      if (!source) {
        const branch = branchList[0];
        const product = activeProducts[0];
        const { error } = await admin.rpc("adjust_stock", {
          p_branch_id: branch.id,
          p_product_id: product.id,
          p_delta: 5,
          p_reason: "verify-day5 setup",
          p_notes: "seed stock for void exclusion check",
        });
        assert(!error, `Setup adjust_stock failed: ${error?.message}`);
        source = { branch_id: branch.id, product_id: product.id, quantity: 5 };
      }

      const product = productMap.get(source.product_id);
      assert(product, "Selected product missing");
      const unitPrice = Number(product.selling_price);
      assert(unitPrice > 0, `Selected product ${product.sku} has no selling price`);

      candidateBranchId = source.branch_id;
      candidateProductId = product.id;

      const before = await dashboard.fetchDashboardData(admin, {
        branchId: candidateBranchId,
        range: "today",
      });

      const receiptNo = `V5-${Date.now().toString(36).toUpperCase()}-${Math.random()
        .toString(36)
        .slice(2, 6)
        .toUpperCase()}`;

      // Sales must attach to an open shift on the branch. Admins may operate a
      // branch's open shift, so open a temporary zero-float shift and close it
      // in the finally block.
      let tempShiftId: string | null = null;

      try {
        const { data: shiftRow, error: shiftError } = await admin
          .from("cash_shifts")
          .insert({
            branch_id: candidateBranchId,
            cashier_id: adminUserId,
            starting_cash: 0,
            status: "open",
          })
          .select("id")
          .single();
        assert(!shiftError, `Temporary shift insert failed: ${shiftError?.message}`);
        assert(shiftRow?.id, "Temporary shift insert returned no id");
        tempShiftId = shiftRow.id;

        const { data: saleId, error: saleError } = await admin.rpc("process_sale", {
          p_branch_id: candidateBranchId,
          p_cashier_id: adminUserId,
          p_shift_id: tempShiftId,
          p_receipt_no: receiptNo,
          p_payment_method: "cash",
          p_tax_amount: 0,
          p_discount_amount: 0,
          p_amount_tendered: unitPrice,
          p_items: [
            {
              product_id: candidateProductId,
              quantity: 1,
              unit_price: unitPrice,
            },
          ],
        });
        assert(!saleError, `process_sale failed: ${saleError?.message}`);
        assert(saleId, "process_sale returned no id");

        const afterSale = await dashboard.fetchDashboardData(admin, {
          branchId: candidateBranchId,
          range: "today",
        });
        assert(
          near(afterSale.kpis.netRevenue, before.kpis.netRevenue + unitPrice),
          `Net revenue did not increase by ${unitPrice}: before ${before.kpis.netRevenue}, after ${afterSale.kpis.netRevenue}`,
        );
        assert(
          afterSale.kpis.completedTransactions === before.kpis.completedTransactions + 1,
          `Completed transactions expected ${before.kpis.completedTransactions + 1}, got ${afterSale.kpis.completedTransactions}`,
        );
        assert(
          afterSale.kpis.voidedSales === before.kpis.voidedSales,
          "Voided count changed after a completed sale",
        );

        const { data: voidedId, error: voidError } = await admin.rpc("void_sale", {
          p_sale_id: saleId,
          p_reason: "verify-day5 void exclusion",
          p_approved_by: adminUserId,
          p_admin_pin: adminPin,
        });
        assert(!voidError, `void_sale failed: ${voidError?.message}`);
        assert(voidedId === saleId, `void_sale returned ${voidedId}, expected ${saleId}`);

        const afterVoid = await dashboard.fetchDashboardData(admin, {
          branchId: candidateBranchId,
          range: "today",
        });
        assert(
          near(afterVoid.kpis.netRevenue, before.kpis.netRevenue),
          `Voided sale still counted in revenue: before ${before.kpis.netRevenue}, after void ${afterVoid.kpis.netRevenue}`,
        );
        assert(
          afterVoid.kpis.completedTransactions === before.kpis.completedTransactions,
          `Completed transactions did not return to ${before.kpis.completedTransactions}: got ${afterVoid.kpis.completedTransactions}`,
        );
        assert(
          afterVoid.kpis.voidedSales === before.kpis.voidedSales + 1,
          `Voided count expected ${before.kpis.voidedSales + 1}, got ${afterVoid.kpis.voidedSales}`,
        );

        const voidedRow = afterVoid.recentTransactions.find(
          (sale) => sale.id === saleId,
        );
        assert(voidedRow, "Voided sale missing from recent transactions");
        assert(
          voidedRow.status === "voided",
          `Expected voided status badge data, got ${voidedRow.status}`,
        );
      } finally {
        if (tempShiftId) {
          await admin.rpc("close_cash_shift", {
            p_shift_id: tempShiftId,
            p_counted_cash: 0,
            p_notes: "verify-day5 temp shift cleanup",
          });
        }
      }
    },
  );

  // -------------------------------------------------------------------------
  // Low-stock boundary check (quantity <= min_stock flagged)
  // -------------------------------------------------------------------------
  await runCheck(
    "4. Low-stock detection flags quantity <= min_stock (Out vs Low) and sorts ascending",
    async () => {
      const { data: products, error: productsError } = await admin
        .from("products")
        .select("id, name, sku, min_stock_level, is_active");
      assert(!productsError, `Product lookup failed: ${productsError?.message}`);
      const productMap = new Map(
        (products ?? []).map((product) => [product.id, product]),
      );

      const { data: inventory, error: inventoryError } = await admin
        .from("branch_inventory")
        .select("branch_id, product_id, quantity");
      assert(!inventoryError, `Inventory lookup failed: ${inventoryError?.message}`);

      const verifyAgainstDirect = async (branchId: string | null) => {
        const rows = (inventory ?? []).filter(
          (row) => !branchId || row.branch_id === branchId,
        );
        const expected = rows
          .filter((row) => {
            const product = productMap.get(row.product_id);
            return (
              product &&
              product.is_active !== false &&
              Number(row.quantity) <= Number(product.min_stock_level)
            );
          })
          .map((row) => `${row.branch_id}:${row.product_id}`)
          .sort();

        const data = await dashboard.fetchDashboardData(admin, {
          branchId,
          range: "today",
        });
        const actual = data.lowStockAlerts
          .map((alert) => `${alert.branchId}:${alert.productId}`)
          .sort();

        assert(
          JSON.stringify(actual) === JSON.stringify(expected),
          `Low-stock set mismatch for ${branchId ?? "all"}: expected ${expected.length}, got ${actual.length}`,
        );
        assert(
          data.kpis.lowStockSkus === data.lowStockAlerts.length,
          "Low-stock KPI does not match alert rows",
        );

        for (let index = 0; index < data.lowStockAlerts.length; index += 1) {
          const alert = data.lowStockAlerts[index];
          assert(
            alert.quantity <= alert.minStock,
            `Alert ${alert.sku} qty ${alert.quantity} > min ${alert.minStock}`,
          );
          const expectedStatus = alert.quantity <= 0 ? "Out" : "Low";
          assert(
            alert.status === expectedStatus,
            `Alert ${alert.sku} expected ${expectedStatus}, got ${alert.status}`,
          );
          if (index > 0) {
            assert(
              data.lowStockAlerts[index - 1].quantity <= alert.quantity,
              "Low-stock alerts are not sorted by lowest stock first",
            );
          }
        }
      };

      await verifyAgainstDirect(null);
      for (const branch of branchList) {
        await verifyAgainstDirect(branch.id);
      }

      // Exercise the exact quantity == min_stock boundary via the RPC, then restore.
      const candidate = (inventory ?? []).find((row) => {
        const product = productMap.get(row.product_id);
        return (
          product &&
          product.is_active !== false &&
          Number(row.quantity) > Number(product.min_stock_level)
        );
      });

      if (!candidate) return;

      const product = productMap.get(candidate.product_id)!;
      const originalQuantity = Number(candidate.quantity);
      const minStock = Number(product.min_stock_level);
      const deltaToBoundary = minStock - originalQuantity;

      try {
        const { error: setError } = await admin.rpc("adjust_stock", {
          p_branch_id: candidate.branch_id,
          p_product_id: candidate.product_id,
          p_delta: deltaToBoundary,
          p_reason: "verify-day5 boundary test",
          p_notes: "set quantity equal to min_stock",
        });
        assert(!setError, `Boundary adjust_stock failed: ${setError?.message}`);

        const data = await dashboard.fetchDashboardData(admin, {
          branchId: candidate.branch_id,
          range: "today",
        });
        const alert = data.lowStockAlerts.find(
          (row) =>
            row.branchId === candidate.branch_id &&
            row.productId === candidate.product_id,
        );
        assert(
          alert,
          `quantity == min_stock (${minStock}) was not flagged for ${product.sku}`,
        );
        assert(
          alert.quantity === minStock,
          `Expected boundary quantity ${minStock}, got ${alert.quantity}`,
        );
        const expectedStatus = minStock <= 0 ? "Out" : "Low";
        assert(
          alert.status === expectedStatus,
          `Boundary status expected ${expectedStatus}, got ${alert.status}`,
        );
      } finally {
        const { error: restoreError } = await admin.rpc("adjust_stock", {
          p_branch_id: candidate.branch_id,
          p_product_id: candidate.product_id,
          p_delta: originalQuantity - minStock,
          p_reason: "verify-day5 restore",
          p_notes: "restore stock after boundary check",
        });
        assert(!restoreError, `Restore adjust_stock failed: ${restoreError?.message}`);
      }
    },
  );

  // -------------------------------------------------------------------------
  // Top products, transfers, recent transactions
  // -------------------------------------------------------------------------
  await runCheck(
    "5. Top products, open transfers and recent transactions are consistent",
    async () => {
      const data = await dashboard.fetchDashboardData(admin, {
        branchId: null,
        range: "30d",
      });
      const bounds = dashboard.resolveDashboardRange("30d");

      assert(data.topProducts.length <= 10, "Top products exceeds 10 rows");
      for (let index = 0; index < data.topProducts.length; index += 1) {
        const product = data.topProducts[index];
        assert(product.unitsSold > 0, `Top product ${product.sku} has no units`);
        assert(product.revenue >= 0, `Top product ${product.sku} has negative revenue`);
        if (index > 0) {
          assert(
            data.topProducts[index - 1].revenue >= product.revenue,
            "Top products are not sorted by revenue descending",
          );
        }
      }

      // Independently aggregate sale items for completed sales in 30d.
      const { data: completedSales, error: salesError } = await admin
        .from("sales")
        .select("id")
        .eq("status", "completed")
        .gte("created_at", bounds.start)
        .lte("created_at", bounds.end);
      assert(!salesError, `Completed sales lookup failed: ${salesError?.message}`);

      const completedIds = (completedSales ?? []).map((sale) => sale.id);
      const itemTotals = new Map<string, { units: number; revenue: number }>();
      for (let index = 0; index < completedIds.length; index += 200) {
        const chunk = completedIds.slice(index, index + 200);
        const { data: items, error: itemsError } = await admin
          .from("sale_items")
          .select("product_id, quantity, line_total")
          .in("sale_id", chunk);
        assert(!itemsError, `Sale items lookup failed: ${itemsError?.message}`);
        for (const item of items ?? []) {
          const entry = itemTotals.get(item.product_id) ?? { units: 0, revenue: 0 };
          entry.units += Number(item.quantity);
          entry.revenue += Number(item.line_total);
          itemTotals.set(item.product_id, entry);
        }
      }

      const expectedTop = [...itemTotals.entries()]
        .map(([productId, total]) => ({
          productId,
          units: total.units,
          revenue: round2(total.revenue),
        }))
        .sort(
          (left, right) =>
            right.revenue - left.revenue || right.units - left.units,
        )
        .slice(0, 10);

      assert(
        data.topProducts.length === expectedTop.length,
        `Top product count ${data.topProducts.length} != expected ${expectedTop.length}`,
      );
      for (let index = 0; index < expectedTop.length; index += 1) {
        const actual = data.topProducts[index];
        const expected = expectedTop[index];
        assert(
          actual.productId === expected.productId,
          `Top product #${index + 1} mismatch: ${actual.productId} != ${expected.productId}`,
        );
        assert(
          actual.unitsSold === expected.units,
          `Top product #${index + 1} units ${actual.unitsSold} != ${expected.units}`,
        );
        assert(
          near(actual.revenue, expected.revenue),
          `Top product #${index + 1} revenue ${actual.revenue} != ${expected.revenue}`,
        );
      }

      const { data: openTransfers, error: transfersError } = await admin
        .from("stock_transfers")
        .select("id")
        .in("status", ["pending", "in_transit"]);
      assert(!transfersError, `Open transfers lookup failed: ${transfersError?.message}`);
      assert(
        data.kpis.openTransfers === (openTransfers ?? []).length,
        `Open transfers KPI ${data.kpis.openTransfers} != ${(openTransfers ?? []).length}`,
      );

      assert(
        data.recentTransactions.length <= 10,
        "Recent transactions exceeds 10 rows",
      );
      for (let index = 1; index < data.recentTransactions.length; index += 1) {
        const previous = data.recentTransactions[index - 1].createdAt ?? "";
        const current = data.recentTransactions[index].createdAt ?? "";
        assert(
          previous >= current,
          "Recent transactions are not sorted newest first",
        );
      }
    },
  );
}

main()
  .catch((error) => {
    console.error(`Verification error: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  })
  .finally(() => {
    const failed = checks.filter((check) => !check.passed);
    if (checks.length > 0) {
      console.log(
        `\nDay 5 verification: ${checks.length - failed.length}/${checks.length} checks passed`,
      );
    }
    if (failed.length > 0) {
      console.log("Failed checks:");
      for (const check of failed) console.log(`- ${check.name}: ${check.detail}`);
      process.exitCode = 1;
    }
  });
