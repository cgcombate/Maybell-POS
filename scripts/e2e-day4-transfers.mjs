// scripts/e2e-day4-transfers.mjs
// Playwright browser verification for the Day 4 /transfers UI.
// Run with: node scripts/e2e-day4-transfers.mjs

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASE_URL = "http://localhost:3000";
const ENV_PATH = resolve(ROOT, ".env.local");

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

async function poll(fn, label, timeout = 20000, interval = 150) {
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
    const text = String(chunk);
    logs.push(text);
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

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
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
      throw new Error(
        `Browser errors detected during ${stage}: ${browserErrors.join(" | ")}`,
      );
    }
  };

  let newRef = "";
  let sourceOption = null;
  let destOption = null;
  let productOption = null;

  try {
    // -----------------------------------------------------------------------
    // Step 1: Login
    // -----------------------------------------------------------------------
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
      assert(
        (await page.locator("aside").innerText()).includes("Stock Transfers"),
        "Admin shell navigation did not render",
      );
      assertNoBrowserErrors("Step 1");
    });
    if (!ok) return;

    // -----------------------------------------------------------------------
    // Step 2: Open /transfers
    // -----------------------------------------------------------------------
    ok = await runStep("Step 2: Open /transfers and confirm table + filter bar", async () => {
      await page.goto(`${BASE_URL}/transfers`, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "Stock Transfers" }).first().waitFor({
        state: "visible",
        timeout: 20000,
      });

      const filterBar = page.locator("form").filter({ hasText: "Branch" }).filter({
        hasText: "Ref #",
      });
      await filterBar.waitFor({ state: "visible" });
      assert(
        await filterBar.locator('select[name="branch"]').isVisible(),
        "Branch filter is not visible",
      );
      assert(
        await filterBar.locator('input[name="q"]').isVisible(),
        "Reference number search is not visible",
      );
      assert(
        await filterBar.getByRole("button", { name: "Apply", exact: true }).isVisible(),
        "Filter Apply button is not visible",
      );

      for (const tab of ["All", "Pending", "In Transit", "Received"]) {
        assert(
          await page.getByRole("link", { name: new RegExp(`^${tab}\\b`) }).first().isVisible(),
          `Status tab "${tab}" is not visible`,
        );
      }

      const transferTable = page.locator("main table").first();
      await transferTable.waitFor({ state: "visible" });
      assert(
        /ref\s*#/i.test(await transferTable.locator("thead").innerText()),
        "Transfers table header is missing",
      );
      assert(
        !(await page.locator("main").innerText()).includes("Could not load transfers"),
        "Transfers page showed a load error",
      );
      assertNoBrowserErrors("Step 2");
    });
    if (!ok) return;

    // -----------------------------------------------------------------------
    // Step 3: Create transfer
    // -----------------------------------------------------------------------
    ok = await runStep("Step 3: Create transfer (Pending)", async () => {
      const existingRefs = new Set(
        await page
          .locator("main table tbody tr td:first-child")
          .evaluateAll((cells) =>
            cells.map((cell) =>
              ((cell instanceof HTMLElement ? cell.innerText : cell.textContent) ?? "")
                .trim()
                .split(/\r?\n/)[0],
            ),
          ),
      );

      await page.getByRole("button", { name: "New Transfer", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor({ state: "visible" });
      assert(
        (await dialog.innerText()).includes("New Stock Transfer"),
        "New Transfer dialog did not open",
      );

      const selectForLabel = (text) =>
        dialog.locator("label").filter({ hasText: text }).locator("select").first();

      const sourceSelect = selectForLabel("Source Branch");
      const destSelect = selectForLabel("Destination Branch");
      const productSelect = selectForLabel("Product 1");
      const qtyInput = dialog
        .locator("label")
        .filter({ hasText: "Qty" })
        .locator("input")
        .first();

      const collectOptions = (select) =>
        select.locator("option").evaluateAll((options) =>
          options
            .filter((option) => !option.disabled && option.value)
            .map((option) => ({
              value: option.value,
              label: (option.textContent ?? "").trim(),
            })),
        );

      const branches = await collectOptions(sourceSelect);
      assert(branches.length >= 2, `Expected at least 2 branches, found ${branches.length}`);

      for (const candidate of branches) {
        await sourceSelect.selectOption(candidate.value);
        await sleep(250);

        const destOptions = await collectOptions(destSelect);
        const productOptions = await collectOptions(productSelect);

        if (destOptions.length > 0 && productOptions.length > 0) {
          sourceOption = candidate;
          destOption = destOptions[0];
          productOption = productOptions[0];
          break;
        }
      }

      assert(
        sourceOption && destOption && productOption,
        "No source branch with available stock and a distinct destination branch was found",
      );
      assert(sourceOption.value !== destOption.value, "Source and destination branches match");

      await destSelect.selectOption(destOption.value);
      await productSelect.selectOption(productOption.value);
      await page.waitForTimeout(150);

      const qtyValue = await qtyInput.inputValue();
      if (qtyValue !== "1") await qtyInput.fill("1");
      assert((await qtyInput.inputValue()) === "1", "Transfer quantity is not 1");
      const maxAttr = Number(await qtyInput.getAttribute("max"));
      assert(maxAttr >= 1, `Quantity max attribute should be >= 1, got ${maxAttr}`);

      await dialog.getByRole("button", { name: "Create Transfer", exact: true }).click();

      try {
        await dialog.waitFor({ state: "hidden", timeout: 20000 });
      } catch {
        const alerts = await dialog.locator('[role="alert"]').allTextContents().catch(() => []);
        throw new Error(`Create dialog stayed open. Alerts: ${alerts.join(" | ") || "none"}`);
      }

      newRef = await poll(
        async () => {
          const refs = await page
            .locator("main table tbody tr td:first-child")
            .evaluateAll((cells) =>
              cells.map((cell) =>
                ((cell instanceof HTMLElement ? cell.innerText : cell.textContent) ?? "")
                  .trim()
                  .split(/\r?\n/)[0],
              ),
            );
          return refs.find((ref) => ref.startsWith("TR-") && !existingRefs.has(ref)) ?? null;
        },
        "new transfer row after creation",
      );

      const row = page.locator("main table tbody tr").filter({ hasText: newRef }).first();
      await row.waitFor({ state: "visible" });
      assert(
        await row.getByText("Pending", { exact: true }).first().isVisible(),
        `New transfer ${newRef} does not show Pending status`,
      );
      assert(
        await row.getByRole("button", { name: "Dispatch", exact: true }).isVisible(),
        `New transfer ${newRef} is missing Dispatch action`,
      );
      assertNoBrowserErrors("Step 3");
    });
    if (!ok) return;

    // -----------------------------------------------------------------------
    // Step 4: Dispatch
    // -----------------------------------------------------------------------
    ok = await runStep("Step 4: Dispatch transfer (In Transit)", async () => {
      const row = page.locator("main table tbody tr").filter({ hasText: newRef }).first();
      await row.getByRole("button", { name: "Dispatch", exact: true }).click();

      await poll(async () => {
        const currentRow = page
          .locator("main table tbody tr")
          .filter({ hasText: newRef })
          .first();
        const badge = await currentRow.getByText("In Transit", { exact: true }).first().isVisible();
        const receiveButton = await currentRow
          .getByRole("button", { name: "Confirm Receive", exact: true })
          .isVisible();
        return badge && receiveButton;
      }, `transfer ${newRef} to show In Transit`);

      assertNoBrowserErrors("Step 4");
    });
    if (!ok) return;

    // -----------------------------------------------------------------------
    // Step 5: Confirm Receive
    // -----------------------------------------------------------------------
    ok = await runStep("Step 5: Confirm Receive (Received)", async () => {
      const row = page.locator("main table tbody tr").filter({ hasText: newRef }).first();
      await row.getByRole("button", { name: "Confirm Receive", exact: true }).click();

      await poll(async () => {
        const currentRow = page
          .locator("main table tbody tr")
          .filter({ hasText: newRef })
          .first();
        const badge = await currentRow.getByText("Received", { exact: true }).first().isVisible();
        const viewButton = await currentRow
          .getByRole("button", { name: "View / Print Slip", exact: true })
          .isVisible();
        return badge && viewButton;
      }, `transfer ${newRef} to show Received`);

      assertNoBrowserErrors("Step 5");
    });
    if (!ok) return;

    // -----------------------------------------------------------------------
    // Step 6: View / print slip + print media check
    // -----------------------------------------------------------------------
    await runStep("Step 6: View / Print Slip + A4 print media visibility", async () => {
      const row = page.locator("main table tbody tr").filter({ hasText: newRef }).first();
      await row.getByRole("button", { name: "View / Print Slip", exact: true }).click();

      const dialog = page.getByRole("dialog");
      await dialog.waitFor({ state: "visible", timeout: 10000 });
      const dialogText = await dialog.innerText();

      assert(dialogText.includes(newRef), `Detail modal is missing reference ${newRef}`);

      const sourceName = sourceOption.label.replace(/\s*\([^)]*\)\s*$/, "").trim();
      const destName = destOption.label.replace(/\s*\([^)]*\)\s*$/, "").trim();
      const productName = productOption.label
        .replace(/\s*·\s*avail\b.*$/, "")
        .split(" — ")
        .slice(1)
        .join(" — ")
        .trim();

      assert(dialogText.includes(sourceName), `Detail modal is missing source branch ${sourceName}`);
      assert(dialogText.includes(destName), `Detail modal is missing destination branch ${destName}`);
      assert(dialogText.includes(productName), `Detail modal is missing product ${productName}`);
      assert(
        /[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} (AM|PM)/.test(dialogText),
        "Detail modal is missing formatted timestamps",
      );
      assert(
        dialogText.includes("Dispatched") &&
          dialogText.includes("Received") &&
          dialogText.includes("Created"),
        "Detail modal is missing audit timestamps",
      );

      await page.emulateMedia({ media: "print" });

      const slip = page.locator(".transfer-slip-print");
      await slip.waitFor({ state: "visible", timeout: 10000 });
      assert(await slip.isVisible(), "Transfer slip is not visible under print media");

      const slipText = await slip.innerText();
      assert(slipText.includes(newRef), "Printable slip is missing the reference number");
      assert(slipText.includes(sourceName), "Printable slip is missing the source branch");
      assert(slipText.includes(destName), "Printable slip is missing the destination branch");
      assert(slipText.includes(productName), "Printable slip is missing the line item");

      const asideVisible = await page.locator("aside").isVisible();
      const navVisible = await page.locator("aside nav").isVisible();
      assert(!asideVisible, "Admin sidebar is still visible under print media");
      assert(!navVisible, "Admin navigation is still visible under print media");

      const chromeStyles = await page.evaluate(() => {
        const aside = document.querySelector("aside");
        const nav = document.querySelector("aside nav");
        if (!aside || !nav) return null;
        const asideStyle = getComputedStyle(aside);
        const navStyle = getComputedStyle(nav);
        return {
          asideDisplay: asideStyle.display,
          asideVisibility: asideStyle.visibility,
          navDisplay: navStyle.display,
          navVisibility: navStyle.visibility,
        };
      });
      assert(chromeStyles, "Could not inspect admin chrome styles");
      assert(
        chromeStyles.asideDisplay === "none" ||
          chromeStyles.asideVisibility === "hidden" ||
          chromeStyles.navDisplay === "none" ||
          chromeStyles.navVisibility === "hidden",
        `Admin chrome is not hidden in print CSS: ${JSON.stringify(chromeStyles)}`,
      );

      await page.emulateMedia({ media: "screen" });
      assertNoBrowserErrors("Step 6");
    });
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
      console.log(`\nDay 4 UI E2E: ${results.length - failed.length}/${results.length} steps passed`);
    }
    if (failed.length > 0) {
      for (const result of failed) {
        console.log(`- FAILED ${result.name}: ${result.detail}`);
      }
      process.exitCode = 1;
    }
  });
