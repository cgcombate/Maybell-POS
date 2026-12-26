// scripts/e2e-day7-full-store.mjs
// Day 7 full store shift E2E & route/navigation audit in Playwright.
// Run with: node scripts/e2e-day7-full-store.mjs
// Watch mode: node scripts/e2e-day7-full-store.mjs --watch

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
  page.on("response", (response) => {
    if (response.url().startsWith(BASE_URL) && response.status() === 404) {
      errors.push(`404 response: ${response.url()}`);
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

async function signIn(page, email, password, expectedPathPrefix) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.locator("#email").waitFor({ state: "visible", timeout: 20000 });
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: 30000,
  });
  const actualPath = new URL(page.url()).pathname;
  assert(
    actualPath.startsWith(expectedPathPrefix),
    `Expected redirect to ${expectedPathPrefix}, got ${page.url()}`,
  );
}

async function signOut(page) {
  await page.getByRole("button", { name: "Sign Out", exact: true }).click();
  await page.waitForURL((url) => url.pathname.startsWith("/login"), {
    timeout: 20000,
  });
}

function parsePesoNumber(text) {
  const cleaned = text.replace(/[^\d.-]/g, "");
  const value = Number(cleaned);
  assert(Number.isFinite(value), `Unable to parse peso amount from "${text}"`);
  return value;
}

