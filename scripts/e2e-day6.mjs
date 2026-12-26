// scripts/e2e-day6.mjs
// Playwright browser verification for Day 6 /users and /reports UI.
// Run with: node scripts/e2e-day6.mjs
// Watch mode: node scripts/e2e-day6.mjs --watch

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASE_URL = "http://localhost:3000";
const ENV_PATH = resolve(ROOT, ".env.local");
const WATCH = process.argv.includes("--watch");

const results = [];
let devServer = null;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function readEnvLocal() {
  assert(existsSync(ENV_PATH), `Missing .env.local at ${ENV_PATH}`);
  const env = {};
  for (const line of readFileSync(ENV_PATH, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[match[1]] = value;
  }
  return env;
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function isServerUp() {
  try {
    const response = await fetch(`${BASE_URL}/login`, {
      signal: AbortSignal.timeout(3000),
    });
    return response.status === 200;
  } catch {
    return false;
  }
}

function stopDevServer() {
  if (!devServer) return;
  const child = devServer;
  devServer = null;
  try {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } else {
      child.kill("SIGTERM");
    }
  } catch {
    // Best-effort cleanup only.
  }
}

process.on("exit", stopDevServer);
process.on("SIGINT", () => {
  stopDevServer();
  process.exit(130);
});

async function ensureServer() {
  if (await isServerUp()) {
    console.log("Using already-running Next.js server at http://localhost:3000");
    return;
  }

  console.log("Starting Next.js dev server...");
  const logs = [];
  devServer = spawn("npm", ["run", "dev"], {
    cwd: ROOT,
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: process.env,
  });

  const capture = (chunk) => {
    logs.push(String(chunk));
    if (logs.length > 80) logs.shift();
  };
  devServer.stdout?.on("data", capture);
  devServer.stderr?.on("data", capture);
  devServer.on("exit", (code) => {
    if (code !== 0 && code !== null) capture(`dev server exited with code ${code}`);
  });

  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    if (await isServerUp()) {
      console.log("Next.js dev server is ready");
      return;
    }
    if (devServer.exitCode !== null) {
      throw new Error(
        `Next.js dev server exited early (${devServer.exitCode}):\n${logs.join("")}`,
      );
    }
    await sleep(1000);
  }

  throw new Error(`Next.js dev server did not become ready in time:\n${logs.join("")}`);
}

function watchBrowserErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => {
    errors.push(`pageerror: ${error?.message ?? String(error)}`);
  });
  page.on("console", (message) => {
    const text = message.text();
    if (
      message.type() === "error" ||
      /hydration|hydrated|did not match|server rendered html|mismatch/i.test(text)
    ) {
      errors.push(`console.${message.type()}: ${text}`);
    }
  });
  return errors;
}

async function runStep(name, fn) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`[PASS] ${name}`);
    return true;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    results.push({ name, passed: false, detail });
    console.log(`[FAIL] ${name} — ${detail}`);
    return false;
  }
}

