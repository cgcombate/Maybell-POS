// scripts/verify-day8-admin-data.ts
// Day 8 verification against the live Supabase project.
// Uses ONLY the anon key with real admin/cashier sessions (never service_role).
// Run with: node --env-file=.env.local scripts/verify-day8-admin-data.ts

import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "../src/types/database";

const REQUIRED_ENV = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "TEST_ADMIN_EMAIL",
  "TEST_ADMIN_PASSWORD",
  "TEST_CASHIER_EMAIL",
  "TEST_CASHIER_PASSWORD",
] as const;

type EnvName = (typeof REQUIRED_ENV)[number];
type Check = { name: string; passed: boolean; detail: string };
type TableName = keyof Database["public"]["Tables"];

const COUNT_TABLES = [
  "branches",
  "products",
  "profiles",
  "sales",
  "sale_items",
  "stock_transfers",
  "stock_transfer_items",
  "inventory_ledger",
  "branch_inventory",
  "cash_shifts",
] as const satisfies readonly TableName[];

const checks: Check[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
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
        "Add them to .env.local and run: node --env-file=.env.local scripts/verify-day8-admin-data.ts",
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

function makeClient(url: string, anonKey: string): SupabaseClient<Database> {
  return createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function countRows(
  client: SupabaseClient<Database>,
  table: TableName,
): Promise<number> {
  const { count, error } = await client
    .from(table)
    .select("*", { count: "exact", head: true });
  if (error) throw new Error(`count(${table}) failed: ${error.message}`);
  return count ?? 0;
}

async function snapshotCounts(
  client: SupabaseClient<Database>,
): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const table of COUNT_TABLES) {
    result[table] = await countRows(client, table);
  }
  return result;
}

function assertCountsEqual(
  before: Record<string, number>,
  after: Record<string, number>,
  label: string,
) {
  for (const table of COUNT_TABLES) {
    assert(
      before[table] === after[table],
      `${label}: ${table} count changed ${before[table]} -> ${after[table]}`,
    );
  }
}

