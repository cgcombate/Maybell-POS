// scripts/verify-day4.ts
// Day 4 verification against the live Supabase project.
// Uses ONLY the anon client with real user sessions (never service_role).
// Run with: node --env-file=.env.local scripts/verify-day4.ts

import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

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

type BranchRow = { id: string; name: string; code: string };
type ProductRow = { id: string; sku: string; name: string };
type LedgerRow = {
  branch_id: string;
  product_id: string;
  delta: number;
  balance_after: number;
  reason: string;
  reference_id: string | null;
  created_by: string | null;
};

const checks: Check[] = [];
const TRANSFER_QTY = 3;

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
        "Add them to .env.local and run: node --env-file=.env.local scripts/verify-day4.ts",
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

async function getQuantity(
  client: SupabaseClient,
  branchId: string,
  productId: string,
): Promise<number> {
  const { data, error } = await client
    .from("branch_inventory")
    .select("quantity")
    .eq("branch_id", branchId)
    .eq("product_id", productId)
    .maybeSingle();
  assert(!error, `Inventory lookup failed: ${error?.message}`);
  return data ? Number(data.quantity) : 0;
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
  let branchA: BranchRow | null = null;
  let branchB: BranchRow | null = null;
  let product: ProductRow | null = null;
  let baselineSource = 0;
  let baselineDest = 0;
  let transferId = "";
  let transferReference = "";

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
      .select("id, role, is_active")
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
  });
  if (!signInOk || !adminUserId || !cashierUserId) return;

  const selectOk = await runCheck(
    "2. Select Branch A → Branch B and a sourced product",
    async () => {
      const { data: branches, error: branchesError } = await admin
        .from("branches")
        .select("id, name, code")
        .order("name");
      assert(!branchesError, `Branch lookup failed: ${branchesError?.message}`);

      const branchRows = (branches ?? []) as BranchRow[];
      assert(
        branchRows.length >= 2,
        "At least two branches are required for a transfer",
      );

      branchA = branchRows.find((branch) => /main warehouse/i.test(branch.name)) ?? branchRows[0];
      branchB = branchRows.find((branch) => branch.id !== branchA?.id) ?? null;
      assert(branchA && branchB, "Could not select two distinct branches");

      const { data: products, error: productsError } = await admin
        .from("products")
        .select("id, sku, name")
        .like("sku", "SKU-%")
        .order("sku", { ascending: true })
        .limit(20);
      assert(!productsError, `Product lookup failed: ${productsError?.message}`);

      const productRows = (products ?? []) as ProductRow[];
      assert(productRows.length > 0, "No seeded SKU-% products found");

      let chosen: ProductRow | null = null;
      for (const candidate of productRows) {
        const qty = await getQuantity(admin, branchA.id, candidate.id);
        if (qty >= TRANSFER_QTY) {
          chosen = candidate;
          break;
        }
      }

      if (!chosen) {
        chosen = productRows[0];
        const { error: topUpError } = await admin.rpc("adjust_stock", {
          p_branch_id: branchA.id,
          p_product_id: chosen.id,
          p_delta: 10,
          p_reason: "restock",
          p_notes: "verify-day4 setup top-up",
        });
        assert(!topUpError, `Setup adjust_stock failed: ${topUpError?.message}`);
      }

      product = chosen;
    },
  );
  if (!selectOk || !branchA || !branchB || !product) return;

  const sourceBranch: BranchRow = branchA;
  const destBranch: BranchRow = branchB;
  const targetProduct: ProductRow = product;

  const createOk = await runCheck(
    "3. Create pending transfer of 3 units (no stock moved yet)",
    async () => {
      baselineSource = await getQuantity(admin, sourceBranch.id, targetProduct.id);
      baselineDest = await getQuantity(admin, destBranch.id, targetProduct.id);
      assert(
        baselineSource >= TRANSFER_QTY,
        `Source branch needs at least ${TRANSFER_QTY} units, has ${baselineSource}`,
      );

      transferReference = `TR-V4-${Date.now().toString(36).toUpperCase()}-${Math.random()
        .toString(36)
        .slice(2, 6)
        .toUpperCase()}`;

      const { data: header, error: headerError } = await admin
        .from("stock_transfers")
        .insert({
          reference_no: transferReference,
          from_branch_id: sourceBranch.id,
          to_branch_id: destBranch.id,
          status: "pending",
          created_by: adminUserId,
          notes: `verify-day4 ${transferReference}`,
        })
        .select("id, reference_no, status")
        .single();
      assert(!headerError, `Transfer insert failed: ${headerError?.message}`);
      assert(header?.id, "Transfer insert returned no id");
      transferId = header.id;

      const { error: itemError } = await admin.from("stock_transfer_items").insert({
        transfer_id: transferId,
        product_id: targetProduct.id,
        quantity: TRANSFER_QTY,
      });
      assert(!itemError, `Transfer item insert failed: ${itemError?.message}`);

      const { data: row, error: rowError } = await admin
        .from("stock_transfers")
        .select("status, dispatched_at")
        .eq("id", transferId)
        .single();
      assert(!rowError, `Transfer lookup failed: ${rowError?.message}`);
      assert(row?.status === "pending", `Expected pending transfer, got ${row?.status}`);
      assert(!row?.dispatched_at, "Pending transfer should not have dispatched_at");

      const sourceNow = await getQuantity(admin, sourceBranch.id, targetProduct.id);
      const destNow = await getQuantity(admin, destBranch.id, targetProduct.id);
      assert(
        sourceNow === baselineSource,
        `Source stock changed on pending creation: expected ${baselineSource}, got ${sourceNow}`,
      );
      assert(
        destNow === baselineDest,
        `Destination stock changed on pending creation: expected ${baselineDest}, got ${destNow}`,
      );
    },
  );
  if (!createOk || !transferId) return;

  const dispatchOk = await runCheck(
    "4. dispatch_transfer deducts source, destination unchanged (in_transit)",
    async () => {
      const { error } = await admin.rpc("dispatch_transfer", {
        p_transfer_id: transferId,
        p_user_id: adminUserId,
      });
      assert(!error, `dispatch_transfer failed: ${error?.message}`);

      const { data: row, error: rowError } = await admin
        .from("stock_transfers")
        .select("status, dispatched_at")
        .eq("id", transferId)
        .single();
      assert(!rowError, `Transfer lookup failed: ${rowError?.message}`);
      assert(row?.status === "in_transit", `Expected in_transit, got ${row?.status}`);
      assert(row?.dispatched_at, "dispatched_at was not recorded");

      const sourceAfter = await getQuantity(admin, sourceBranch.id, targetProduct.id);
      const destAfter = await getQuantity(admin, destBranch.id, targetProduct.id);
      assert(
        sourceAfter === baselineSource - TRANSFER_QTY,
        `Expected source stock ${baselineSource - TRANSFER_QTY}, got ${sourceAfter}`,
      );
      assert(
        destAfter === baselineDest,
        `Destination stock should be unchanged (${baselineDest}), got ${destAfter}`,
      );

      const { data: ledger, error: ledgerError } = await admin
        .from("inventory_ledger")
        .select("branch_id, product_id, delta, balance_after, reason, reference_id, created_by")
        .eq("reference_id", transferId)
        .eq("reason", "transfer_out");
      assert(!ledgerError, `transfer_out ledger lookup failed: ${ledgerError?.message}`);

      const ledgerRows = (ledger ?? []) as LedgerRow[];
      assert(
        ledgerRows.length === 1,
        `Expected 1 transfer_out ledger row, got ${ledgerRows.length}`,
      );
      const entry = ledgerRows[0];
      assert(entry.branch_id === sourceBranch.id, "transfer_out branch mismatch");
      assert(entry.product_id === targetProduct.id, "transfer_out product mismatch");
      assert(entry.delta === -TRANSFER_QTY, `Expected delta -${TRANSFER_QTY}, got ${entry.delta}`);
      assert(
        entry.balance_after === baselineSource - TRANSFER_QTY,
        `Expected balance_after ${baselineSource - TRANSFER_QTY}, got ${entry.balance_after}`,
      );
      assert(entry.created_by === adminUserId, "transfer_out created_by mismatch");
    },
  );
  if (!dispatchOk) return;

  const receiveOk = await runCheck(
    "5. receive_transfer credits destination + logs transfer_in",
    async () => {
      const { error } = await admin.rpc("receive_transfer", {
        p_transfer_id: transferId,
        p_user_id: adminUserId,
      });
      assert(!error, `receive_transfer failed: ${error?.message}`);

      const { data: row, error: rowError } = await admin
        .from("stock_transfers")
        .select("status, received_by, received_at")
        .eq("id", transferId)
        .single();
      assert(!rowError, `Transfer lookup failed: ${rowError?.message}`);
      assert(row?.status === "received", `Expected received, got ${row?.status}`);
      assert(row?.received_by === adminUserId, "received_by mismatch");
      assert(row?.received_at, "received_at was not recorded");

      const sourceAfter = await getQuantity(admin, sourceBranch.id, targetProduct.id);
      const destAfter = await getQuantity(admin, destBranch.id, targetProduct.id);
      assert(
        sourceAfter === baselineSource - TRANSFER_QTY,
        `Source stock should stay ${baselineSource - TRANSFER_QTY}, got ${sourceAfter}`,
      );
      assert(
        destAfter === baselineDest + TRANSFER_QTY,
        `Expected destination stock ${baselineDest + TRANSFER_QTY}, got ${destAfter}`,
      );

      const { data: ledger, error: ledgerError } = await admin
        .from("inventory_ledger")
        .select("branch_id, product_id, delta, balance_after, reason, reference_id, created_by")
        .eq("reference_id", transferId)
        .eq("reason", "transfer_in");
      assert(!ledgerError, `transfer_in ledger lookup failed: ${ledgerError?.message}`);

      const ledgerRows = (ledger ?? []) as LedgerRow[];
      assert(
        ledgerRows.length === 1,
        `Expected 1 transfer_in ledger row, got ${ledgerRows.length}`,
      );
      const entry = ledgerRows[0];
      assert(entry.branch_id === destBranch.id, "transfer_in branch mismatch");
      assert(entry.product_id === targetProduct.id, "transfer_in product mismatch");
      assert(entry.delta === TRANSFER_QTY, `Expected delta +${TRANSFER_QTY}, got ${entry.delta}`);
      assert(
        entry.balance_after === baselineDest + TRANSFER_QTY,
        `Expected balance_after ${baselineDest + TRANSFER_QTY}, got ${entry.balance_after}`,
      );
      assert(entry.created_by === adminUserId, "transfer_in created_by mismatch");

      const { data: allLedger, error: allLedgerError } = await admin
        .from("inventory_ledger")
        .select("reason")
        .eq("reference_id", transferId);
      assert(!allLedgerError, `Ledger summary lookup failed: ${allLedgerError?.message}`);
      assert(
        (allLedger ?? []).length === 2,
        `Expected 2 ledger rows for ${transferReference}, got ${(allLedger ?? []).length}`,
      );
    },
  );
  if (!receiveOk) return;

  await runCheck("6. Cashier is blocked from transfer RPCs", async () => {
    const dispatchAttempt = await cashier.rpc("dispatch_transfer", {
      p_transfer_id: transferId,
      p_user_id: cashierUserId,
    });
    assert(dispatchAttempt.error, "Cashier dispatch_transfer unexpectedly succeeded");
    assert(
      /admin/i.test(dispatchAttempt.error.message),
      `Expected admin-only error from dispatch_transfer, got: ${dispatchAttempt.error.message}`,
    );

    const receiveAttempt = await cashier.rpc("receive_transfer", {
      p_transfer_id: transferId,
      p_user_id: cashierUserId,
    });
    assert(receiveAttempt.error, "Cashier receive_transfer unexpectedly succeeded");
    assert(
      /admin/i.test(receiveAttempt.error.message),
      `Expected admin-only error from receive_transfer, got: ${receiveAttempt.error.message}`,
    );

    const { data: visible, error: visibleError } = await cashier
      .from("stock_transfers")
      .select("id")
      .eq("id", transferId);
    assert(!visibleError, `Cashier transfer read failed: ${visibleError?.message}`);
    assert(
      (visible ?? []).length === 0,
      "Cashier should not be able to read admin-only stock_transfers rows",
    );

    const sourceAfter = await getQuantity(admin, sourceBranch.id, targetProduct.id);
    const destAfter = await getQuantity(admin, destBranch.id, targetProduct.id);
    assert(
      sourceAfter === baselineSource - TRANSFER_QTY,
      `Source stock changed after blocked cashier calls: got ${sourceAfter}`,
    );
    assert(
      destAfter === baselineDest + TRANSFER_QTY,
      `Destination stock changed after blocked cashier calls: got ${destAfter}`,
    );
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
        `\nDay 4 verification: ${checks.length - failed.length}/${checks.length} checks passed`,
      );
    }
    if (failed.length > 0) {
      console.log("Failed checks:");
      for (const check of failed) console.log(`- ${check.name}: ${check.detail}`);
      process.exitCode = 1;
    }
  });
