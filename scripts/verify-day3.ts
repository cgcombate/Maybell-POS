// scripts/verify-day3.ts
// Day 3 verification against the live Supabase project (after 0003 migration).
// Uses ONLY the anon client with real user sessions (never service_role).
// Run with: node --env-file=.env.local scripts/verify-day3.ts

import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { createClient } from "@supabase/supabase-js";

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

type ProductRow = { id: string; sku: string; name: string; selling_price: number };
type InventoryRow = { product_id: string; quantity: number };

const checks: Check[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function loadEnvFileIfPresent() {
  const envPath = resolve(process.cwd(), ".env.local");
  if (!existsSync(envPath)) return;
  const loader = (process as unknown as { loadEnvFile?: (path: string) => void })
    .loadEnvFile;
  if (loader) {
    try {
      loader.call(process, envPath);
    } catch {
      // Missing/invalid file is reported by loadEnv() below.
    }
  }
}

function loadEnv(): Record<EnvName, string> {
  const missing = REQUIRED_ENV.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}. ` +
        "Add them to .env.local and run: node --env-file=.env.local scripts/verify-day3.ts",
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
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const admin = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const cashier = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let adminUserId = "";
  let cashierUserId = "";
  let branchId = "";
  let shiftId = "";
  let shiftStartingCash = 0;
  let product: ProductRow | null = null;
  let stockBefore = 0;
  let saleId = "";
  let saleTotal = 0;
  let saleReason = "";
  const quantitySold = 2;
  const adminPin = process.env.TEST_ADMIN_PIN?.trim() || "1234";
  const wrongAdminPin = adminPin === "000000" ? "000001" : "000000";

  const signInOk = await runCheck("1. Admin + cashier sign-in via anon clients", async () => {
    const adminAuth = await admin.auth.signInWithPassword({
      email: env.TEST_ADMIN_EMAIL,
      password: env.TEST_ADMIN_PASSWORD,
    });
    assert(!adminAuth.error, `Admin sign-in failed: ${adminAuth.error?.message}`);
    assert(adminAuth.data.user, "Admin sign-in returned no user");
    adminUserId = adminAuth.data.user.id;

    const { data: adminProfile, error: adminProfileError } = await admin
      .from("profiles")
      .select("id, role, is_active")
      .eq("id", adminUserId)
      .single();
    assert(!adminProfileError, `Admin profile query failed: ${adminProfileError?.message}`);
    assert(adminProfile?.role === "admin", `Expected admin role, got ${adminProfile?.role}`);
    assert(adminProfile?.is_active !== false, "Test admin profile is inactive");

    const cashierAuth = await cashier.auth.signInWithPassword({
      email: env.TEST_CASHIER_EMAIL,
      password: env.TEST_CASHIER_PASSWORD,
    });
    assert(!cashierAuth.error, `Cashier sign-in failed: ${cashierAuth.error?.message}`);
    assert(cashierAuth.data.user, "Cashier sign-in returned no user");
    cashierUserId = cashierAuth.data.user.id;

    const { data: cashierProfile, error: cashierProfileError } = await cashier
      .from("profiles")
      .select("id, role, branch_id, is_active")
      .eq("id", cashierUserId)
      .single();
    assert(
      !cashierProfileError,
      `Cashier profile query failed: ${cashierProfileError?.message}`,
    );
    assert(
      cashierProfile?.role === "cashier",
      `Expected cashier role, got ${cashierProfile?.role}`,
    );
    assert(cashierProfile?.branch_id, "Cashier has no assigned branch");
    branchId = cashierProfile.branch_id;
  });
  if (!signInOk || !branchId) return;

  const shiftOk = await runCheck("2. Cashier opens a cash shift", async () => {
    const { data: existing, error: existingError } = await cashier
      .from("cash_shifts")
      .select("id, starting_cash, status")
      .eq("cashier_id", cashierUserId)
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    assert(!existingError, `Open shift lookup failed: ${existingError?.message}`);

    if (existing) {
      shiftId = existing.id;
      shiftStartingCash = Number(existing.starting_cash);
      return;
    }

    shiftStartingCash = 500;
    const { data, error } = await cashier
      .from("cash_shifts")
      .insert({
        branch_id: branchId,
        cashier_id: cashierUserId,
        starting_cash: shiftStartingCash,
        status: "open",
      })
      .select("id")
      .single();

    assert(!error, `Opening shift failed: ${error?.message}`);
    assert(data?.id, "Shift insert returned no id");
    shiftId = data.id;
  });
  if (!shiftOk || !shiftId) return;

  const stockOk = await runCheck("3. Pick a stocked product + record baseline stock", async () => {
    const { data: inventory, error: inventoryError } = await cashier
      .from("branch_inventory")
      .select("product_id, quantity")
      .eq("branch_id", branchId)
      .gte("quantity", 10)
      .order("quantity", { ascending: false })
      .limit(10);
    assert(!inventoryError, `Inventory lookup failed: ${inventoryError?.message}`);
    assert(
      inventory && inventory.length > 0,
      "No product has at least 10 units at the cashier branch; restock via admin first",
    );

    const inventoryRows = inventory as InventoryRow[];
    const ids = inventoryRows.map((row) => row.product_id);
    const { data: products, error: productsError } = await cashier
      .from("products")
      .select("id, sku, name, selling_price")
      .in("id", ids)
      .eq("is_active", true);
    assert(!productsError, `Product lookup failed: ${productsError?.message}`);

    const productRows = (products ?? []) as ProductRow[];
    const chosen = inventoryRows.find((row) =>
      productRows.some((item) => item.id === row.product_id),
    );
    assert(chosen, "No active product found among stocked inventory rows");
    product = productRows.find((item) => item.id === chosen.product_id) ?? null;
    assert(product, "Stocked product row not found");
    stockBefore = chosen.quantity;
  });
  if (!stockOk || !product) return;
  const targetProduct: ProductRow = product;

  const saleOk = await runCheck("4. process_sale completes sale and deducts branch stock", async () => {
    const receiptNo = `VERIFY3-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const unitPrice = Number(targetProduct.selling_price);
    saleTotal = quantitySold * unitPrice;

    const { data, error } = await cashier.rpc("process_sale", {
      p_branch_id: branchId,
      p_cashier_id: cashierUserId,
      p_shift_id: shiftId,
      p_receipt_no: receiptNo,
      p_payment_method: "cash",
      p_tax_amount: 0,
      p_discount_amount: 0,
      p_amount_tendered: saleTotal,
      p_items: [
        {
          product_id: targetProduct.id,
          quantity: quantitySold,
          unit_price: unitPrice,
        },
      ],
    });

    assert(!error, `process_sale failed: ${error?.message}`);
    assert(typeof data === "string" && data.length > 0, "process_sale returned no sale id");
    saleId = data;

    const { data: inventory, error: inventoryError } = await cashier
      .from("branch_inventory")
      .select("quantity")
      .eq("branch_id", branchId)
      .eq("product_id", targetProduct.id)
      .single();
    assert(!inventoryError, `Post-sale inventory lookup failed: ${inventoryError?.message}`);
    assert(
      inventory?.quantity === stockBefore - quantitySold,
      `Expected stock ${stockBefore - quantitySold} after sale, got ${inventory?.quantity}`,
    );

    const { data: sale, error: saleError } = await cashier
      .from("sales")
      .select("id, status, shift_id, total_amount, payment_method")
      .eq("id", saleId)
      .single();
    assert(!saleError, `Sale lookup failed: ${saleError?.message}`);
    assert(sale?.status === "completed", `Expected completed sale, got ${sale?.status}`);
    assert(sale?.shift_id === shiftId, `Sale not attached to active shift ${shiftId}`);
    assert(Number(sale?.total_amount) === saleTotal, "Sale total mismatch");

    const { data: ledger, error: ledgerError } = await cashier
      .from("inventory_ledger")
      .select("delta, balance_after, reason, reference_id")
      .eq("reference_id", saleId)
      .eq("reason", "sale");
    assert(!ledgerError, `Sale ledger lookup failed: ${ledgerError?.message}`);
    assert(ledger?.length === 1, `Expected 1 'sale' ledger row, got ${ledger?.length ?? 0}`);
    assert(ledger?.[0]?.delta === -quantitySold, `Expected sale delta -${quantitySold}, got ${ledger?.[0]?.delta}`);
    assert(
      ledger?.[0]?.balance_after === stockBefore - quantitySold,
      `Expected sale balance_after ${stockBefore - quantitySold}, got ${ledger?.[0]?.balance_after}`,
    );
  });
  if (!saleOk || !saleId) return;

  const invalidVoidOk = await runCheck("5. void_sale rejects blank/wrong admin PINs", async () => {
    // A blank PIN is rejected immediately and is not counted as a failed attempt.
    const blankPin = await cashier.rpc("void_sale", {
      p_sale_id: saleId,
      p_reason: "verify-day3 blank approver PIN",
      p_approved_by: cashierUserId,
      p_admin_pin: "",
    });
    assert(blankPin.error, "void_sale unexpectedly succeeded with a blank admin PIN");
    assert(
      /admin approver/i.test(blankPin.error.message),
      `Expected admin-approver error for blank PIN, got: ${blankPin.error.message}`,
    );

    // A wrong non-blank PIN records one failure and returns null (no sale voided).
    // The approver id supplied by the caller is ignored.
    const wrongPin = await cashier.rpc("void_sale", {
      p_sale_id: saleId,
      p_reason: "verify-day3 wrong approver PIN",
      p_approved_by: "00000000-0000-0000-0000-000000000000",
      p_admin_pin: wrongAdminPin,
    });
    assert(!wrongPin.error, `void_sale wrong PIN raised unexpectedly: ${wrongPin.error?.message}`);
    assert(wrongPin.data === null, "void_sale unexpectedly proceeded with a wrong admin PIN");

    const { data: inventory, error: inventoryError } = await cashier
      .from("branch_inventory")
      .select("quantity")
      .eq("branch_id", branchId)
      .eq("product_id", targetProduct.id)
      .single();
    assert(!inventoryError, `Inventory lookup after failed void failed: ${inventoryError?.message}`);
    assert(
      inventory?.quantity === stockBefore - quantitySold,
      `Stock changed after rejected voids: expected ${stockBefore - quantitySold}, got ${inventory?.quantity}`,
    );

    const { data: sale, error: saleError } = await cashier
      .from("sales")
      .select("status")
      .eq("id", saleId)
      .single();
    assert(!saleError, `Sale lookup after failed void failed: ${saleError?.message}`);
    assert(sale?.status === "completed", `Sale status changed after rejected void: ${sale?.status}`);

    const { data: voidLedger, error: voidLedgerError } = await cashier
      .from("inventory_ledger")
      .select("id")
      .eq("reference_id", saleId)
      .eq("reason", "void");
    assert(!voidLedgerError, `Void ledger lookup failed: ${voidLedgerError?.message}`);
    assert(
      (voidLedger?.length ?? 0) === 0,
      "Void ledger rows were written despite rejected void attempts",
    );
  });
  if (!invalidVoidOk) return;

  const voidOk = await runCheck("6. void_sale with admin approver restores stock + ledger", async () => {
    assert(adminUserId, "Admin id missing");
    saleReason = `verify-day3 void ${Date.now()}`;

    const { data, error } = await cashier.rpc("void_sale", {
      p_sale_id: saleId,
      p_reason: saleReason,
      p_approved_by: adminUserId,
      p_admin_pin: adminPin,
    });
    assert(!error, `void_sale failed: ${error?.message}`);
    assert(data === saleId, `void_sale returned ${data}, expected ${saleId}`);

    const { data: inventory, error: inventoryError } = await cashier
      .from("branch_inventory")
      .select("quantity")
      .eq("branch_id", branchId)
      .eq("product_id", targetProduct.id)
      .single();
    assert(!inventoryError, `Post-void inventory lookup failed: ${inventoryError?.message}`);
    assert(
      inventory?.quantity === stockBefore,
      `Expected stock restored to ${stockBefore}, got ${inventory?.quantity}`,
    );

    const { data: sale, error: saleError } = await cashier
      .from("sales")
      .select("status, voided_by")
      .eq("id", saleId)
      .single();
    assert(!saleError, `Post-void sale lookup failed: ${saleError?.message}`);
    assert(sale?.status === "voided", `Expected voided sale, got ${sale?.status}`);
    assert(sale?.voided_by === adminUserId, `Expected voided_by ${adminUserId}, got ${sale?.voided_by}`);

    const { data: ledger, error: ledgerError } = await cashier
      .from("inventory_ledger")
      .select("delta, balance_after, reason, reference_id, notes, created_by")
      .eq("reference_id", saleId)
      .eq("reason", "void");
    assert(!ledgerError, `Void ledger lookup failed: ${ledgerError?.message}`);
    assert(ledger?.length === 1, `Expected 1 'void' ledger row, got ${ledger?.length ?? 0}`);
    const row = ledger?.[0];
    assert(row?.delta === quantitySold, `Expected void delta +${quantitySold}, got ${row?.delta}`);
    assert(
      row?.balance_after === stockBefore,
      `Expected void balance_after ${stockBefore}, got ${row?.balance_after}`,
    );
    assert(row?.notes === saleReason, "Void ledger notes do not match the reason");
    assert(row?.created_by === cashierUserId, "Void ledger created_by should be the cashier");

    const { error: secondVoidError } = await cashier.rpc("void_sale", {
      p_sale_id: saleId,
      p_reason: "verify-day3 duplicate void",
      p_approved_by: adminUserId,
      p_admin_pin: adminPin,
    });
    assert(secondVoidError, "Duplicate void_sale unexpectedly succeeded");
    assert(/already/i.test(secondVoidError.message), `Expected already-voided error, got: ${secondVoidError.message}`);
  });

  if (voidOk) {
    await runCheck("7. close shift reconciles expected cash (voided sale excluded)", async () => {
      const { data: cashSales, error: salesError } = await cashier
        .from("sales")
        .select("total_amount")
        .eq("shift_id", shiftId)
        .eq("status", "completed")
        .eq("payment_method", "cash");
      assert(!salesError, `Shift sales lookup failed: ${salesError?.message}`);

      const expectedCash =
        Math.round(
          (shiftStartingCash +
            (cashSales ?? []).reduce(
              (sum, row: { total_amount: number }) => sum + Number(row.total_amount),
              0,
            )) *
            100,
        ) / 100;

      const countedCash = expectedCash;
      const { data: summary, error: closeError } = await cashier.rpc("close_cash_shift", {
        p_shift_id: shiftId,
        p_counted_cash: countedCash,
        p_notes: "verify-day3 close",
      });
      assert(!closeError, `Closing shift failed: ${closeError?.message}`);
      const closedSummary = summary as unknown as {
        shift_id?: string;
        expected_cash?: number;
        counted_cash?: number;
        variance?: number;
      } | null;
      assert(closedSummary?.shift_id === shiftId, "close_cash_shift returned wrong shift id");
      assert(
        Number(closedSummary?.expected_cash) === expectedCash,
        `close_cash_shift expected cash ${closedSummary?.expected_cash}, wanted ${expectedCash}`,
      );
      assert(
        Number(closedSummary?.counted_cash) === countedCash,
        `close_cash_shift counted cash ${closedSummary?.counted_cash}, wanted ${countedCash}`,
      );
      assert(
        Number(closedSummary?.variance) === 0,
        `close_cash_shift variance ${closedSummary?.variance}, wanted 0`,
      );

      const { data: closed, error: shiftError } = await cashier
        .from("cash_shifts")
        .select("status, expected_cash, counted_cash, notes")
        .eq("id", shiftId)
        .maybeSingle();
      assert(!shiftError, `Closed shift lookup failed: ${shiftError?.message}`);
      assert(closed?.status === "closed", `Expected closed shift, got ${closed?.status}`);
      assert(
        Number(closed?.expected_cash) === expectedCash,
        `Expected cash ${expectedCash}, stored ${closed?.expected_cash}`,
      );
      assert(
        Number(closed?.counted_cash) === countedCash,
        `Counted cash ${countedCash}, stored ${closed?.counted_cash}`,
      );
      assert(closed?.notes === "verify-day3 close", `Expected notes to be stored, got ${closed?.notes}`);
    });
  }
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
        `\nDay 3 verification: ${checks.length - failed.length}/${checks.length} checks passed`,
      );
    }
    if (failed.length > 0) {
      console.log("Failed checks:");
      for (const check of failed) console.log(`- ${check.name}: ${check.detail}`);
      process.exitCode = 1;
    }
  });