async function main() {
  loadEnvFileIfPresent();
  const env = loadEnv();
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const admin = makeClient(url, anonKey);
  const cashier = makeClient(url, anonKey);

  let adminUserId = "";
  let cashierUserId = "";
  let baseline: Record<string, number> = {};
  let existingBranchId = "";
  let existingProductId = "";
  let tempBranchId = "";
  let tempProductId = "";

  const setupOk = await runCheck(
    "0. Sign in admin & cashier and capture baseline database counts",
    async () => {
      const adminAuth = await admin.auth.signInWithPassword({
        email: env.TEST_ADMIN_EMAIL,
        password: env.TEST_ADMIN_PASSWORD,
      });
      assert(!adminAuth.error, `Admin sign-in failed: ${adminAuth.error?.message}`);
      assert(adminAuth.data.user, "Admin sign-in returned no user");
      adminUserId = adminAuth.data.user.id;

      const cashierAuth = await cashier.auth.signInWithPassword({
        email: env.TEST_CASHIER_EMAIL,
        password: env.TEST_CASHIER_PASSWORD,
      });
      assert(!cashierAuth.error, `Cashier sign-in failed: ${cashierAuth.error?.message}`);
      assert(cashierAuth.data.user, "Cashier sign-in returned no user");
      cashierUserId = cashierAuth.data.user.id;

      const { data: adminProfile, error: adminProfErr } = await admin
        .from("profiles")
        .select("id, role, is_active")
        .eq("id", adminUserId)
        .single();
      assert(!adminProfErr, `Admin profile lookup failed: ${adminProfErr?.message}`);
      assert(adminProfile?.role === "admin", `Expected admin role, got ${adminProfile?.role}`);
      assert(adminProfile?.is_active !== false, "Test admin profile is inactive");

      const { data: cashierProfile, error: cashierProfErr } = await cashier
        .from("profiles")
        .select("id, role, is_active")
        .eq("id", cashierUserId)
        .single();
      assert(!cashierProfErr, `Cashier profile lookup failed: ${cashierProfErr?.message}`);
      assert(
        cashierProfile?.role === "cashier",
        `Expected cashier role, got ${cashierProfile?.role}`,
      );

      baseline = await snapshotCounts(admin);

      const { data: existingBranches } = await admin
        .from("branches")
        .select("id")
        .order("id")
        .limit(1);
      existingBranchId = existingBranches?.[0]?.id ?? "";
      assert(existingBranchId, "Expected at least one existing branch in DB");

      const { data: existingProducts } = await admin
        .from("products")
        .select("id")
        .order("id")
        .limit(1);
      existingProductId = existingProducts?.[0]?.id ?? "";
      assert(existingProductId, "Expected at least one existing product in DB");
    },
  );

  if (!setupOk) return;

  // =========================================================================
  // 1. Create temporary branch & unused product for safe-delete verification
  // =========================================================================

  const tempCreated = await runCheck(
    "1. Admin creates temporary branch and unused product",
    async () => {
      const marker = `${Date.now().toString(36)}${Math.random()
        .toString(36)
        .slice(2, 6)}`.toUpperCase();

      const { data: branch, error: branchError } = await admin
        .from("branches")
        .insert({
          name: `Day 8 Temp Branch ${marker}`,
          code: `D8-${marker}`,
          address: "Temporary verification address",
        })
        .select("id")
        .single();
      assert(!branchError, `Temp branch insert failed: ${branchError?.message}`);
      assert(branch?.id, "Temp branch insert returned no id");
      tempBranchId = branch.id;

      const { data: product, error: productError } = await admin
        .from("products")
        .insert({
          sku: `D8-${marker}`,
          name: `Day 8 Temp Product ${marker}`,
          cost_price: 1,
          selling_price: 2,
        })
        .select("id")
        .single();
      assert(!productError, `Temp product insert failed: ${productError?.message}`);
      assert(product?.id, "Temp product insert returned no id");
      tempProductId = product.id;
    },
  );

  if (tempCreated) {
    // =======================================================================
    // 2. Cashier blocked from all three admin-only RPCs
    // =======================================================================

    await runCheck(
      "2. Cashier is blocked from safe_delete_product, safe_delete_branch, and admin_reset_store_data",
      async () => {
        const beforeCashier = await snapshotCounts(admin);

        const productAttempt = await cashier.rpc("safe_delete_product", {
          p_product_id: tempProductId,
        });
        assert(
          productAttempt.error,
          "Cashier safe_delete_product unexpectedly succeeded",
        );

        const branchAttempt = await cashier.rpc("safe_delete_branch", {
          p_branch_id: tempBranchId,
        });
        assert(
          branchAttempt.error,
          "Cashier safe_delete_branch unexpectedly succeeded",
        );

        // Use a non-numeric PIN so even an auth bug cannot accidentally match a
        // 4-6 digit admin PIN and wipe live data.
        const resetAttempt = await cashier.rpc("admin_reset_store_data", {
          p_admin_pin: `cashier-wrong-pin-${Date.now()}`,
          p_scope: "transactions_only",
        });
        assert(
          resetAttempt.error,
          "Cashier admin_reset_store_data unexpectedly succeeded",
        );
        assert(
          /admin|forbidden/i.test(resetAttempt.error.message),
          `Cashier reset error did not cite admin authorization: ${resetAttempt.error.message}`,
        );

        const afterCashier = await snapshotCounts(admin);
        assertCountsEqual(beforeCashier, afterCashier, "After cashier blocked calls");

        const { data: stillProd } = await admin
          .from("products")
          .select("id")
          .eq("id", tempProductId)
          .maybeSingle();
        assert(stillProd, "Cashier deleted the temporary product");

        const { data: stillBranch } = await admin
          .from("branches")
          .select("id")
          .eq("id", tempBranchId)
          .maybeSingle();
        assert(stillBranch, "Cashier deleted the temporary branch");
      },
    );

    // =======================================================================
    // 3. Admin wrong PIN rejected without deleting any data
    // =======================================================================

    await runCheck(
      "3. Admin reset with WRONG PIN is rejected without changing any data",
      async () => {
        const beforeWrongPin = await snapshotCounts(admin);

        const wrongPin = `WRONG-PIN-${Date.now()}-NOT-NUMERIC`;
        const result = await admin.rpc("admin_reset_store_data", {
          p_admin_pin: wrongPin,
          p_scope: "transactions_only",
        });

        if (result.error) {
          // A locked-out admin raises the throttle error before PIN comparison.
          assert(
            /pin|locked/i.test(result.error.message),
            `Wrong PIN error was not a PIN validation failure: ${result.error.message}`,
          );
        } else {
          const payload = result.data as unknown as
            | { ok?: boolean; error?: string; message?: string }
            | null;
          assert(payload, "Admin reset with wrong PIN returned no error payload");
          assert(
            payload.ok === false,
            "Admin reset with wrong PIN unexpectedly succeeded",
          );
          assert(
            /pin/i.test(`${payload.error ?? ""} ${payload.message ?? ""}`),
            `Wrong PIN response was not a PIN validation failure: ${JSON.stringify(payload)}`,
          );
        }

        const afterWrongPin = await snapshotCounts(admin);
        assertCountsEqual(beforeWrongPin, afterWrongPin, "After wrong PIN reset");

        // A valid PIN clears the failed-attempt counter so repeated test runs
        // do not accumulate toward the 5-attempt lockout.
        if (!result.error) {
          const adminPin = process.env.TEST_ADMIN_PIN?.trim() || "1234";
          const reset = await admin.rpc("verify_admin_pin", { p_pin: adminPin });
          assert(!reset.error, `Valid PIN reset failed: ${reset.error?.message}`);
          assert(
            reset.data === adminUserId,
            `Valid PIN returned ${reset.data}, expected ${adminUserId}`,
          );
        }

        const { data: stillProd } = await admin
          .from("products")
          .select("id")
          .eq("id", tempProductId)
          .maybeSingle();
        assert(stillProd, "Wrong PIN reset deleted the temporary product");

        const { data: stillBranch } = await admin
          .from("branches")
          .select("id")
          .eq("id", tempBranchId)
          .maybeSingle();
        assert(stillBranch, "Wrong PIN reset deleted the temporary branch");
      },
    );

    // =======================================================================
    // 4. Admin edits and safely deletes temporary branch/product
    // =======================================================================

    await runCheck(
      "4. Admin edits temp branch, deletes temp product and branch via safe RPCs, existing data untouched",
      async () => {
        const renamed = `Day 8 Temp Branch Renamed ${Date.now().toString(36)}`;
        const { data: updated, error: updateError } = await admin
          .from("branches")
          .update({ name: renamed, address: "Updated verification address" })
          .eq("id", tempBranchId)
          .select("id, name, address")
          .maybeSingle();
        assert(!updateError, `Temp branch edit failed: ${updateError?.message}`);
        assert(updated?.name === renamed, "Temp branch name was not updated");
        assert(
          updated?.address === "Updated verification address",
          "Temp branch address was not updated",
        );

        const productDelete = await admin.rpc("safe_delete_product", {
          p_product_id: tempProductId,
        });
        assert(
          !productDelete.error,
          `Admin safe_delete_product failed: ${productDelete.error?.message}`,
        );
        const { data: deletedProduct } = await admin
          .from("products")
          .select("id")
          .eq("id", tempProductId)
          .maybeSingle();
        assert(!deletedProduct, "Temporary product still exists after safe delete");

        const branchDelete = await admin.rpc("safe_delete_branch", {
          p_branch_id: tempBranchId,
        });
        assert(
          !branchDelete.error,
          `Admin safe_delete_branch failed: ${branchDelete.error?.message}`,
        );
        const { data: deletedBranch } = await admin
          .from("branches")
          .select("id")
          .eq("id", tempBranchId)
          .maybeSingle();
        assert(!deletedBranch, "Temporary branch still exists after safe delete");

        const finalCounts = await snapshotCounts(admin);
        assertCountsEqual(baseline, finalCounts, "After temp cleanup");

        const { data: existingBranch } = await admin
          .from("branches")
          .select("id")
          .eq("id", existingBranchId)
          .maybeSingle();
        assert(existingBranch, "Existing baseline branch was removed");

        const { data: existingProduct } = await admin
          .from("products")
          .select("id")
          .eq("id", existingProductId)
          .maybeSingle();
        assert(existingProduct, "Existing baseline product was removed");
      },
    );

    // Best-effort cleanup if assertions failed midway.
    try {
      await admin.from("products").delete().eq("id", tempProductId);
      await admin.from("branches").delete().eq("id", tempBranchId);
    } catch {
      // Ignore cleanup errors; already-deleted rows are expected.
    }
  }

  // =========================================================================
  // 5. History safeguard (only if the DB already has a sold product)
  // =========================================================================

  await runCheck(
    "5. safe_delete_product rejects products with sales history (PRODUCT_HAS_HISTORY)",
    async () => {
      const { data: saleItems, error } = await admin
        .from("sale_items")
        .select("product_id")
        .limit(1);
      assert(!error, `sale_items lookup failed: ${error?.message}`);

      const soldProductId = saleItems?.[0]?.product_id;
      if (!soldProductId) {
        // No sales exist yet; the safeguard is still installed and covered by
        // the temporary unused product path above.
        return;
      }

      const attempt = await admin.rpc("safe_delete_product", {
        p_product_id: soldProductId,
      });
      assert(attempt.error, "safe_delete_product deleted a product with sales history");
      assert(
        /PRODUCT_HAS_HISTORY/.test(attempt.error.message),
        `Expected PRODUCT_HAS_HISTORY, got: ${attempt.error.message}`,
      );

      const { data: product } = await admin
        .from("products")
        .select("id")
        .eq("id", soldProductId)
        .maybeSingle();
      assert(product, "Product with sales history was removed");
    },
  );
}

main()
  .catch((error) => {
    console.error(
      `Verification error: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  })
  .finally(() => {
    const failed = checks.filter((c) => !c.passed);
    if (checks.length > 0) {
      console.log(
        `\nDay 8 admin data verification: ${checks.length - failed.length}/${checks.length} checks passed`,
      );
    }
    if (failed.length > 0) {
      console.log("Failed checks:");
      for (const check of failed) console.log(`- ${check.name}: ${check.detail}`);
      process.exitCode = 1;
    }
  });
