// scripts/e2e-day5-dashboard.mjs
// Playwright browser verification for the Day 5 /dashboard UI.
// Run with: node scripts/e2e-day5-dashboard.mjs
// Watch mode: node scripts/e2e-day5-dashboard.mjs --watch

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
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

async function poll(fn, label, timeout = 15000, interval = 150) {
  const deadline = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw new Error(
    `Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ""}`,
  );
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

async function waitForDashboardReady(page) {
  await page.getByRole("heading", { name: "Dashboard", exact: true }).first().waitFor({
    state: "visible",
    timeout: 20000,
  });
  await page.locator("main svg.recharts-surface").first().waitFor({
    state: "visible",
    timeout: 15000,
  });
  assert(
    !(await page.locator("main").innerText()).includes("Could not load dashboard"),
    "Dashboard showed a load error",
  );
}

async function main() {
  const env = readEnvLocal();
  const adminEmail = env.TEST_ADMIN_EMAIL;
  const adminPassword = env.TEST_ADMIN_PASSWORD;
  assert(adminEmail, "TEST_ADMIN_EMAIL is missing from .env.local");
  assert(adminPassword, "TEST_ADMIN_PASSWORD is missing from .env.local");

  await ensureServer();

  const browser = await chromium.launch(
    WATCH ? { headless: false, slowMo: 600 } : { headless: true },
  );
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();

  await context.addInitScript(() => {
    window.addEventListener("unhandledrejection", (event) => {
      console.error(
        "UNHANDLED_REJECTION",
        event.reason && event.reason.message ? event.reason.message : String(event.reason),
      );
    });
  });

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
      await page.locator("aside").waitFor({ state: "visible", timeout: 15000 });
      assertNoBrowserErrors("Step 1");
    });
    if (!ok) return;

    ok = await runStep(
      "Step 2: Dashboard KPIs, Recharts SVG, toolbar and operational tables render",
      async () => {
        await waitForDashboardReady(page);

        const mainText = await page.locator("main").innerText();
        for (const label of [
          "Net Revenue",
          "Completed Transactions",
          "Average Ticket",
          "Voided Sales",
          "Low-Stock SKUs",
          "Open Transfers",
        ]) {
          assert(
            await page.locator("main").getByText(label, { exact: true }).first().isVisible(),
            `KPI card "${label}" is not visible`,
          );
        }
        assert(mainText.includes("₱"), "Dashboard does not render ₱ currency values");

        const chartSvg = page.locator("main svg.recharts-surface").first();
        await chartSvg.waitFor({ state: "visible", timeout: 15000 });
        const chartText = (await chartSvg.textContent()) ?? "";
        assert(chartText.includes("₱"), "Recharts Y-axis is missing ₱ labels");
        const axisTicks = await chartSvg.locator(".recharts-cartesian-axis-tick").count();
        assert(axisTicks >= 2, `Chart axis ticks missing (found ${axisTicks})`);
        // With zero completed sales in range the chart renders its axes and an
        // empty bar layer (no rectangles). When revenue data exists, bars must
        // be drawn.
        const completedValue = await page
          .locator("main section")
          .filter({ hasText: "Completed Transactions" })
          .first()
          .locator("p")
          .nth(1)
          .innerText();
        const completedCount = Number(completedValue.replace(/,/g, "").trim());
        const bars = chartSvg.locator(".recharts-bar-rectangle");
        if (Number.isFinite(completedCount) && completedCount > 0) {
          await poll(async () => (await bars.count()) > 0, "Recharts bars to render");
          const barCount = await bars.count();
          assert(barCount > 0, "Recharts bar series did not render any bars");
        } else {
          assert(
            (await chartSvg.locator(".recharts-bar").count()) > 0,
            "Recharts bar series layer is missing",
          );
        }

        assert(
          await page.locator('main select[name="branch"]').isVisible(),
          "Branch selector is not visible",
        );
        assert(
          await page.locator('main select[name="range"]').isVisible(),
          "Range selector is not visible",
        );
        assert(
          await page.locator("main [data-live-status]").first().isVisible(),
          "Live Realtime status indicator is not visible",
        );
        assert(
          await page.getByRole("button", { name: "Refresh", exact: true }).isVisible(),
          "Refresh button is not visible",
        );

        await page
          .locator("main")
          .getByRole("heading", { name: "Branch Revenue", exact: true })
          .waitFor({ state: "visible" });
        await page
          .locator("main")
          .getByRole("heading", { name: "Low-Stock Alerts", exact: true })
          .waitFor({ state: "visible" });
        await page
          .locator("main")
          .getByRole("heading", { name: "Top-Selling Products", exact: true })
          .waitFor({ state: "visible" });
        await page
          .locator("main")
          .getByRole("heading", { name: "Recent Transactions", exact: true })
          .waitFor({ state: "visible" });

        const cardFor = (title) =>
          page
            .locator("main section")
            .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
            .first();

        const lowStockCard = cardFor("Low-Stock Alerts");
        const lowStockTable = lowStockCard.locator("table");
        if ((await lowStockTable.count()) > 0) {
          await lowStockTable.waitFor({ state: "visible", timeout: 10000 });
          const lowStockHeaders = (await lowStockTable.locator("thead").innerText()).toUpperCase();
          for (const header of ["BRANCH", "PRODUCT", "SKU", "STOCK", "MIN", "STATUS"]) {
            assert(
              lowStockHeaders.includes(header),
              `Low-stock table missing header "${header}"`,
            );
          }
          assert(
            (await lowStockTable.locator("tbody tr").count()) > 0,
            "Low-stock table has no rows",
          );
        } else {
          assert(
            await lowStockCard.getByText("No low-stock items for this selection.").isVisible(),
            "Low-stock empty state is not visible",
          );
        }

        const topCard = cardFor("Top-Selling Products");
        const topTable = topCard.locator("table");
        if ((await topTable.count()) > 0) {
          await topTable.waitFor({ state: "visible", timeout: 10000 });
          const topHeaders = (await topTable.locator("thead").innerText()).toUpperCase();
          for (const header of ["PRODUCT", "SKU", "UNITS", "REVENUE"]) {
            assert(topHeaders.includes(header), `Top products table missing header "${header}"`);
          }
          assert(
            (await topTable.locator("tbody tr").count()) > 0,
            "Top-Selling Products table has no rows",
          );
        } else {
          assert(
            await topCard
              .getByText("No completed sales in this range.")
              .first()
              .isVisible(),
            "Top-Selling Products empty state is not visible",
          );
        }

        const recentCard = cardFor("Recent Transactions");
        const recentTable = recentCard.locator("table");
        if ((await recentTable.count()) > 0) {
          await recentTable.waitFor({ state: "visible", timeout: 10000 });
          const recentHeaders = (await recentTable.locator("thead").innerText()).toUpperCase();
          for (const header of ["REF #", "TIME", "BRANCH", "PAYMENT", "TOTAL", "STATUS"]) {
            assert(
              recentHeaders.includes(header),
              `Recent transactions table missing header "${header}"`,
            );
          }
          assert(
            (await recentTable.locator("tbody tr").count()) > 0,
            "Recent Transactions table has no rows",
          );
        } else {
          assert(
            await recentCard
              .getByText("No transactions in this range.")
              .isVisible(),
            "Recent Transactions empty state is not visible",
          );
        }

        assertNoBrowserErrors("Step 2");
      },
    );
    if (!ok) return;

    ok = await runStep("Step 3: Switch date range to 30d and back to 7d", async () => {
      const rangeSelect = page.locator('main select[name="range"]');
      await rangeSelect.selectOption("30d");
      await page.waitForURL(
        (url) => url.pathname === "/dashboard" && url.searchParams.get("range") === "30d",
        { timeout: 20000 },
      );
      await waitForDashboardReady(page);
      await poll(
        async () => (await rangeSelect.inputValue()) === "30d",
        "range selector to reflect 30d",
      );
      assert(
        (await page.locator("main").innerText()).includes("30 Days"),
        "Subtitle did not update to 30 Days",
      );

      await rangeSelect.selectOption("7d");
      await page.waitForURL(
        (url) => url.pathname === "/dashboard" && !url.searchParams.has("range"),
        { timeout: 20000 },
      );
      await waitForDashboardReady(page);
      assertNoBrowserErrors("Step 3");
    });
    if (!ok) return;

    ok = await runStep(
      "Step 4: Filter by specific branch (Payment Methods panel) then back to All Branches",
      async () => {
        const branchSelect = page.locator('main select[name="branch"]');
        const options = await branchSelect
          .locator("option")
          .evaluateAll((nodes) => nodes.map((node) => node.value));
        const specific = options.find((value) => value && value !== "all");
        assert(specific, "No specific branch option available");

        await branchSelect.selectOption(specific);
        await page.waitForURL(
          (url) => url.pathname === "/dashboard" && url.searchParams.get("branch") === specific,
          { timeout: 20000 },
        );
        await waitForDashboardReady(page);
        await page
          .locator("main")
          .getByRole("heading", { name: "Payment Methods", exact: true })
          .waitFor({ state: "visible", timeout: 15000 });
        await poll(
          async () => (await branchSelect.inputValue()) === specific,
          "branch selector to reflect selected branch",
        );

        await branchSelect.selectOption("all");
        await page.waitForURL(
          (url) => url.pathname === "/dashboard" && !url.searchParams.has("branch"),
          { timeout: 20000 },
        );
        await waitForDashboardReady(page);
        await page
          .locator("main")
          .getByRole("heading", { name: "Branch Revenue", exact: true })
          .waitFor({ state: "visible", timeout: 15000 });

        await page.getByRole("button", { name: "Refresh", exact: true }).click();
        await sleep(500);
        await waitForDashboardReady(page);
        assertNoBrowserErrors("Step 4");
      },
    );
  } finally {
    await browser.close().catch(() => {});
    stopDevServer();
  }
}

main()
  .catch((error) => {
    console.error(
      `E2E error: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  })
  .finally(() => {
    const failed = results.filter((result) => !result.passed);
    if (results.length > 0) {
      console.log(
        `\nDay 5 UI E2E: ${results.length - failed.length}/${results.length} steps passed`,
      );
    }
    if (failed.length > 0) {
      for (const result of failed) {
        console.log(`- FAILED ${result.name}: ${result.detail}`);
      }
      process.exitCode = 1;
    }
  });
