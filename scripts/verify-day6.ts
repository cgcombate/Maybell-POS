// scripts/verify-day6.ts
// Day 6 verification against the live Supabase project.
// Uses ONLY the anon client with a real admin session (never service_role).
// Run with: node --env-file=.env.local scripts/verify-day6.ts

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "../src/types/database";

type ReportsModule = typeof import("../src/lib/queries/reports");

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
        "Add them to .env.local and run: node --env-file=.env.local scripts/verify-day6.ts",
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

async function main() {
  loadEnvFileIfPresent();
  const env = loadEnv();
  const admin = createClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  const reports = (await import(
    pathToFileURL(resolve(process.cwd(), "src/lib/queries/reports.ts")).href
  )) as ReportsModule;

  let adminUserId = "";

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
      .select("id, role, is_active")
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
  const branchList = branches ?? [];
  assert(branchList.length > 0, "No branches found");

  await runCheck(
    "2. Profiles query returns staff with role/branch assignments (admin RLS)",
    async () => {
      const { data, error } = await admin
        .from("profiles")
        .select("id, full_name, role, branch_id, is_active")
        .order("full_name");
      assert(!error, `profiles query failed: ${error?.message}`);

      const rows = data ?? [];
      assert(rows.length >= 2, `Expected at least 2 staff profiles, got ${rows.length}`);

      const adminRow = rows.find((row) => row.id === adminUserId);
      assert(adminRow, "Signed-in admin profile missing from users list");
      assert(adminRow.role === "admin", `Admin row role is ${adminRow.role}`);
      assert(adminRow.is_active !== false, "Admin row unexpectedly inactive");

      for (const row of rows) {
        assert(row.full_name.trim().length > 0, `Profile ${row.id} missing full_name`);
        assert(row.role === "admin" || row.role === "cashier", `Invalid role for ${row.id}`);
        if (row.branch_id) {
          assert(
            branchList.some((branch) => branch.id === row.branch_id),
            `Profile ${row.id} references unknown branch ${row.branch_id}`,
          );
        }
      }
    },
  );

  const rangeOptions = [
    { preset: "today" as const, label: "today" },
    { preset: "7d" as const, label: "7d" },
    { preset: "30d" as const, label: "30d" },
    { preset: "month" as const, label: "month" },
  ];

  await runCheck(
    "3. Sales report reconciles net revenue, void totals, payment breakdown, and shift audit",
    async () => {
      for (const branchId of [null, ...branchList.map((branch) => branch.id)]) {
        for (const rangeOpt of rangeOptions) {
          const label = `${rangeOpt.label}/${branchId ?? "all"}`;
          const data = await reports.fetchReportsData(admin, {
            branchId,
            view: "sales",
            reason: "all",
            preset: rangeOpt.preset,
          });

          assert(data.view === "sales", `${label}: wrong view`);
          assert(data.selectedBranchId === (branchId ?? null), `${label}: branch mismatch`);

          let salesQuery = admin
            .from("sales")
            .select("id, shift_id, total_amount, payment_method, status")
            .gte("created_at", data.range.start)
            .lte("created_at", data.range.end);
          if (branchId) salesQuery = salesQuery.eq("branch_id", branchId);
          const { data: salesRows, error: salesError } = await salesQuery;
          assert(!salesError, `${label}: sales query failed: ${salesError?.message}`);

          const completed = (salesRows ?? []).filter((row) => row.status === "completed");
          const voided = (salesRows ?? []).filter((row) => row.status === "voided");
          const expectedRevenue = round2(
            completed.reduce((sum, row) => sum + Number(row.total_amount), 0),
          );
          const expectedVoided = round2(
            voided.reduce((sum, row) => sum + Number(row.total_amount), 0),
          );

          assert(
            near(data.sales.netRevenue, expectedRevenue),
            `${label}: net revenue ${data.sales.netRevenue} != ${expectedRevenue}`,
          );
          assert(
            data.sales.completedCount === completed.length,
            `${label}: completed count ${data.sales.completedCount} != ${completed.length}`,
          );
          assert(
            near(data.sales.voidedTotal, expectedVoided),
            `${label}: voided total ${data.sales.voidedTotal} != ${expectedVoided}`,
          );
          assert(
            data.sales.voidedCount === voided.length,
            `${label}: voided count ${data.sales.voidedCount} != ${voided.length}`,
          );

          const paymentSum = round2(
            data.sales.paymentBreakdown.reduce((sum, row) => sum + row.total, 0),
          );
          assert(
            near(paymentSum, data.sales.netRevenue),
            `${label}: payment sum ${paymentSum} != ${data.sales.netRevenue}`,
          );

          for (const row of data.sales.paymentBreakdown) {
            const expected = round2(
              completed
                .filter((sale) => sale.payment_method === row.method)
                .reduce((sum, sale) => sum + Number(sale.total_amount), 0),
            );
            assert(
              near(row.total, expected),
              `${label}: ${row.method} total ${row.total} != ${expected}`,
            );
          }

          // Shift expected cash reconciliation (starting_float + completed cash sales on shift).
          let shiftsQuery = admin
            .from("cash_shifts")
            .select("id, branch_id, opened_at, closed_at, starting_cash, expected_cash, counted_cash")
            .lte("opened_at", data.range.end);
          if (branchId) shiftsQuery = shiftsQuery.eq("branch_id", branchId);
          const { data: shiftRows, error: shiftsError } = await shiftsQuery;
          assert(!shiftsError, `${label}: shifts query failed: ${shiftsError?.message}`);

          const inRangeShiftIds = new Set(
            (shiftRows ?? [])
              .filter(
                (shift) =>
                  (shift.opened_at ?? "") >= data.range.start ||
                  (shift.closed_at !== null && (shift.closed_at ?? "") >= data.range.start),
              )
              .map((shift) => shift.id),
          );

          for (const shift of data.sales.shifts) {
            assert(inRangeShiftIds.has(shift.id), `${label}: unexpected shift ${shift.id}`);
            const directCash = round2(
              completed
                .filter(
                  (sale) => sale.shift_id === shift.id && sale.payment_method === "cash",
                )
                .reduce((sum, sale) => sum + Number(sale.total_amount), 0),
            );
            const source = (shiftRows ?? []).find((row) => row.id === shift.id);
            assert(source, `${label}: missing source shift ${shift.id}`);
            const expectedCash =
              source.expected_cash !== null
                ? round2(Number(source.expected_cash))
                : round2(Number(source.starting_cash) + directCash);

            assert(
              near(shift.expectedCash, expectedCash),
              `${label}: shift ${shift.id} expected cash ${shift.expectedCash} != ${expectedCash}`,
            );

            if (shift.countedCash === null) {
              assert(shift.variance === null, `${label}: open shift variance should be null`);
            } else {
              assert(
                near(shift.variance ?? 0, round2(shift.countedCash - shift.expectedCash)),
                `${label}: shift ${shift.id} variance mismatch`,
              );
            }
          }
        }
      }
    },
  );

  await runCheck("4. Inventory valuation reconciles against branch_inventory x products", async () => {
    const { data: products, error: productsError } = await admin
      .from("products")
      .select("id, cost_price, selling_price, is_active");
    assert(!productsError, `products query failed: ${productsError?.message}`);
    const productMap = new Map((products ?? []).map((product) => [product.id, product]));

    for (const branchId of [null, ...branchList.map((branch) => branch.id)]) {
      const data = await reports.fetchReportsData(admin, {
        branchId,
        view: "valuation",
        reason: "all",
        preset: "7d",
      });

      let invQuery = admin
        .from("branch_inventory")
        .select("branch_id, product_id, quantity");
      if (branchId) invQuery = invQuery.eq("branch_id", branchId);
      const { data: inventory, error: invError } = await invQuery;
      assert(!invError, `inventory query failed: ${invError?.message}`);

      const expectedByBranch = new Map<
        string,
        { skuCount: number; units: number; cost: number; retail: number }
      >();
      for (const row of inventory ?? []) {
        const qty = Number(row.quantity ?? 0);
        if (qty <= 0) continue;
        const product = productMap.get(row.product_id);
        if (!product || product.is_active === false) continue;
        const entry = expectedByBranch.get(row.branch_id) ?? {
          skuCount: 0,
          units: 0,
          cost: 0,
          retail: 0,
        };
        entry.skuCount += 1;
        entry.units += qty;
        entry.cost += qty * Number(product.cost_price);
        entry.retail += qty * Number(product.selling_price);
        expectedByBranch.set(row.branch_id, entry);
      }

      const visibleBranches = branchList.filter((branch) => !branchId || branch.id === branchId);
      assert(
        data.valuation.rows.length === visibleBranches.length,
        `valuation row count mismatch for ${branchId ?? "all"}`,
      );

      let totalSku = 0;
      let totalUnits = 0;
      let totalCost = 0;
      let totalRetail = 0;
      for (const row of data.valuation.rows) {
        const expected = expectedByBranch.get(row.branchId) ?? {
          skuCount: 0,
          units: 0,
          cost: 0,
          retail: 0,
        };
        assert(row.skuCount === expected.skuCount, `${row.branchCode} sku count mismatch`);
        assert(row.totalUnits === expected.units, `${row.branchCode} units mismatch`);
        assert(near(row.costValue, round2(expected.cost)), `${row.branchCode} cost mismatch`);
        assert(near(row.retailValue, round2(expected.retail)), `${row.branchCode} retail mismatch`);
        assert(
          near(row.margin, round2(expected.retail - expected.cost)),
          `${row.branchCode} margin mismatch`,
        );
        totalSku += row.skuCount;
        totalUnits += row.totalUnits;
        totalCost += row.costValue;
        totalRetail += row.retailValue;
      }

      assert(data.valuation.totals.skuCount === totalSku, "valuation total sku mismatch");
      assert(data.valuation.totals.totalUnits === totalUnits, "valuation total units mismatch");
      assert(near(data.valuation.totals.costValue, round2(totalCost)), "valuation total cost mismatch");
      assert(
        near(data.valuation.totals.retailValue, round2(totalRetail)),
        "valuation total retail mismatch",
      );
    }
  });

  await runCheck("5. Inventory ledger audit filters reconcile against ledger rows", async () => {
    const reasonFilters: ReportsModule["LEDGER_REASON_FILTERS"] = [
      "all",
      "sale",
      "void",
      "adjustment",
      "transfer_out",
      "transfer_in",
    ];
    const reasonMap: Record<string, readonly string[] | null> = {
      all: null,
      sale: ["sale"],
      void: ["void"],
      adjustment: ["adjustment", "initial"],
      transfer_out: ["transfer_out"],
      transfer_in: ["transfer_in"],
    };

    const branchId = null;
    for (const reason of reasonFilters) {
      const data = await reports.fetchReportsData(admin, {
        branchId,
        view: "ledger",
        reason,
        preset: "30d",
      });

      let query = admin
        .from("inventory_ledger")
        .select("id, reason, delta, balance_after")
        .gte("created_at", data.range.start)
        .lte("created_at", data.range.end)
        .order("created_at", { ascending: false })
        .limit(1000);
      const reasons = reasonMap[reason];
      if (reasons) query = query.in("reason", [...reasons] as ("sale" | "void" | "transfer_out" | "transfer_in" | "adjustment" | "initial")[]);
      const { data: rows, error } = await query;
      assert(!error, `ledger query failed for ${reason}: ${error?.message}`);

      const expected = rows ?? [];
      assert(
        data.ledger.length === expected.length,
        `${reason}: row count ${data.ledger.length} != ${expected.length}`,
      );

      for (let index = 0; index < expected.length; index += 1) {
        const actual = data.ledger[index];
        const source = expected[index];
        assert(actual.id === source.id, `${reason}: row ${index} id mismatch`);
        assert(actual.delta === Number(source.delta), `${reason}: row ${index} delta mismatch`);
        assert(
          actual.balanceAfter === Number(source.balance_after),
          `${reason}: row ${index} balance mismatch`,
        );
        if (reason === "adjustment") {
          assert(
            actual.reason === "adjustment" || actual.reason === "initial",
            `${reason}: unexpected reason ${actual.reason}`,
          );
        } else if (reason !== "all") {
          assert(actual.reason === reason, `${reason}: unexpected reason ${actual.reason}`);
        }
      }
    }
  });
}

main()
  .catch((error) => {
    console.error(
      `Verification error: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  })
  .finally(() => {
    const failed = checks.filter((check) => !check.passed);
    if (checks.length > 0) {
      console.log(
        `\nDay 6 verification: ${checks.length - failed.length}/${checks.length} checks passed`,
      );
    }
    if (failed.length > 0) {
      console.log("Failed checks:");
      for (const check of failed) console.log(`- ${check.name}: ${check.detail}`);
      process.exitCode = 1;
    }
  });