async function main() {
  const env = readEnvLocal();
  const adminEmail = env.TEST_ADMIN_EMAIL;
  const adminPassword = env.TEST_ADMIN_PASSWORD;
  assert(adminEmail, "TEST_ADMIN_EMAIL is missing from .env.local");
  assert(adminPassword, "TEST_ADMIN_PASSWORD is missing from .env.local");

  await ensureServer();

  const downloadDir = mkdtempSync(join(tmpdir(), "maybell-day6-"));
  const browser = await chromium.launch(
    WATCH ? { headless: false, slowMo: 600 } : { headless: true },
  );
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const browserErrors = watchBrowserErrors(page);

  const assertNoBrowserErrors = (stage) => {
    if (browserErrors.length > 0) {
      throw new Error(`Browser errors during ${stage}: ${browserErrors.join(" | ")}`);
    }
  };

  try {
    let ok = await runStep("Step 1: Login as admin", async () => {
      await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
      await page.locator("#email").waitFor({ state: "visible", timeout: 20000 });
      await page.locator("#email").fill(adminEmail);
      await page.locator("#password").fill(adminPassword);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
        timeout: 30000,
      });
      assert(
        new URL(page.url()).pathname.startsWith("/dashboard"),
        `Expected redirect to /dashboard, got ${page.url()}`,
      );
      assertNoBrowserErrors("Step 1");
    });
    if (!ok) return;

    ok = await runStep("Step 2: /users shows staff directory and admin modals render", async () => {
      await page.goto(`${BASE_URL}/users`, { waitUntil: "domcontentloaded" });
      await page.locator("aside").waitFor({ state: "visible", timeout: 15000 });
      await page.getByRole("heading", { name: "Users", exact: true }).first().waitFor({
        state: "visible",
        timeout: 15000,
      });
      await page
        .locator("main")
        .getByRole("heading", { name: "Staff Directory", exact: true })
        .waitFor({ state: "visible", timeout: 15000 });

      const mainText = (await page.locator("main").innerText()).toUpperCase();
      for (const label of ["STAFF DIRECTORY", "NAME", "EMAIL", "ROLE", "ASSIGNED BRANCH", "STATUS"]) {
        assert(mainText.includes(label), `Users page missing "${label}"`);
      }
      assert((await page.locator("main table tbody tr").count()) > 0, "No staff rows rendered");

      await page.getByRole("button", { name: "Add Staff Member", exact: true }).click();
      await page.getByRole("dialog", { name: "Add Staff Member", exact: true }).waitFor({
        state: "visible",
        timeout: 10000,
      });
      const addDialog = page.getByRole("dialog", { name: "Add Staff Member", exact: true });
      await addDialog.locator('input[name="full_name"]').waitFor({ state: "visible" });
      await addDialog.locator('input[name="email"]').waitFor({ state: "visible" });
      await addDialog.locator('input[name="password"]').waitFor({ state: "visible" });
      await addDialog.locator('select[name="role"]').waitFor({ state: "visible" });
      await addDialog.getByRole("button", { name: "Close dialog", exact: true }).click();
      await addDialog.waitFor({ state: "hidden", timeout: 5000 });

      const firstEdit = page.getByRole("button", { name: "Edit", exact: true }).first();
      await firstEdit.click();
      await page.getByRole("dialog", { name: "Edit Staff Member", exact: true }).waitFor({
        state: "visible",
        timeout: 10000,
      });
      const editDialog = page.getByRole("dialog", { name: "Edit Staff Member", exact: true });
      await editDialog.locator('input[name="full_name"]').waitFor({ state: "visible" });
      await editDialog.getByRole("button", { name: "Close dialog", exact: true }).click();
      await editDialog.waitFor({ state: "hidden", timeout: 5000 });

      await page.getByRole("button", { name: "Update My Admin PIN", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Update My Admin PIN", exact: true })
        .waitFor({ state: "visible", timeout: 10000 });
      const pinDialog = page.getByRole("dialog", { name: "Update My Admin PIN", exact: true });
      await pinDialog.locator('input[name="new_pin"]').waitFor({ state: "visible" });
      await pinDialog.locator('input[name="confirm_pin"]').waitFor({ state: "visible" });
      await pinDialog.getByRole("button", { name: "Close dialog", exact: true }).click();
      await pinDialog.waitFor({ state: "hidden", timeout: 5000 });

      assertNoBrowserErrors("Step 2");
    });
    if (!ok) return;

    ok = await runStep("Step 3: /reports renders sales reconciliation, tabs, and date presets", async () => {
      await page.goto(`${BASE_URL}/reports`, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "Reports", exact: true }).first().waitFor({
        state: "visible",
        timeout: 15000,
      });
      await page
        .locator('main select[name="branch"]')
        .waitFor({ state: "visible", timeout: 15000 });

      const reportsText = (await page.locator("main").innerText()).toUpperCase();
      for (const label of [
        "SALES & SHIFT RECONCILIATION",
        "INVENTORY VALUATION",
        "INVENTORY LEDGER AUDIT",
        "NET REVENUE",
        "VOIDED SALES TOTAL",
        "PAYMENT METHOD BREAKDOWN",
        "CASH SHIFTS AUDIT",
      ]) {
        assert(reportsText.includes(label), `Reports page missing "${label}"`);
      }

      const branchSelect = page.locator('main select[name="branch"]');
      await branchSelect.waitFor({ state: "visible", timeout: 10000 });
      const options = await branchSelect
        .locator("option")
        .evaluateAll((nodes) => nodes.map((node) => node.value));
      const specific = options.find((value) => value && value !== "all");
      if (specific) {
        await branchSelect.selectOption(specific);
        await page.waitForURL(
          (url) => url.pathname === "/reports" && url.searchParams.get("branch") === specific,
          { timeout: 15000 },
        );
      }

      await page.getByRole("button", { name: "Today", exact: true }).click();
      await page.waitForURL(
        (url) => url.pathname === "/reports" && url.searchParams.get("preset") === "today",
        { timeout: 15000 },
      );

      await page.getByRole("button", { name: "30 Days", exact: true }).click();
      await page.waitForURL(
        (url) => url.pathname === "/reports" && url.searchParams.get("preset") === "30d",
        { timeout: 15000 },
      );

      await page.getByRole("button", { name: "This Month", exact: true }).click();
      await page.waitForURL(
        (url) => url.pathname === "/reports" && url.searchParams.get("preset") === "month",
        { timeout: 15000 },
      );

      await page.getByRole("button", { name: "7 Days", exact: true }).click();
      await page.waitForURL(
        (url) => url.pathname === "/reports" && url.searchParams.get("preset") === "7d",
        { timeout: 15000 },
      );

      assertNoBrowserErrors("Step 3");
    });
    if (!ok) return;

    ok = await runStep("Step 4: Switch report tabs (valuation + ledger) and apply ledger filter", async () => {
      await page.getByRole("tab", { name: "Inventory Valuation", exact: true }).click();
      await page.waitForURL(
        (url) => url.pathname === "/reports" && url.searchParams.get("view") === "valuation",
        { timeout: 15000 },
      );
      await page
        .locator("main")
        .getByRole("heading", { name: "Inventory Valuation by Branch", exact: true })
        .waitFor({ state: "visible", timeout: 15000 });
      const valuationText = (await page.locator("main").innerText()).toUpperCase();
      for (const label of [
        "INVENTORY VALUATION BY BRANCH",
        "TOTAL COST VALUE",
        "TOTAL RETAIL VALUE",
        "POTENTIAL MARGIN",
      ]) {
        assert(valuationText.includes(label), `Valuation report missing "${label}"`);
      }

      await page.getByRole("tab", { name: "Inventory Ledger Audit", exact: true }).click();
      await page.waitForURL(
        (url) => url.pathname === "/reports" && url.searchParams.get("view") === "ledger",
        { timeout: 15000 },
      );
      await page
        .locator("main")
        .getByRole("heading", { name: "Inventory Ledger Audit", exact: true })
        .waitFor({ state: "visible", timeout: 15000 });
      const ledgerText = (await page.locator("main").innerText()).toUpperCase();
      for (const label of ["TIMESTAMP", "REASON", "DELTA", "BALANCE AFTER"]) {
        assert(ledgerText.includes(label), `Ledger report missing "${label}"`);
      }

      const reasonSelect = page.locator('main select[name="reason"]');
      await reasonSelect.waitFor({ state: "visible", timeout: 10000 });
      await reasonSelect.selectOption("sale");
      await page.waitForURL(
        (url) =>
          url.pathname === "/reports" &&
          url.searchParams.get("view") === "ledger" &&
          url.searchParams.get("reason") === "sale",
        { timeout: 15000 },
      );

      assertNoBrowserErrors("Step 4");
    });
    if (!ok) return;

    ok = await runStep("Step 5: CSV export triggers a download for the active report", async () => {
      const before = new Set(readdirSync(downloadDir));
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 15000 }),
        page.getByRole("button", { name: "Export CSV", exact: true }).click(),
      ]);

      const suggested = download.suggestedFilename();
      assert(suggested.endsWith(".csv"), `Expected .csv download, got ${suggested}`);
      assert(suggested.includes("ledger"), `Expected ledger export filename, got ${suggested}`);

      const savePath = join(downloadDir, suggested);
      await download.saveAs(savePath);
      const saved = readFileSync(savePath, "utf8");
      assert(saved.includes("Inventory Ledger Audit"), "CSV missing ledger header");
      assert(saved.includes("Timestamp"), "CSV missing expected columns");

      // Confirm a file was actually written.
      const after = readdirSync(downloadDir).filter((name) => !before.has(name));
      assert(after.length >= 1, "No download file was created");

      assertNoBrowserErrors("Step 5");
    });
  } finally {
    await browser.close().catch(() => {});
    stopDevServer();
    rmSync(downloadDir, { recursive: true, force: true });
  }
}

main()
  .catch((error) => {
    console.error(`E2E error: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  })
  .finally(() => {
    const failed = results.filter((result) => !result.passed);
    if (results.length > 0) {
      console.log(
        `\nDay 6 UI E2E: ${results.length - failed.length}/${results.length} steps passed`,
      );
    }
    if (failed.length > 0) {
      for (const result of failed) {
        console.log(`- FAILED ${result.name}: ${result.detail}`);
      }
      process.exitCode = 1;
    }
  });