async function main() {
  const env = readEnvLocal();
  const adminEmail = env.TEST_ADMIN_EMAIL;
  const adminPassword = env.TEST_ADMIN_PASSWORD;
  const cashierEmail = env.TEST_CASHIER_EMAIL;
  const cashierPassword = env.TEST_CASHIER_PASSWORD;
  assert(adminEmail, "TEST_ADMIN_EMAIL is missing from .env.local");
  assert(adminPassword, "TEST_ADMIN_PASSWORD is missing from .env.local");
  assert(cashierEmail, "TEST_CASHIER_EMAIL is missing from .env.local");
  assert(cashierPassword, "TEST_CASHIER_PASSWORD is missing from .env.local");

  await ensureServer();

  const browser = await chromium.launch(
    WATCH ? { headless: false, slowMo: 600 } : { headless: true },
  );
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  const browserErrors = watchBrowserErrors(page);

  const assertNoBrowserErrors = (stage) => {
    if (browserErrors.length > 0) {
      throw new Error(`Browser errors during ${stage}: ${browserErrors.join(" | ")}`);
    }
  };

  let testSku = "";
  let testProductName = "";
  let initialStock = 0;
  let saleReceiptNo = "";
  let saleTotal = 0;

  try {
    // -----------------------------------------------------------------------
    // 1. Unauthenticated route audit
    // -----------------------------------------------------------------------
    let ok = await runStep("Step 1: Unauthenticated visitors redirect to /login", async () => {
      for (const path of ["/", "/pos", "/dashboard", "/inventory"]) {
        await page.goto(`${BASE_URL}${path}`, { waitUntil: "domcontentloaded" });
        await page.waitForURL((url) => url.pathname === "/login", { timeout: 15000 });
      }
      assertNoBrowserErrors("Step 1");
    });
    if (!ok) return;

    // -----------------------------------------------------------------------
    // 2. Cashier sign-in + route boundaries
    // -----------------------------------------------------------------------
    ok = await runStep(
      "Step 2: Cashier sign-in & route guard (/ -> /pos, admin routes -> /pos)",
      async () => {
        await signIn(page, cashierEmail, cashierPassword, "/pos");

        await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
        await page.waitForURL((url) => url.pathname === "/pos", { timeout: 15000 });

        for (const adminPath of [
          "/dashboard",
          "/inventory",
          "/transfers",
          "/users",
          "/reports",
        ]) {
          await page.goto(`${BASE_URL}${adminPath}`, { waitUntil: "domcontentloaded" });
          await page.waitForURL((url) => url.pathname === "/pos", { timeout: 15000 });
        }

        assertNoBrowserErrors("Step 2");
      },
    );
    if (!ok) return;

    // -----------------------------------------------------------------------
    // 3. Cashier opens shift with ₱2,000.00 float
    // -----------------------------------------------------------------------
    ok = await runStep("Step 3: Cashier opens shift with ₱2,000.00 starting float", async () => {
      // Make sure the POS route has finished rendering after the admin-route
      // guard redirects before deciding whether a leftover shift is open.
      await page.goto(`${BASE_URL}/pos`, { waitUntil: "domcontentloaded" });
      await page
        .getByRole("button", { name: "Recent Receipts", exact: true })
        .waitFor({ state: "visible", timeout: 20000 });

      const closeHeaderBtn = page
        .locator("header")
        .getByRole("button", { name: "Close Shift", exact: true });

      if (await closeHeaderBtn.isVisible().catch(() => false)) {
        // Clean up any leftover open shift before starting the clean cycle.
        await closeHeaderBtn.click();
        const closeDialog = page.getByRole("dialog", { name: "Close Cash Shift", exact: true });
        await closeDialog.waitFor({ state: "visible", timeout: 10000 });
        await closeDialog.getByLabel(/Counted Cash in Drawer/i).fill("0");
        await closeDialog.getByRole("button", { name: "Close Shift", exact: true }).click();
        await closeDialog.getByRole("button", { name: "Done", exact: true }).waitFor({
          state: "visible",
          timeout: 15000,
        });
        await closeDialog.getByRole("button", { name: "Done", exact: true }).click();
        await closeDialog.waitFor({ state: "hidden", timeout: 5000 });
      }

      const floatInput = page.getByLabel(/Starting Cash Float/i);
      await floatInput.waitFor({ state: "visible", timeout: 15000 });
      await floatInput.fill("2000");
      await page.getByRole("button", { name: "Open Shift", exact: true }).click();

      await page.getByLabel("Search products or scan barcode").waitFor({
        state: "visible",
        timeout: 20000,
      });
      const headerText = await page.locator("header").innerText();
      assert(
        headerText.includes("2,000.00"),
        `Expected ₱2,000.00 float in header, got: ${headerText}`,
      );
      assertNoBrowserErrors("Step 3");
    });
    if (!ok) return;

    // -----------------------------------------------------------------------
    // 4. Scan/add product, park cart, resume cart, and verify POS modals
    // -----------------------------------------------------------------------
    ok = await runStep(
      "Step 4: Cashier scans/adds product, parks cart, resumes cart, and opens POS modals",
      async () => {
        // Check Other Branches' Stock modal works cleanly.
        await page.getByRole("button", { name: /Other Branches' Stock/i }).click();
        const otherDialog = page.getByRole("dialog", {
          name: "Other Branches' Stock",
          exact: true,
        });
        await otherDialog.waitFor({ state: "visible", timeout: 10000 });
        await otherDialog.getByRole("button", { name: "Close dialog", exact: true }).click();
        await otherDialog.waitFor({ state: "hidden", timeout: 5000 });

        await page.getByRole("button", { name: "In Stock", exact: true }).click();
        const catalogSection = page.locator("main section").nth(1);
        const catalogRows = catalogSection.locator("table tbody tr");
        const rowCount = await catalogRows.count();
        assert(rowCount > 0, "No in-stock products available in cashier branch");

        const firstRow = catalogRows.first();
        testProductName = (await firstRow.locator("td").nth(0).locator("div").nth(0).innerText()).trim();
        const skuBarcodeLine = (
          await firstRow.locator("td").nth(0).locator("div").nth(1).innerText()
        ).trim();
        const parts = skuBarcodeLine.split("·").map((part) => part.trim());
        testSku = parts[0];
        const scanCode = parts[1] || testSku;

        const stockText = (await firstRow.locator("td").nth(2).innerText()).trim();
        const stockMatch = stockText.match(/(\d+)/);
        assert(stockMatch, `Unable to parse stock count from "${stockText}"`);
        initialStock = Number(stockMatch[1]);
        assert(initialStock >= 1, `Expected positive stock for ${testSku}`);

        // Scan/add via barcode/SKU search + Enter
        const searchBox = page.getByLabel("Search products or scan barcode");
        await searchBox.fill(scanCode);
        await searchBox.press("Enter");

        const cartSection = page.locator("main section").first();
        await cartSection.getByText(testProductName, { exact: true }).waitFor({
          state: "visible",
          timeout: 10000,
        });

        // Park cart
        const holdLabel = `E2E Hold ${Date.now().toString(36).slice(-4)}`;
        await page.getByLabel("Hold cart label").fill(holdLabel);
        await page.getByRole("button", { name: "Hold Cart", exact: true }).click();
        await page.getByText("Cart is empty.").waitFor({ state: "visible", timeout: 10000 });

        // Resume parked cart
        const resumeButton = page.locator(`button[title="Resume ${holdLabel}"]`);
        await resumeButton.waitFor({ state: "visible", timeout: 10000 });
        await resumeButton.click();

        await cartSection.getByText(testProductName, { exact: true }).waitFor({
          state: "visible",
          timeout: 10000,
        });

        const totalDd = cartSection
          .locator("dl div")
          .filter({ has: page.locator("dt", { hasText: /^Total$/ }) })
          .locator("dd");
        saleTotal = parsePesoNumber(await totalDd.innerText());
        assert(saleTotal > 0, `Expected positive sale total, got ${saleTotal}`);

        assertNoBrowserErrors("Step 4");
      },
    );
    if (!ok) return;

    // -----------------------------------------------------------------------
    // 5. Complete cash sale & verify 80mm print media CSS hides UI chrome
    // -----------------------------------------------------------------------
    ok = await runStep(
      "Step 5: Complete cash sale & verify 80mm print media CSS hides UI chrome",
      async () => {
        const tenderedAmount = Math.ceil(saleTotal).toFixed(2);
        await page.getByLabel(/Cash Tendered/i).fill(tenderedAmount);
        await page.getByRole("button", { name: "Complete Sale (F9)", exact: true }).click();

        const receiptDialog = page.getByRole("dialog", { name: "Receipt", exact: true });
        await receiptDialog.waitFor({ state: "visible", timeout: 20000 });

        const receiptText = await receiptDialog.innerText();
        const match = receiptText.match(/S-[A-Z0-9-]+/);
        assert(match, `Could not find receipt number in Receipt dialog: ${receiptText}`);
        saleReceiptNo = match[0];

        // Emulate print media and assert chrome is hidden & 80mm receipt is visible.
        await page.emulateMedia({ media: "print" });
        const printCheck = await page.evaluate(() => {
          const header = document.querySelector("header");
          const main = document.querySelector("main");
          const receiptPrint = document.querySelector(".receipt-print");
          const receiptPaper = receiptPrint?.firstElementChild;
          return {
            headerVisibility: header ? getComputedStyle(header).visibility : null,
            mainVisibility: main ? getComputedStyle(main).visibility : null,
            receiptDisplay: receiptPrint ? getComputedStyle(receiptPrint).display : null,
            receiptVisibility: receiptPrint ? getComputedStyle(receiptPrint).visibility : null,
            receiptWidthPx: receiptPaper ? receiptPaper.getBoundingClientRect().width : 0,
          };
        });
        await page.emulateMedia({ media: "screen" });

        assert(
          printCheck.headerVisibility === "hidden",
          `Expected header hidden in print media, got ${printCheck.headerVisibility}`,
        );
        assert(
          printCheck.mainVisibility === "hidden",
          `Expected main hidden in print media, got ${printCheck.mainVisibility}`,
        );
        assert(
          printCheck.receiptDisplay === "block" && printCheck.receiptVisibility === "visible",
          `Expected .receipt-print visible block in print media, got ${JSON.stringify(printCheck)}`,
        );
        assert(
          printCheck.receiptWidthPx >= 270 && printCheck.receiptWidthPx <= 330,
          `Expected ~80mm (~302px) receipt width, got ${printCheck.receiptWidthPx}px`,
        );

        await receiptDialog.getByRole("button", { name: "Close", exact: true }).click();
        await receiptDialog.waitFor({ state: "hidden", timeout: 5000 });

        // Verify stock decremented by 1 in catalog.
        const searchBox = page.getByLabel("Search products or scan barcode");
        await searchBox.fill(testSku);
        await page.getByRole("button", { name: "All", exact: true }).click();
        const updatedRow = page
          .locator("main section")
          .nth(1)
          .locator("table tbody tr", { hasText: testSku })
          .first();
        const stockAfterSaleText = (await updatedRow.locator("td").nth(2).innerText()).trim();
        const expectedAfterSale = initialStock - 1;
        assert(
          expectedAfterSale === 0
            ? /Out of Stock/i.test(stockAfterSaleText)
            : stockAfterSaleText.includes(String(expectedAfterSale)),
          `Expected stock ${expectedAfterSale} after sale, got "${stockAfterSaleText}"`,
        );

        assertNoBrowserErrors("Step 5");
      },
    );
    if (!ok) return;

    // -----------------------------------------------------------------------
    // 6. Void sale using Admin PIN 1234 & verify stock restored, then close shift
    // -----------------------------------------------------------------------
    ok = await runStep(
      "Step 6: Void sale with Admin PIN 1234 (restoring stock) and close shift",
      async () => {
        await page.getByRole("button", { name: "Recent Receipts", exact: true }).click();
        const recentDialog = page.getByRole("dialog", { name: "Recent Receipts", exact: true });
        await recentDialog.waitFor({ state: "visible", timeout: 10000 });

        const saleRow = recentDialog.locator("tbody tr", { hasText: saleReceiptNo });
        await saleRow.waitFor({ state: "visible", timeout: 10000 });
        await saleRow.getByRole("button", { name: "Void", exact: true }).click();

        const voidDialog = page.getByRole("dialog", { name: "Void Sale", exact: true });
        await voidDialog.waitFor({ state: "visible", timeout: 10000 });
        await voidDialog.getByLabel("Reason").fill("Day 7 E2E full store verification");
        await voidDialog.getByLabel("Admin PIN").fill("1234");
        await voidDialog.getByRole("button", { name: "Void Sale", exact: true }).click();

        await voidDialog.waitFor({ state: "hidden", timeout: 20000 });
        await page
          .getByText(`Receipt ${saleReceiptNo} voided. Stock restored.`)
          .waitFor({ state: "visible", timeout: 15000 });

        // Confirm stock restored to initialStock.
        const restoredRow = page
          .locator("main section")
          .nth(1)
          .locator("table tbody tr", { hasText: testSku })
          .first();
        const restoredText = (await restoredRow.locator("td").nth(2).innerText()).trim();
        assert(
          restoredText.includes(String(initialStock)),
          `Expected restored stock ${initialStock}, got "${restoredText}"`,
        );

        // Close shift with ₱2,000.00 counted cash (voided sale excluded from expected cash).
        await page
          .locator("header")
          .getByRole("button", { name: "Close Shift", exact: true })
          .click();
        const closeDialog = page.getByRole("dialog", { name: "Close Cash Shift", exact: true });
        await closeDialog.waitFor({ state: "visible", timeout: 10000 });
        await closeDialog.getByLabel(/Counted Cash in Drawer/i).fill("2000");
        await closeDialog.getByRole("button", { name: "Close Shift", exact: true }).click();

        await closeDialog.getByRole("button", { name: "Done", exact: true }).waitFor({
          state: "visible",
          timeout: 20000,
        });
        const closeText = await closeDialog.innerText();
        assert(
          closeText.includes("₱2,000.00"),
          `Expected ₱2,000.00 in close shift summary, got: ${closeText}`,
        );
        await closeDialog.getByRole("button", { name: "Done", exact: true }).click();
        await closeDialog.waitFor({ state: "hidden", timeout: 5000 });

        await page.getByText("Open Cash Shift").waitFor({ state: "visible", timeout: 10000 });
        await signOut(page);
        assertNoBrowserErrors("Step 6");
      },
    );
    if (!ok) return;

    // -----------------------------------------------------------------------
    // 7. Admin sign-in, sidebar route audit, /dashboard KPIs & /reports shift audit
    // -----------------------------------------------------------------------
    ok = await runStep(
      "Step 7: Admin sign-in, sidebar navigation audit, /dashboard KPIs & /reports shift check",
      async () => {
        await signIn(page, adminEmail, adminPassword, "/dashboard");

        // Verify root '/' redirects admin to /dashboard
        await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
        await page.waitForURL((url) => url.pathname === "/dashboard", { timeout: 15000 });

        // Confirm /dashboard shows the recent voided transaction and KPIs
        await page
          .locator("main")
          .getByRole("heading", { name: "Dashboard", exact: true })
          .waitFor({
            state: "visible",
            timeout: 15000,
          });
        const dashText = await page.locator("main").innerText();
        assert(
          dashText.includes(saleReceiptNo),
          `Expected /dashboard Recent Transactions to include ${saleReceiptNo}`,
        );
        assert(
          dashText.includes("NET REVENUE") || dashText.toUpperCase().includes("NET REVENUE"),
          "Dashboard missing Net Revenue KPI",
        );

        // Audit every Admin sidebar link resolves cleanly with zero 404s
        const sidebarLinks = [
          { label: "Dashboard", path: "/dashboard", heading: "Dashboard" },
          { label: "Inventory", path: "/inventory", heading: "Inventory" },
          { label: "Stock Transfers", path: "/transfers", heading: "Stock Transfers" },
          { label: "Users", path: "/users", heading: "Users" },
          { label: "Reports", path: "/reports", heading: "Reports" },
        ];

        for (const item of sidebarLinks) {
          await page.locator("aside nav").getByRole("link", { name: item.label, exact: true }).click();
          await page.waitForURL((url) => url.pathname === item.path, { timeout: 15000 });
          await page
            .getByRole("heading", { name: item.heading, exact: true })
            .first()
            .waitFor({ state: "visible", timeout: 15000 });
        }

        // We are now on /reports — verify the closed shift appears in Cash Shifts Audit
        const shiftsCard = page.locator("main section", {
          has: page.getByRole("heading", { name: /Cash Shifts Audit/i }),
        });
        await shiftsCard.waitFor({ state: "visible", timeout: 10000 });
        const closedShiftRow = shiftsCard
          .locator("tbody tr", { hasText: "₱2,000.00" })
          .filter({ hasText: /Closed/i })
          .first();
        await closedShiftRow.waitFor({ state: "visible", timeout: 10000 });
        const closedRowText = await closedShiftRow.innerText();
        assert(
          /Balanced/i.test(closedRowText),
          `Expected Balanced closed shift row with ₱2,000.00, got: ${closedRowText}`,
        );

        assertNoBrowserErrors("Step 7");
      },
    );
  } finally {
    await browser.close().catch(() => {});
    stopDevServer();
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
        `\nDay 7 Full Store E2E: ${results.length - failed.length}/${results.length} steps passed`,
      );
    }
    if (failed.length > 0) {
      for (const result of failed) {
        console.log(`- FAILED ${result.name}: ${result.detail}`);
      }
      process.exitCode = 1;
    }
  });
