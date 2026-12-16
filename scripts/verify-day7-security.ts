// scripts/verify-day7-security.ts
// Day 7 database & RLS security audit against the live Supabase project.
// Uses ONLY the anon key with unauthenticated, cashier, and admin sessions (never service_role).
// Run with: node --env-file=.env.local scripts/verify-day7-security.ts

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
        "Add them to .env.local and run: node --env-file=.env.local scripts/verify-day7-security.ts",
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

async function main() {
  loadEnvFileIfPresent();
  const env = loadEnv();
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const anon = makeClient(url, anonKey);
  const admin = makeClient(url, anonKey);
  const cashier = makeClient(url, anonKey);

  let adminUserId = "";
  let cashierUserId = "";
  let cashierBranchId = "";
  let otherBranchId = "";
  let productId = "";
  let existingSaleId = "";
  let existingSaleItemId = "";
  let existingShiftId = "";
  let existingTransferId = "";
  let existingLedgerId = "";
  let existingInventory: { branch_id: string; product_id: string; quantity: number } | null =
    null;
  let unusedProductIdForInsert = "";

  const setupOk = await runCheck(
    "0. Sign in admin & cashier test users and gather baseline IDs",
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

      const { data: cashierProfile, error: cashierProfErr } = await cashier
        .from("profiles")
        .select("id, role, branch_id, is_active")
        .eq("id", cashierUserId)
        .single();
      assert(!cashierProfErr, `Cashier profile lookup failed: ${cashierProfErr?.message}`);
      assert(
        cashierProfile?.role === "cashier",
        `Expected cashier role, got ${cashierProfile?.role}`,
      );
      assert(cashierProfile?.branch_id, "Test cashier must have an assigned branch_id");
      cashierBranchId = cashierProfile.branch_id;

      const { data: branches } = await admin.from("branches").select("id").order("code");
      const other = (branches ?? []).find((b) => b.id !== cashierBranchId);
      assert(other, "Expected at least 2 branches in DB for cross-branch checks");
      otherBranchId = other.id;

      const { data: products } = await admin.from("products").select("id").limit(50);
      assert(products && products.length > 0, "Expected seeded products in DB");
      productId = products[0].id;

      const { data: invRows } = await admin
        .from("branch_inventory")
        .select("branch_id, product_id, quantity")
        .limit(50);
      assert(invRows && invRows.length > 0, "Expected branch_inventory rows in DB");
      existingInventory = invRows[0];

      const existingKeys = new Set(invRows.map((r) => `${r.branch_id}:${r.product_id}`));
      const freeProd = products.find((p) => !existingKeys.has(`${cashierBranchId}:${p.id}`));
      unusedProductIdForInsert = freeProd?.id ?? productId;

      const { data: sales } = await admin.from("sales").select("id").limit(1);
      existingSaleId = sales?.[0]?.id ?? "";

      const { data: saleItems } = await admin.from("sale_items").select("id").limit(1);
      existingSaleItemId = saleItems?.[0]?.id ?? "";

      const { data: shifts } = await admin.from("cash_shifts").select("id").limit(1);
      existingShiftId = shifts?.[0]?.id ?? "";

      const { data: transfers } = await admin.from("stock_transfers").select("id").limit(1);
      existingTransferId = transfers?.[0]?.id ?? "";

      const { data: ledger } = await admin.from("inventory_ledger").select("id").limit(1);
      existingLedgerId = ledger?.[0]?.id ?? "";
    },
  );

  if (!setupOk) return;

  // =========================================================================
  // 1. Anon lockdown (SELECT, INSERT, UPDATE, DELETE + RPCs)
  // =========================================================================

  await runCheck(
    "1. Anon lockdown: unauthenticated client cannot read protected tables",
    async () => {
      const protectedTables = [
        "sales",
        "sale_items",
        "branch_inventory",
        "cash_shifts",
        "stock_transfers",
        "inventory_ledger",
        "profiles",
      ] as const;

      for (const table of protectedTables) {
        const { data, error } = await anon.from(table).select("*").limit(5);
        if (!error) {
          assert(
            (data ?? []).length === 0,
            `Anon SELECT on ${table} returned ${data?.length} row(s); expected 0 rows or RLS error`,
          );
        }
      }
    },
  );

  await runCheck(
    "2. Anon lockdown: unauthenticated client cannot insert or update protected tables",
    async () => {
      const fakeId = "00000000-0000-0000-0000-000000000999";

      const insertAttempts: Array<{ table: string; op: Promise<{ error: unknown }> }> = [
        {
          table: "sales",
          op: Promise.resolve(
            anon.from("sales").insert({
              receipt_no: `ANON-${Date.now()}`,
              branch_id: cashierBranchId,
              cashier_id: cashierUserId,
              subtotal: 10,
              total_amount: 10,
            }),
          ),
        },
        {
          table: "sale_items",
          op: Promise.resolve(
            anon.from("sale_items").insert({
              sale_id: existingSaleId || fakeId,
              product_id: productId,
              quantity: 1,
              unit_price: 10,
              cost_price: 5,
              line_total: 10,
            }),
          ),
        },
        {
          table: "branch_inventory",
          op: Promise.resolve(
            anon.from("branch_inventory").insert({
              branch_id: cashierBranchId,
              product_id: unusedProductIdForInsert,
              quantity: 999,
            }),
          ),
        },
        {
          table: "cash_shifts",
          op: Promise.resolve(
            anon.from("cash_shifts").insert({
              branch_id: cashierBranchId,
              cashier_id: cashierUserId,
              starting_cash: 100,
            }),
          ),
        },
        {
          table: "stock_transfers",
          op: Promise.resolve(
            anon.from("stock_transfers").insert({
              reference_no: `ANON-TR-${Date.now()}`,
              from_branch_id: cashierBranchId,
              to_branch_id: otherBranchId,
            }),
          ),
        },
        {
          table: "inventory_ledger",
          op: Promise.resolve(
            anon.from("inventory_ledger").insert({
              branch_id: cashierBranchId,
              product_id: productId,
              delta: 10,
              balance_after: 10,
              reason: "adjustment",
            }),
          ),
        },
        {
          table: "profiles",
          op: Promise.resolve(
            anon.from("profiles").insert({
              id: fakeId,
              full_name: "Anon Intruder",
              role: "admin",
            }),
          ),
        },
      ];

      for (const attempt of insertAttempts) {
        const { error } = await attempt.op;
        assert(error, `Anon INSERT into ${attempt.table} unexpectedly succeeded`);
      }

      // Verify anon UPDATE against real rows cannot modify anything.
      if (existingInventory) {
        const { data, error } = await anon
          .from("branch_inventory")
          .update({ quantity: 99999 })
          .eq("branch_id", existingInventory.branch_id)
          .eq("product_id", existingInventory.product_id)
          .select("quantity");
        assert(
          error || (data ?? []).length === 0,
          "Anon UPDATE on branch_inventory unexpectedly modified rows",
        );
      }

      if (existingSaleId) {
        const { data, error } = await anon
          .from("sales")
          .update({ total_amount: 0 })
          .eq("id", existingSaleId)
          .select("id");
        assert(error || (data ?? []).length === 0, "Anon UPDATE on sales unexpectedly succeeded");
      }

      if (existingSaleItemId) {
        const { data, error } = await anon
          .from("sale_items")
          .update({ quantity: 99 })
          .eq("id", existingSaleItemId)
          .select("id");
        assert(
          error || (data ?? []).length === 0,
          "Anon UPDATE on sale_items unexpectedly succeeded",
        );
      }

      if (existingShiftId) {
        const { data, error } = await anon
          .from("cash_shifts")
          .update({ starting_cash: 99999 })
          .eq("id", existingShiftId)
          .select("id");
        assert(
          error || (data ?? []).length === 0,
          "Anon UPDATE on cash_shifts unexpectedly succeeded",
        );
      }

      if (existingTransferId) {
        const { data, error } = await anon
          .from("stock_transfers")
          .update({ notes: "anon-tamper" })
          .eq("id", existingTransferId)
          .select("id");
        assert(
          error || (data ?? []).length === 0,
          "Anon UPDATE on stock_transfers unexpectedly succeeded",
        );
      }

      if (existingLedgerId) {
        const { data, error } = await anon
          .from("inventory_ledger")
          .update({ delta: 999 })
          .eq("id", existingLedgerId)
          .select("id");
        assert(
          error || (data ?? []).length === 0,
          "Anon UPDATE on inventory_ledger unexpectedly succeeded",
        );
      }

      {
        const { data, error } = await anon
          .from("profiles")
          .update({ role: "admin" })
          .eq("id", cashierUserId)
          .select("id");
        assert(
          error || (data ?? []).length === 0,
          "Anon UPDATE on profiles unexpectedly succeeded",
        );
      }
    },
  );

  await runCheck(
    "3. Anon lockdown: unauthenticated client cannot execute privileged RPCs",
    async () => {
      const fakeId = "00000000-0000-0000-0000-000000000999";
      const rpcCalls: Array<{ name: string; res: Promise<{ error: unknown }> }> = [
        {
          name: "adjust_stock",
          res: Promise.resolve(
            anon.rpc("adjust_stock", {
              p_branch_id: cashierBranchId,
              p_product_id: productId,
              p_delta: 1,
              p_reason: "anon-test",
            }),
          ),
        },
        {
          name: "dispatch_transfer",
          res: Promise.resolve(
            anon.rpc("dispatch_transfer", {
              p_transfer_id: existingTransferId || fakeId,
              p_user_id: adminUserId,
            }),
          ),
        },
        {
          name: "receive_transfer",
          res: Promise.resolve(
            anon.rpc("receive_transfer", {
              p_transfer_id: existingTransferId || fakeId,
              p_user_id: adminUserId,
            }),
          ),
        },
        {
          name: "void_sale",
          res: Promise.resolve(
            anon.rpc("void_sale", {
              p_sale_id: existingSaleId || fakeId,
              p_reason: "anon-test",
              p_approved_by: adminUserId,
            }),
          ),
        },
        {
          name: "verify_admin_pin",
          res: Promise.resolve(anon.rpc("verify_admin_pin", { p_pin: "1234" })),
        },
        {
          name: "update_admin_pin",
          res: Promise.resolve(anon.rpc("update_admin_pin", { p_new_pin: "9999" })),
        },
      ];

      for (const call of rpcCalls) {
        const { error } = await call.res;
        assert(error, `Anon RPC ${call.name} unexpectedly succeeded`);
      }
    },
  );

  // =========================================================================
  // 2. Direct stock mutation block (both cashier AND admin blocked)
  // =========================================================================

  await runCheck(
    "4. Direct stock mutation block: neither cashier nor admin can INSERT/UPDATE branch_inventory",
    async () => {
      assert(existingInventory, "Missing baseline branch_inventory row");

      // Cashier direct INSERT
      const cashierInsert = await cashier.from("branch_inventory").insert({
        branch_id: otherBranchId,
        product_id: productId,
        quantity: 777,
      });
      assert(
        cashierInsert.error,
        "Cashier direct INSERT on branch_inventory unexpectedly succeeded",
      );

      // Cashier direct UPDATE
      const cashierUpdate = await cashier
        .from("branch_inventory")
        .update({ quantity: existingInventory.quantity + 50 })
        .eq("branch_id", existingInventory.branch_id)
        .eq("product_id", existingInventory.product_id)
        .select("quantity");
      assert(
        cashierUpdate.error || (cashierUpdate.data ?? []).length === 0,
        "Cashier direct UPDATE on branch_inventory unexpectedly succeeded",
      );

      // Admin direct INSERT
      let adminInsertBranch = cashierBranchId;
      let adminInsertProduct = unusedProductIdForInsert;
      if (adminInsertProduct === productId) {
        // Pick a branch/product pair not yet present if possible, otherwise test conflict/RLS.
        const { data: allInv } = await admin
          .from("branch_inventory")
          .select("branch_id, product_id");
        const invSet = new Set((allInv ?? []).map((r) => `${r.branch_id}:${r.product_id}`));
        const { data: allProds } = await admin.from("products").select("id");
        const { data: allBranches } = await admin.from("branches").select("id");
        for (const b of allBranches ?? []) {
          for (const p of allProds ?? []) {
            if (!invSet.has(`${b.id}:${p.id}`)) {
              adminInsertBranch = b.id;
              adminInsertProduct = p.id;
              break;
            }
          }
        }
      }

      const adminInsert = await admin.from("branch_inventory").insert({
        branch_id: adminInsertBranch,
        product_id: adminInsertProduct,
        quantity: 777,
      });
      if (!adminInsert.error) {
        // Best-effort cleanup if it leaked through before failing the assertion.
        await admin
          .from("branch_inventory")
          .delete()
          .eq("branch_id", adminInsertBranch)
          .eq("product_id", adminInsertProduct);
      }
      assert(
        adminInsert.error,
        "Admin direct INSERT on branch_inventory unexpectedly succeeded (RLS must block direct stock writes; use adjust_stock RPC)",
      );

      // Admin direct UPDATE
      const adminUpdate = await admin
        .from("branch_inventory")
        .update({ quantity: existingInventory.quantity + 50 })
        .eq("branch_id", existingInventory.branch_id)
        .eq("product_id", existingInventory.product_id)
        .select("quantity");

      if (!adminUpdate.error && (adminUpdate.data ?? []).length > 0) {
        // Restore original value if leaked before throwing.
        await admin
          .from("branch_inventory")
          .update({ quantity: existingInventory.quantity })
          .eq("branch_id", existingInventory.branch_id)
          .eq("product_id", existingInventory.product_id);
      }
      assert(
        adminUpdate.error || (adminUpdate.data ?? []).length === 0,
        "Admin direct UPDATE on branch_inventory unexpectedly succeeded (RLS must block direct stock writes; use adjust_stock RPC)",
      );
    },
  );

  // =========================================================================
  // 3. Cashier privilege boundaries
  // =========================================================================

  await runCheck(
    "5. Cashier privilege boundary: cannot call adjust_stock, dispatch_transfer, receive_transfer, or update_admin_pin",
    async () => {
      const fakeId = "00000000-0000-0000-0000-000000000999";

      const adj = await cashier.rpc("adjust_stock", {
        p_branch_id: cashierBranchId,
        p_product_id: productId,
        p_delta: 5,
        p_reason: "cashier-tamper",
      });
      assert(adj.error, "Cashier adjust_stock RPC unexpectedly succeeded");

      const disp = await cashier.rpc("dispatch_transfer", {
        p_transfer_id: existingTransferId || fakeId,
        p_user_id: cashierUserId,
      });
      assert(disp.error, "Cashier dispatch_transfer RPC unexpectedly succeeded");

      const recv = await cashier.rpc("receive_transfer", {
        p_transfer_id: existingTransferId || fakeId,
        p_user_id: cashierUserId,
      });
      assert(recv.error, "Cashier receive_transfer RPC unexpectedly succeeded");

      const updPin = await cashier.rpc("update_admin_pin", {
        p_new_pin: "9999",
      });
      assert(updPin.error, "Cashier update_admin_pin RPC unexpectedly succeeded");
    },
  );

  await runCheck(
    "6. Cashier privilege boundary: cannot void_sale without a valid admin approver",
    async () => {
      const targetSaleId = existingSaleId || "00000000-0000-0000-0000-000000000999";

      const selfApproved = await cashier.rpc("void_sale", {
        p_sale_id: targetSaleId,
        p_reason: "self-approve attempt",
        p_approved_by: cashierUserId,
      });
      assert(selfApproved.error, "Cashier void_sale with cashier approver unexpectedly succeeded");

      const fakeApproved = await cashier.rpc("void_sale", {
        p_sale_id: targetSaleId,
        p_reason: "fake-approve attempt",
        p_approved_by: "00000000-0000-0000-0000-000000000999",
      });
      assert(fakeApproved.error, "Cashier void_sale with bogus approver unexpectedly succeeded");

      const nullApproved = await cashier.rpc("void_sale", {
        p_sale_id: targetSaleId,
        p_reason: "null-approve attempt",
        p_approved_by: null as unknown as string,
      });
      assert(nullApproved.error, "Cashier void_sale with null approver unexpectedly succeeded");
    },
  );

  await runCheck(
    "7. Cashier privilege boundary: cannot insert/update products, branches, or profiles role",
    async () => {
      const marker = Date.now().toString(36).toUpperCase();

      // Products insert / update
      const prodInsert = await cashier.from("products").insert({
        sku: `CASHIER-${marker}`,
        name: "Unauthorized Product",
        cost_price: 10,
        selling_price: 20,
      });
      assert(prodInsert.error, "Cashier INSERT on products unexpectedly succeeded");

      const prodUpdate = await cashier
        .from("products")
        .update({ selling_price: 0.01 })
        .eq("id", productId)
        .select("id");
      assert(
        prodUpdate.error || (prodUpdate.data ?? []).length === 0,
        "Cashier UPDATE on products unexpectedly succeeded",
      );

      // Branches insert / update
      const branchInsert = await cashier.from("branches").insert({
        name: "Unauthorized Branch",
        code: `UNAUTH-${marker}`,
      });
      assert(branchInsert.error, "Cashier INSERT on branches unexpectedly succeeded");

      const branchUpdate = await cashier
        .from("branches")
        .update({ name: "Tampered Branch" })
        .eq("id", cashierBranchId)
        .select("id");
      assert(
        branchUpdate.error || (branchUpdate.data ?? []).length === 0,
        "Cashier UPDATE on branches unexpectedly succeeded",
      );

      // Profiles: cannot update another user's role or elevate own role
      const otherProfileUpdate = await cashier
        .from("profiles")
        .update({ role: "cashier" })
        .eq("id", adminUserId)
        .select("id");
      assert(
        otherProfileUpdate.error || (otherProfileUpdate.data ?? []).length === 0,
        "Cashier UPDATE on admin profile unexpectedly succeeded",
      );

      const selfElevate = await cashier
        .from("profiles")
        .update({ role: "admin" })
        .eq("id", cashierUserId)
        .select("id");
      assert(
        selfElevate.error || (selfElevate.data ?? []).length === 0,
        "Cashier self-elevation on profiles unexpectedly succeeded",
      );
    },
  );
}

main()
  .catch((error) => {
    console.error(
      `Security audit error: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  })
  .finally(() => {
    const failed = checks.filter((c) => !c.passed);
    if (checks.length > 0) {
      console.log(
        `\nDay 7 security audit: ${checks.length - failed.length}/${checks.length} checks passed`,
      );
    }
    if (failed.length > 0) {
      console.log("Failed checks:");
      for (const check of failed) console.log(`- ${check.name}: ${check.detail}`);
      process.exitCode = 1;
    }
  });
