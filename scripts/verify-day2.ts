// scripts/verify-day2.ts
// Reusable Day 2 verification against the live Supabase project.
// Uses ONLY the anon client (never service_role) for every test operation.
// Run with: node --env-file=.env.local scripts/verify-day2.ts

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
type SeedProduct = { id: string; sku: string; name: string };
type Check = { name: string; passed: boolean; detail: string };

const checks: Check[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function loadEnv(): Record<EnvName, string> {
  const missing = REQUIRED_ENV.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}. ` +
        "Add them to .env.local and run: node --env-file=.env.local scripts/verify-day2.ts",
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
  let branchId: string | null = null;
  let seededProducts: SeedProduct[] = [];
  let baselineStock = new Map<string, number>();
  const expectedStock = new Map<string, number>();

  const marker = `verify-day2-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const expectedNotes = `restock | ${marker}`;

  const adminOk = await runCheck("1. Admin sign-in via anon client", async () => {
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
    assert(!profileError, `Admin profile query failed: ${profileError?.message}`);
    assert(profile?.role === "admin", `Expected admin role, got ${profile?.role}`);
  });
  if (!adminOk) return;

  const cashierOk = await runCheck("2. Cashier sign-in + assigned branch lookup", async () => {
    const { data, error } = await cashier.auth.signInWithPassword({
      email: env.TEST_CASHIER_EMAIL,
      password: env.TEST_CASHIER_PASSWORD,
    });
    assert(!error, `Cashier sign-in failed: ${error?.message}`);
    assert(data.user, "Cashier sign-in returned no user");
    cashierUserId = data.user.id;

    const { data: profile, error: profileError } = await cashier
      .from("profiles")
      .select("id, role, branch_id, is_active")
      .eq("id", cashierUserId)
      .single();
    assert(!profileError, `Cashier profile query failed: ${profileError?.message}`);
    assert(profile?.role === "cashier", `Expected cashier role, got ${profile?.role}`);
    assert(profile?.branch_id, "Cashier has no assigned branch");
    branchId = profile.branch_id;

    const { data: branch, error: branchError } = await admin
      .from("branches")
      .select("id, name, code")
      .eq("id", branchId)
      .maybeSingle();
    assert(!branchError, `Branch lookup failed: ${branchError?.message}`);
    assert(branch, `Assigned branch ${branchId} does not exist`);
  });
  if (!cashierOk || !branchId) return;
  const targetBranchId = branchId;

  const setupOk = await runCheck("3. Load first 5 seeded products + baseline stock", async () => {
    const { data, error } = await admin
      .from("products")
      .select("id, sku, name")
      .like("sku", "SKU-%")
      .order("sku", { ascending: true })
      .limit(5);
    assert(!error, `Product query failed: ${error?.message}`);
    assert(data && data.length === 5, `Expected 5 seeded products, found ${data?.length ?? 0}`);
    seededProducts = data.map((product: SeedProduct) => ({
      id: product.id,
      sku: product.sku,
      name: product.name,
    }));

    const ids = seededProducts.map((product) => product.id);
    const { data: inventory, error: inventoryError } = await admin
      .from("branch_inventory")
      .select("product_id, quantity")
      .eq("branch_id", targetBranchId)
      .in("product_id", ids);
    assert(!inventoryError, `Baseline inventory query failed: ${inventoryError?.message}`);

    baselineStock = new Map(
      (inventory ?? []).map((row: { product_id: string; quantity: number }) => [
        row.product_id,
        row.quantity,
      ]),
    );
  });
  if (!setupOk) return;

  const addOk = await runCheck(
    "4. adjust_stock adds +25 units to the first 5 seeded products for the cashier branch",
    async () => {
      for (const product of seededProducts) {
        const before = baselineStock.get(product.id) ?? 0;
        const expected = before + 25;

        const { data, error } = await admin.rpc("adjust_stock", {
          p_branch_id: targetBranchId,
          p_product_id: product.id,
          p_delta: 25,
          p_reason: "restock",
          p_notes: marker,
        });

        assert(!error, `adjust_stock(+25) failed for ${product.sku}: ${error?.message}`);
        assert(
          typeof data === "number",
          `adjust_stock(+25) returned ${JSON.stringify(data)} for ${product.sku}`,
        );
        assert(data === expected, `Expected balance ${expected} for ${product.sku}, got ${data}`);
        expectedStock.set(product.id, expected);
      }

      const ids = seededProducts.map((product) => product.id);
      const { data: inventory, error: inventoryError } = await admin
        .from("branch_inventory")
        .select("product_id, quantity")
        .eq("branch_id", targetBranchId)
        .in("product_id", ids);
      assert(!inventoryError, `Post-adjustment inventory query failed: ${inventoryError?.message}`);

      const actual = new Map(
        (inventory ?? []).map((row: { product_id: string; quantity: number }) => [
          row.product_id,
          row.quantity,
        ]),
      );
      for (const product of seededProducts) {
        const expected = expectedStock.get(product.id)!;
        assert(
          actual.get(product.id) === expected,
          `branch_inventory for ${product.sku} is ${actual.get(product.id)}, expected ${expected}`,
        );
      }
    },
  );

  if (addOk) {
    await runCheck("5. adjust_stock rejects -999 with a negative-stock error", async () => {
      const target = seededProducts[0];
      const stockBefore = expectedStock.get(target.id)!;
      assert(
        stockBefore < 999,
        `Cannot verify -999 rejection: ${target.sku} stock is ${stockBefore} (needs to be below 999)`,
      );

      const { error } = await admin.rpc("adjust_stock", {
        p_branch_id: targetBranchId,
        p_product_id: target.id,
        p_delta: -999,
        p_reason: "damaged",
        p_notes: `${marker}-negative`,
      });
      assert(error, "adjust_stock(-999) unexpectedly succeeded");
      assert(/negative/i.test(error.message), `Expected negative-stock error, got: ${error.message}`);

      const { data: inventory, error: inventoryError } = await admin
        .from("branch_inventory")
        .select("quantity")
        .eq("branch_id", targetBranchId)
        .eq("product_id", target.id)
        .single();
      assert(!inventoryError, `Inventory check after failed -999 failed: ${inventoryError?.message}`);
      assert(
        inventory?.quantity === stockBefore,
        `Stock changed after failed -999: expected ${stockBefore}, got ${inventory?.quantity}`,
      );

      const { data: ledger, error: ledgerError } = await admin
        .from("inventory_ledger")
        .select("id")
        .eq("branch_id", targetBranchId)
        .eq("product_id", target.id)
        .like("notes", `%${marker}-negative%`);
      assert(!ledgerError, `Ledger check after failed -999 failed: ${ledgerError?.message}`);
      assert(
        (ledger?.length ?? 0) === 0,
        "A ledger row was written despite the failed -999 adjustment",
      );
    });
  }

  if (addOk) {
    await runCheck("6. Cashier adjust_stock rejected by admin guard", async () => {
      const target = seededProducts[0];
      const stockBefore = expectedStock.get(target.id)!;

      const { error } = await cashier.rpc("adjust_stock", {
        p_branch_id: targetBranchId,
        p_product_id: target.id,
        p_delta: 1,
        p_reason: "restock",
        p_notes: `${marker}-cashier`,
      });
      assert(error, "Cashier adjust_stock unexpectedly succeeded");
      assert(/admin/i.test(error.message), `Expected admin-only error, got: ${error.message}`);

      const { data: inventory, error: inventoryError } = await admin
        .from("branch_inventory")
        .select("quantity")
        .eq("branch_id", targetBranchId)
        .eq("product_id", target.id)
        .single();
      assert(
        !inventoryError,
        `Inventory check after cashier attempt failed: ${inventoryError?.message}`,
      );
      assert(
        inventory?.quantity === stockBefore,
        `Stock changed after cashier attempt: expected ${stockBefore}, got ${inventory?.quantity}`,
      );

      const { data: ledger, error: ledgerError } = await admin
        .from("inventory_ledger")
        .select("id")
        .eq("branch_id", targetBranchId)
        .eq("product_id", target.id)
        .like("notes", `%${marker}-cashier%`);
      assert(!ledgerError, `Ledger check after cashier attempt failed: ${ledgerError?.message}`);
      assert(
        (ledger?.length ?? 0) === 0,
        "A ledger row was written despite the cashier being rejected",
      );
    });
  }

  if (addOk) {
    await runCheck("7. inventory_ledger recorded the 5 adjustments accurately", async () => {
      const ids = seededProducts.map((product) => product.id);
      const { data: rows, error } = await admin
        .from("inventory_ledger")
        .select(
          "id, branch_id, product_id, delta, balance_after, reason, created_by, notes, created_at",
        )
        .eq("branch_id", targetBranchId)
        .in("product_id", ids)
        .eq("reason", "adjustment");
      assert(!error, `Ledger query failed: ${error?.message}`);

      const allRows = rows ?? [];
      const ourRows = allRows.filter(
        (row: { notes: string | null }) => row.notes === expectedNotes,
      );
      assert(ourRows.length === 5, `Expected 5 ledger rows for this run, found ${ourRows.length}`);

      const productIds = new Set(seededProducts.map((product) => product.id));
      const seen = new Set<string>();

      for (const row of ourRows as {
        product_id: string;
        delta: number;
        balance_after: number;
        reason: string;
        created_by: string | null;
      }[]) {
        assert(productIds.has(row.product_id), `Unexpected product in ledger: ${row.product_id}`);
        assert(!seen.has(row.product_id), `Duplicate ledger row for product ${row.product_id}`);
        seen.add(row.product_id);
        assert(row.delta === 25, `Ledger delta for ${row.product_id} is ${row.delta}, expected 25`);
        assert(
          row.balance_after === expectedStock.get(row.product_id),
          `Ledger balance_after for ${row.product_id} is ${row.balance_after}, expected ${expectedStock.get(row.product_id)}`,
        );
        assert(row.reason === "adjustment", `Ledger reason is ${row.reason}`);
        assert(
          row.created_by === adminUserId,
          `Ledger created_by is ${row.created_by}, expected ${adminUserId}`,
        );
      }

      assert(seen.size === 5, `Expected ledger rows for 5 distinct products, found ${seen.size}`);

      const failedAttemptRows = allRows.filter(
        (row: { notes: string | null }) =>
          typeof row.notes === "string" &&
          (row.notes.includes(`${marker}-negative`) || row.notes.includes(`${marker}-cashier`)),
      );
      assert(
        failedAttemptRows.length === 0,
        `Found ${failedAttemptRows.length} ledger rows from rejected attempts`,
      );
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
        `\nDay 2 verification: ${checks.length - failed.length}/${checks.length} checks passed`,
      );
    }
    if (failed.length > 0) {
      console.log("Failed checks:");
      for (const check of failed) console.log(`- ${check.name}: ${check.detail}`);
      process.exitCode = 1;
    }
  });
