// scripts/verify-day9-hardening.ts
// Day 9 security hardening verification against the live Supabase project
// (after 0008_security_hardening_v2.sql).
// Uses anon clients with real sessions for all checks; service_role is used
// ONLY to reset pin_verification_attempts rows for the test users.
// Run with: node --env-file=.env.local scripts/verify-day9-hardening.ts

import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "../src/types/database";

const REQUIRED_ENV = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "TEST_ADMIN_EMAIL",
  "TEST_ADMIN_PASSWORD",
  "TEST_CASHIER_EMAIL",
  "TEST_CASHIER_PASSWORD",
] as const;

type EnvName = (typeof REQUIRED_ENV)[number];
type Check = { name: string; passed: boolean; detail: string };

type StockedProduct = {
  id: string;
  sku: string;
  name: string;
  selling_price: number;
  quantity: number;
};

const checks: Check[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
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
        "Add them to .env.local and run: node --env-file=.env.local scripts/verify-day9-hardening.ts",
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

function makeClient(url: string, key: string): SupabaseClient<Database> {
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function main() {
  loadEnvFileIfPresent();
  const env = loadEnv();
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const admin = makeClient(url, anonKey);
  const cashier = makeClient(url, anonKey);
  const service = makeClient(url, env.SUPABASE_SERVICE_ROLE_KEY);

  const adminPin = process.env.TEST_ADMIN_PIN?.trim() || "1234";
  const wrongAdminPin = adminPin === "000000" ? "000001" : "000000";

  let adminUserId = "";
  let cashierUserId = "";
  let cashierBranchId = "";
  let shiftId = "";
  let shiftStartingCash = 0;
  let openedShiftByTest = false;
  let stockedProduct: StockedProduct | null = null;

  async function clearPinAttempts() {
    const userIds = [adminUserId, cashierUserId].filter(Boolean);
    if (userIds.length === 0) return;
    await service
      .from("pin_verification_attempts")
      .delete()
      .in("user_id", userIds);
  }

  const setupOk = await runCheck(
    "0. Sign in test users, reset PIN attempt rows, and ensure an open cashier shift",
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
        .select("id, role, branch_id, is_active")
        .eq("id", cashierUserId)
        .single();
      assert(!cashierProfErr, `Cashier profile lookup failed: ${cashierProfErr?.message}`);
      assert(
        cashierProfile?.role === "cashier",
        `Expected cashier role, got ${cashierProfile?.role}`,
      );
      assert(cashierProfile?.is_active !== false, "Test cashier profile is inactive");
      assert(cashierProfile?.branch_id, "Test cashier must have an assigned branch_id");
      cashierBranchId = cashierProfile.branch_id;

      const reset = await service
        .from("pin_verification_attempts")
        .delete()
        .in("user_id", [adminUserId, cashierUserId]);
      assert(!reset.error, `PIN attempt cleanup failed: ${reset.error?.message}`);

      const { data: existingShift, error: existingShiftError } = await cashier
        .from("cash_shifts")
        .select("id, starting_cash, status")
        .eq("cashier_id", cashierUserId)
        .eq("branch_id", cashierBranchId)
        .eq("status", "open")
        .order("opened_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      assert(!existingShiftError, `Open shift lookup failed: ${existingShiftError?.message}`);

      if (existingShift) {
        shiftId = existingShift.id;
        shiftStartingCash = Number(existingShift.starting_cash);
      } else {
        shiftStartingCash = 500;
        const { data: createdShift, error: createShiftError } = await cashier
          .from("cash_shifts")
          .insert({
            branch_id: cashierBranchId,
            cashier_id: cashierUserId,
            starting_cash: shiftStartingCash,
            status: "open",
          })
          .select("id")
          .single();
        assert(!createShiftError, `Shift create failed: ${createShiftError?.message}`);
        assert(createdShift?.id, "Shift create returned no id");
        shiftId = createdShift.id;
        openedShiftByTest = true;
      }

      const { data: inventoryRows, error: inventoryError } = await cashier
        .from("branch_inventory")
        .select("product_id, quantity")
        .eq("branch_id", cashierBranchId)
        .gte("quantity", 1)
        .order("quantity", { ascending: false })
        .limit(50);
      assert(!inventoryError, `Inventory lookup failed: ${inventoryError?.message}`);
      assert(
        inventoryRows && inventoryRows.length > 0,
        "No stocked product found at the cashier branch",
      );

      const productIds = inventoryRows.map((row) => row.product_id);
      const { data: productRows, error: productError } = await cashier
        .from("products")
        .select("id, sku, name, selling_price, is_active")
        .in("id", productIds)
        .eq("is_active", true);
      assert(!productError, `Product lookup failed: ${productError?.message}`);

      const productById = new Map((productRows ?? []).map((row) => [row.id, row]));
      const candidates: StockedProduct[] = [];
      for (const row of inventoryRows) {
        const product = productById.get(row.product_id);
        if (!product) continue;
        const price = Number(product.selling_price);
        if (!Number.isFinite(price) || price <= 0) continue;
        candidates.push({
          id: product.id,
          sku: product.sku,
          name: product.name,
          selling_price: price,
          quantity: row.quantity,
        });
      }
      assert(candidates.length > 0, "No active stocked product with a positive selling price");
      stockedProduct =
        candidates.find((candidate) => candidate.selling_price !== 1) ?? candidates[0];
    },
  );

  if (!setupOk) {
    await clearPinAttempts();
    return;
  }

  try {
    await runCheck(
      "1. Cashier direct PostgREST UPDATE on cash_shifts is blocked",
      async () => {
        const tampered = await cashier
          .from("cash_shifts")
          .update({
            starting_cash: shiftStartingCash + 999,
            expected_cash: 0,
            counted_cash: 0,
            status: "closed",
          })
          .eq("id", shiftId)
          .select("id");

        assert(
          tampered.error || (tampered.data ?? []).length === 0,
          "Cashier direct UPDATE on cash_shifts unexpectedly succeeded",
        );

        const { data: after, error: afterError } = await cashier
          .from("cash_shifts")
          .select("status, starting_cash, expected_cash, counted_cash")
          .eq("id", shiftId)
          .single();
        assert(!afterError, `Shift re-read failed: ${afterError?.message}`);
        assert(after?.status === "open", `Shift status changed to ${after?.status}`);
        assert(
          Number(after?.starting_cash) === shiftStartingCash,
          `Shift starting_cash changed to ${after?.starting_cash}`,
        );
      },
    );

    await runCheck(
      "2. process_sale uses authoritative DB prices and rejects discounts without a valid Admin PIN",
      async () => {
        assert(stockedProduct, "Missing stocked test product");
        const product = stockedProduct;
        const stockBefore = product.quantity;
        const unitPrice = product.selling_price;
        const discountAmount = Math.min(1, unitPrice);
        assert(unitPrice > 0, "Test product selling price must be positive");
        assert(discountAmount > 0, "Discount test amount must be positive");

        // --- Tampered unit_price / tax_amount must be ignored by the RPC ---
        const tamperedReceiptNo = `V9-TAMPER-${Date.now().toString(36).toUpperCase()}`;
        const { data: tamperedSaleId, error: tamperSaleError } = await cashier.rpc(
          "process_sale",
          {
            p_branch_id: cashierBranchId,
            p_cashier_id: cashierUserId,
            p_shift_id: shiftId,
            p_receipt_no: tamperedReceiptNo,
            p_payment_method: "cash",
            p_tax_amount: 99,
            p_discount_amount: 0,
            p_amount_tendered: unitPrice,
            p_items: [
              {
                product_id: product.id,
                quantity: 1,
                unit_price: 1,
              },
            ],
            p_discount_admin_pin: null,
          },
        );
        assert(
          !tamperSaleError,
          `process_sale with tampered price failed: ${tamperSaleError?.message}`,
        );
        assert(typeof tamperedSaleId === "string", "process_sale returned no sale id");

        const { data: saleRow, error: saleRowError } = await cashier
          .from("sales")
          .select("subtotal, tax_amount, discount_amount, total_amount, status, shift_id")
          .eq("id", tamperedSaleId)
          .single();
        assert(!saleRowError, `Sale lookup failed: ${saleRowError?.message}`);
        assert(
          Number(saleRow?.subtotal) === unitPrice,
          `Sale subtotal ${saleRow?.subtotal} != authoritative DB price ${unitPrice}`,
        );
        assert(
          Number(saleRow?.tax_amount) === 0,
          `Sale tax_amount ${saleRow?.tax_amount} was not forced to 0`,
        );
        assert(
          Number(saleRow?.total_amount) === unitPrice,
          `Sale total ${saleRow?.total_amount} != authoritative DB price ${unitPrice}`,
        );
        assert(saleRow?.status === "completed", `Unexpected sale status ${saleRow?.status}`);
        assert(saleRow?.shift_id === shiftId, "Sale was not attached to the expected shift");

        const { data: saleItemRow, error: saleItemError } = await cashier
          .from("sale_items")
          .select("unit_price, quantity, line_total")
          .eq("sale_id", tamperedSaleId)
          .limit(1)
          .maybeSingle();
        assert(!saleItemError, `Sale item lookup failed: ${saleItemError?.message}`);
        assert(
          Number(saleItemRow?.unit_price) === unitPrice,
          `Sale item unit_price ${saleItemRow?.unit_price} != DB price ${unitPrice}`,
        );
        assert(
          Number(saleItemRow?.line_total) === unitPrice,
          `Sale item line_total ${saleItemRow?.line_total} != DB price ${unitPrice}`,
        );

        const { data: stockAfterSale, error: stockAfterError } = await cashier
          .from("branch_inventory")
          .select("quantity")
          .eq("branch_id", cashierBranchId)
          .eq("product_id", product.id)
          .single();
        assert(!stockAfterError, `Stock lookup failed: ${stockAfterError?.message}`);
        assert(
          stockAfterSale?.quantity === stockBefore - 1,
          `Expected stock ${stockBefore - 1} after sale, got ${stockAfterSale?.quantity}`,
        );

        // Void it with a valid admin PIN so stock is restored and the test sale
        // does not affect net revenue.
        const { data: voidedId, error: voidError } = await cashier.rpc("void_sale", {
          p_sale_id: tamperedSaleId,
          p_reason: "verify-day9 tampered price cleanup",
          p_approved_by: adminUserId,
          p_admin_pin: adminPin,
        });
        assert(!voidError, `void_sale failed: ${voidError?.message}`);
        assert(voidedId === tamperedSaleId, `void_sale returned ${voidedId}`);

        const { data: stockAfterVoid, error: stockVoidError } = await cashier
          .from("branch_inventory")
          .select("quantity")
          .eq("branch_id", cashierBranchId)
          .eq("product_id", product.id)
          .single();
        assert(!stockVoidError, `Stock lookup after void failed: ${stockVoidError?.message}`);
        assert(
          stockAfterVoid?.quantity === stockBefore,
          `Expected stock restored to ${stockBefore}, got ${stockAfterVoid?.quantity}`,
        );

        // --- Missing discount PIN is rejected before sale creation ---
        const noPinReceiptNo = `V9-NOPIN-${Date.now().toString(36).toUpperCase()}`;
        const { data: noPinSaleId, error: noPinError } = await cashier.rpc("process_sale", {
          p_branch_id: cashierBranchId,
          p_cashier_id: cashierUserId,
          p_shift_id: shiftId,
          p_receipt_no: noPinReceiptNo,
          p_payment_method: "cash",
          p_tax_amount: 0,
          p_discount_amount: discountAmount,
          p_amount_tendered: round2(unitPrice - discountAmount),
          p_items: [
            {
              product_id: product.id,
              quantity: 1,
              unit_price: unitPrice,
            },
          ],
          p_discount_admin_pin: null,
        });
        assert(noPinError, "Discount without an Admin PIN unexpectedly succeeded");
        assert(
          /admin pin/i.test(noPinError.message),
          `Expected Admin PIN error, got: ${noPinError.message}`,
        );
        assert(!noPinSaleId, "Discount without an Admin PIN still returned a sale id");

        const { data: noPinRow, error: noPinLookupError } = await cashier
          .from("sales")
          .select("id")
          .eq("receipt_no", noPinReceiptNo)
          .maybeSingle();
        assert(!noPinLookupError, `No-PIN sale lookup failed: ${noPinLookupError?.message}`);
        assert(!noPinRow, "A sale row was created without a valid discount Admin PIN");

        // --- Wrong discount PIN returns null and creates no sale ---
        const wrongPinReceiptNo = `V9-WRONGPIN-${Date.now().toString(36).toUpperCase()}`;
        const { data: wrongPinSaleId, error: wrongPinError } = await cashier.rpc(
          "process_sale",
          {
            p_branch_id: cashierBranchId,
            p_cashier_id: cashierUserId,
            p_shift_id: shiftId,
            p_receipt_no: wrongPinReceiptNo,
            p_payment_method: "cash",
            p_tax_amount: 0,
            p_discount_amount: discountAmount,
            p_amount_tendered: round2(unitPrice - discountAmount),
            p_items: [
              {
                product_id: product.id,
                quantity: 1,
                unit_price: unitPrice,
              },
            ],
            p_discount_admin_pin: wrongAdminPin,
          },
        );
        assert(
          !wrongPinError,
          `Wrong discount PIN raised instead of recording a failed attempt: ${wrongPinError?.message}`,
        );
        assert(
          wrongPinSaleId === null,
          "Discount with a wrong Admin PIN unexpectedly returned a sale id",
        );

        const { data: wrongPinRow, error: wrongPinLookupError } = await cashier
          .from("sales")
          .select("id")
          .eq("receipt_no", wrongPinReceiptNo)
          .maybeSingle();
        assert(
          !wrongPinLookupError,
          `Wrong-PIN sale lookup failed: ${wrongPinLookupError?.message}`,
        );
        assert(!wrongPinRow, "A sale row was created with a wrong discount Admin PIN");

        const { data: finalStock, error: finalStockError } = await cashier
          .from("branch_inventory")
          .select("quantity")
          .eq("branch_id", cashierBranchId)
          .eq("product_id", product.id)
          .single();
        assert(!finalStockError, `Final stock lookup failed: ${finalStockError?.message}`);
        assert(
          finalStock?.quantity === stockBefore,
          `Rejected discount sales changed stock to ${finalStock?.quantity}`,
        );
      },
    );

    await runCheck(
      "3. Five wrong PIN attempts lock the user out for 15 minutes; reset restores access",
      async () => {
        const reset = await service
          .from("pin_verification_attempts")
          .delete()
          .eq("user_id", adminUserId);
        assert(!reset.error, `Initial PIN attempt reset failed: ${reset.error?.message}`);

        for (let attempt = 1; attempt <= 5; attempt += 1) {
          const { data, error } = await admin.rpc("verify_admin_pin", {
            p_pin: wrongAdminPin,
          });
          assert(
            !error,
            `Wrong PIN attempt ${attempt} raised instead of recording failure: ${error?.message}`,
          );
          assert(data === null, `Wrong PIN attempt ${attempt} unexpectedly returned an admin id`);
        }

        const { data: attemptRow, error: attemptRowError } = await service
          .from("pin_verification_attempts")
          .select("failed_attempts, locked_until")
          .eq("user_id", adminUserId)
          .maybeSingle();
        assert(!attemptRowError, `PIN attempt lookup failed: ${attemptRowError?.message}`);
        assert(attemptRow, "No PIN attempt row was written after five wrong PINs");
        assert(
          attemptRow.failed_attempts === 5,
          `Expected failed_attempts=5, got ${attemptRow.failed_attempts}`,
        );
        assert(attemptRow.locked_until, "locked_until was not set after five wrong PINs");
        const lockedUntilMs = Date.parse(attemptRow.locked_until);
        assert(
          Number.isFinite(lockedUntilMs) && lockedUntilMs > Date.now(),
          `locked_until ${attemptRow.locked_until} is not in the future`,
        );

        // Even the correct PIN is rejected while locked.
        const lockedAttempt = await admin.rpc("verify_admin_pin", { p_pin: adminPin });
        assert(lockedAttempt.error, "Correct PIN was accepted while the user was locked out");
        assert(
          /too many incorrect pin attempts|locked/i.test(lockedAttempt.error.message),
          `Expected lockout error, got: ${lockedAttempt.error.message}`,
        );

        // Reset cleanly for the test user, then confirm the valid PIN works again.
        const cleanup = await service
          .from("pin_verification_attempts")
          .delete()
          .eq("user_id", adminUserId);
        assert(!cleanup.error, `PIN attempt cleanup failed: ${cleanup.error?.message}`);

        const recovered = await admin.rpc("verify_admin_pin", { p_pin: adminPin });
        assert(!recovered.error, `Valid PIN failed after reset: ${recovered.error?.message}`);
        assert(
          recovered.data === adminUserId,
          `Valid PIN returned ${recovered.data}, expected ${adminUserId}`,
        );
      },
    );
  } finally {
    await clearPinAttempts();
    if (openedShiftByTest && shiftId) {
      await cashier.rpc("close_cash_shift", {
        p_shift_id: shiftId,
        p_counted_cash: shiftStartingCash,
        p_notes: "verify-day9 cleanup",
      });
    }
  }
}

main()
  .catch((error) => {
    console.error(
      `Hardening verification error: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  })
  .finally(() => {
    const failed = checks.filter((check) => !check.passed);
    if (checks.length > 0) {
      console.log(
        `\nDay 9 hardening verification: ${checks.length - failed.length}/${checks.length} checks passed`,
      );
    }
    if (failed.length > 0) {
      console.log("Failed checks:");
      for (const check of failed) console.log(`- ${check.name}: ${check.detail}`);
      process.exitCode = 1;
    }
  });
