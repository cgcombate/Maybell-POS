// scripts/e2e-responsiveness.mjs
// Full responsiveness audit (viewport layouts + interaction speed/loaders) in Playwright.
// Run with: node scripts/e2e-responsiveness.mjs
// Watch mode: node scripts/e2e-responsiveness.mjs --watch

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASE_URL = "http://localhost:3000";
const ENV_PATH = resolve(ROOT, ".env.local");
const WATCH = process.argv.includes("--watch");

const VIEWPORTS = {
  phone: { width: 390, height: 844 },
  tablet: { width: 768, height: 1024 },
  laptop: { width: 1366, height: 768 },
  desktop: { width: 1440, height: 900 },
};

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

async function createStorageState(browser, email, password, expectedPathPrefix) {
  const context = await browser.newContext({ viewport: VIEWPORTS.desktop });
  const page = await context.newPage();
  const errors = watchBrowserErrors(page);
  try {
    await signIn(page, email, password, expectedPathPrefix);
    assert(
      errors.length === 0,
      `Browser errors during auth bootstrap: ${errors.join(" | ")}`,
    );
    return await context.storageState();
  } finally {
    await context.close().catch(() => {});
  }
}

async function waitForMainReady(page, path) {
  if (path === "/login") {
    await page.locator("#email").waitFor({ state: "visible", timeout: 30000 });
  } else if (path === "/pos") {
    await page.waitForFunction(
      () =>
        Boolean(
          document.querySelector('input[aria-label="Search products or scan barcode"]'),
        ) || /open cash shift/i.test(document.body.innerText),
      null,
      { timeout: 30000 },
    );
  } else {
    await page.locator("main").waitFor({ state: "visible", timeout: 30000 });
    await page
      .locator("main h1, main h2")
      .first()
      .waitFor({ state: "visible", timeout: 30000 });
    // Give client-only widgets (charts, live status) one beat to hydrate.
    await page.waitForTimeout(200);
  }
  await page.evaluate(
    () =>
      new Promise((resolvePromise) => {
        requestAnimationFrame(() => requestAnimationFrame(resolvePromise));
      }),
  );
}

/**
 * Collects layout measurements for the current page:
 *  - document horizontal overflow
 *  - non-table controls clipped horizontally or with too-small targets
 *  - tables that overflow the viewport without a scrollable ancestor
 *  - header/sidebar/main geometry
 *  - open dialog geometry and dialog control clipping
 */
async function collectLayoutAudit(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const isVisible = (el) => {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const inScrollingContainer = (el, stopAt = document.body) => {
      if (el.closest("table")) return true;
      let parent = el.parentElement;
      while (parent && parent !== stopAt && parent !== document.documentElement) {
        const style = getComputedStyle(parent);
        const scrollsX =
          /(auto|scroll)/.test(style.overflowX) &&
          parent.scrollWidth > parent.clientWidth + 1;
        const scrollsY =
          /(auto|scroll)/.test(style.overflowY) &&
          parent.scrollHeight > parent.clientHeight + 1 &&
          parent.scrollWidth > parent.clientWidth + 1;
        if (scrollsX || scrollsY) return true;
        parent = parent.parentElement;
      }
      return false;
    };

    const labelFor = (el) =>
      (
        el.getAttribute("aria-label") ||
        el.textContent ||
        el.getAttribute("placeholder") ||
        el.tagName
      )
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 60);

    const targetFor = (el) => {
      if (
        el.tagName === "INPUT" &&
        (el.getAttribute("type") === "checkbox" ||
          el.getAttribute("type") === "radio")
      ) {
        return el.closest("label") ?? el;
      }
      return el;
    };

    const controls = Array.from(
      document.querySelectorAll("button, a[href], select, input, textarea"),
    )
      .filter((el) => isVisible(el) && !inScrollingContainer(el))
      .map((el) => {
        const rect = targetFor(el).getBoundingClientRect();
        return {
          tag: el.tagName.toLowerCase(),
          label: labelFor(el),
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        };
      });

    const clippedControls = controls.filter(
      (control) =>
        control.left < -1 ||
        control.right > vw + 1 ||
        control.width < 20 ||
        control.height < 20,
    );

    const tables = Array.from(document.querySelectorAll("table"))
      .filter(isVisible)
      .map((table) => {
        const rect = table.getBoundingClientRect();
        return {
          right: rect.right,
          width: rect.width,
          scrollable: inScrollingContainer(table),
        };
      });
    const unscrollableTables = tables.filter(
      (table) => table.right > vw + 1 && !table.scrollable,
    );

    const aside = document.querySelector("aside");
    const main = document.querySelector("main");
    const dialog = document.querySelector('[role="dialog"]');

    let dialogAudit = null;
    if (dialog && isVisible(dialog)) {
      const dialogRect = dialog.getBoundingClientRect();
      const dialogControls = Array.from(
        dialog.querySelectorAll("button, a[href], select, input, textarea"),
      )
        .filter((el) => isVisible(el) && !inScrollingContainer(el, dialog))
        .map((el) => {
          const rect = targetFor(el).getBoundingClientRect();
          return {
            tag: el.tagName.toLowerCase(),
            label: labelFor(el),
            left: rect.left,
            right: rect.right,
            width: rect.width,
            height: rect.height,
          };
        });
      dialogAudit = {
        left: dialogRect.left,
        right: dialogRect.right,
        top: dialogRect.top,
        width: dialogRect.width,
        height: dialogRect.height,
        clippedControls: dialogControls.filter(
          (control) =>
            control.left < -1 ||
            control.right > vw + 1 ||
            control.width < 20 ||
            control.height < 20,
        ),
      };
    }

    return {
      vw,
      vh,
      docScrollWidth: document.documentElement.scrollWidth,
      docOverflow: document.documentElement.scrollWidth - vw,
      clippedControls,
      tableCount: tables.length,
      unscrollableTables,
      asideRect: aside && isVisible(aside) ? aside.getBoundingClientRect().toJSON() : null,
      mainRect: main ? main.getBoundingClientRect().toJSON() : null,
      dialogAudit,
    };
  });
}

function assertLayout(audit, contextLabel) {
  assert(
    audit.docOverflow <= 1,
    `${contextLabel}: horizontal page overflow (${audit.docOverflow}px; scrollWidth ${audit.docScrollWidth} > innerWidth ${audit.vw})`,
  );
  assert(
    audit.clippedControls.length === 0,
    `${contextLabel}: clipped/undersized controls: ${audit.clippedControls
      .slice(0, 4)
      .map(
        (c) =>
          `${c.tag}[${c.label}] x=${c.left.toFixed(0)}..${c.right.toFixed(0)} ${c.width.toFixed(0)}x${c.height.toFixed(0)}`,
      )
      .join(" | ")}`,
  );
  assert(
    audit.unscrollableTables.length === 0,
    `${contextLabel}: ${audit.unscrollableTables.length} table(s) overflow viewport without scroll container`,
  );
  if (audit.dialogAudit) {
    const dialog = audit.dialogAudit;
    assert(
      dialog.left >= -1 && dialog.right <= audit.vw + 1,
      `${contextLabel}: open dialog clipped horizontally (${dialog.left.toFixed(0)}..${dialog.right.toFixed(0)} vs 0..${audit.vw})`,
    );
    assert(
      dialog.top >= -1,
      `${contextLabel}: open dialog clipped at top (top=${dialog.top.toFixed(0)})`,
    );
    assert(
      dialog.clippedControls.length === 0,
      `${contextLabel}: clipped/undersized dialog controls: ${dialog.clippedControls
        .slice(0, 4)
        .map(
          (c) =>
            `${c.tag}[${c.label}] x=${c.left.toFixed(0)}..${c.right.toFixed(0)} ${c.width.toFixed(0)}x${c.height.toFixed(0)}`,
        )
        .join(" | ")}`,
    );
  }
}

async function auditAdminNav(page, viewportWidth) {
  const aside = page.locator("aside").first();
  const main = page.locator("main").first();

  if (viewportWidth < 1024) {
    const openButton = page.getByRole("button", {
      name: "Open navigation",
      exact: true,
    });
    assert(
      await openButton.isVisible().catch(() => false),
      `Admin header is missing an "Open navigation" toggle at ${viewportWidth}px`,
    );
    assert(
      !(await aside.isVisible().catch(() => false)),
      `Admin sidebar should be collapsed by default at ${viewportWidth}px`,
    );
    const mainBox = await main.boundingBox();
    assert(
      mainBox && mainBox.width >= viewportWidth * 0.9,
      `Admin main content is squeezed at ${viewportWidth}px (width ${mainBox?.width ?? 0})`,
    );
    assert(
      mainBox.x >= -1 && mainBox.x + mainBox.width <= viewportWidth + 1,
      `Admin main content exceeds viewport at ${viewportWidth}px`,
    );

    await openButton.click();
    const navLink = page
      .locator("aside nav")
      .getByRole("link", { name: "Dashboard", exact: true });
    await navLink.waitFor({ state: "visible", timeout: 5000 });
    const asideBox = await aside.boundingBox();
    assert(
      asideBox &&
        asideBox.x >= -1 &&
        asideBox.x + asideBox.width <= viewportWidth + 1,
      `Admin drawer exceeds viewport bounds at ${viewportWidth}px`,
    );

    const linkBoxes = await page.locator("aside nav a").evaluateAll((links) =>
      links.map((link) => {
        const rect = link.getBoundingClientRect();
        return {
          text: (link.textContent ?? "").trim(),
          left: rect.left,
          right: rect.right,
          height: rect.height,
        };
      }),
    );
    const badLinks = linkBoxes.filter(
      (link) =>
        link.left < -1 ||
        link.right > viewportWidth + 1 ||
        link.height < 24,
    );
    assert(
      linkBoxes.length > 0 && badLinks.length === 0,
      `Admin drawer links clipped/too small: ${JSON.stringify(badLinks)}`,
    );

    const closeButton = page.getByRole("button", {
      name: "Close navigation",
      exact: true,
    });
    assert(
      await closeButton.isVisible().catch(() => false),
      "Admin drawer should expose a Close navigation control",
    );
    await closeButton.click();
    await aside.waitFor({ state: "hidden", timeout: 5000 });
  } else {
    assert(
      await aside.isVisible().catch(() => false),
      `Desktop admin sidebar should be visible at ${viewportWidth}px`,
    );
    const asideBox = await aside.boundingBox();
    const mainBox = await main.boundingBox();
    assert(
      asideBox && mainBox && mainBox.x >= asideBox.x + asideBox.width - 1,
      `Desktop admin sidebar overlaps or squeezes main content at ${viewportWidth}px`,
    );
  }
}

async function auditOpenDialog(page, trigger, dialogName) {
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: dialogName, exact: true });
  await dialog.waitFor({ state: "visible", timeout: 10000 });
  const audit = await collectLayoutAudit(page);
  assert(audit.dialogAudit, `Expected "${dialogName}" dialog to be open`);
  assertLayout(audit, `dialog "${dialogName}"`);
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await dialog.waitFor({ state: "hidden", timeout: 5000 });
}

async function auditAdminRoutes(
  browser,
  adminState,
  viewportName,
  viewport,
  routeChecks,
) {
  const context = await browser.newContext({
    viewport,
    storageState: adminState,
  });
  const page = await context.newPage();
  const errors = watchBrowserErrors(page);

  try {
    for (const route of routeChecks) {
      await runStep(
        `[${viewportName} ${viewport.width}x${viewport.height}] Admin ${route.path} layout`,
        async () => {
          errors.length = 0;
          await page.goto(`${BASE_URL}${route.path}`, {
            waitUntil: "domcontentloaded",
          });
          await waitForMainReady(page, route.path);
          const audit = await collectLayoutAudit(page);
          assertLayout(audit, `${viewportName} ${route.path}`);
          await auditAdminNav(page, viewport.width);

          if (route.dialogs) {
            for (const dialog of route.dialogs) {
              await auditOpenDialog(
                page,
                page.getByRole("button", { name: dialog.trigger, exact: true }).first(),
                dialog.name,
              );
            }
            const afterDialogs = await collectLayoutAudit(page);
            assertLayout(afterDialogs, `${viewportName} ${route.path} after dialogs`);
          }

          assert(
            errors.length === 0,
            `Browser errors on ${viewportName} ${route.path}: ${errors.join(" | ")}`,
          );
        },
      );
    }
  } finally {
    await context.close().catch(() => {});
  }
}

async function auditLoginRoute(browser, viewportName, viewport) {
  await runStep(
    `[${viewportName} ${viewport.width}x${viewport.height}] /login layout`,
    async () => {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const errors = watchBrowserErrors(page);
      try {
        await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
        await waitForMainReady(page, "/login");
        const audit = await collectLayoutAudit(page);
        assertLayout(audit, `${viewportName} /login`);
        const signInButton = page.getByRole("button", {
          name: "Sign in",
          exact: true,
        });
        const box = await signInButton.boundingBox();
        assert(
          box && box.width >= 100 && box.height >= 28,
          `Login submit button is too small at ${viewport.width}px`,
        );
        assert(
          errors.length === 0,
          `Browser errors on ${viewportName} /login: ${errors.join(" | ")}`,
        );
      } finally {
        await context.close().catch(() => {});
      }
    },
  );
}

async function ensurePosShift(page) {
  const gateHeading = page.getByRole("heading", {
    name: /Open Cash Shift/i,
  });
  if (await gateHeading.isVisible().catch(() => false)) {
    await page.getByLabel(/Starting Cash Float/i).fill("0");
    await page.getByRole("button", { name: "Open Shift", exact: true }).click();
    await page
      .getByLabel("Search products or scan barcode")
      .waitFor({ state: "visible", timeout: 20000 });
    return true;
  }
  await page
    .getByLabel("Search products or scan barcode")
    .waitFor({ state: "visible", timeout: 10000 });
  return false;
}

async function closeTestShift(page) {
  await page
    .locator("header")
    .getByRole("button", { name: "Close Shift", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Close Cash Shift", exact: true });
  await dialog.waitFor({ state: "visible", timeout: 10000 });
  await dialog.getByLabel(/Counted Cash in Drawer/i).fill("0");
  await dialog.getByRole("button", { name: "Close Shift", exact: true }).click();
  await dialog.getByRole("button", { name: "Done", exact: true }).waitFor({
    state: "visible",
    timeout: 20000,
  });
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await dialog.waitFor({ state: "hidden", timeout: 5000 });
  await page
    .getByRole("heading", { name: /Open Cash Shift/i })
    .waitFor({ state: "visible", timeout: 10000 });
}

async function setupActionMarkers(page) {
  await page.evaluate(() => {
    if (!window.__respActionInit) {
      window.__respActionInit = true;
      window.__respActionStart = 0;
      const mark = () => {
        window.__respActionStart = performance.now();
      };
      document.addEventListener("click", mark, true);
      document.addEventListener("input", mark, true);
    }
    window.__respActionStart = 0;
  });
}

async function measureLocalAction(page, label, action, conditionSource) {
  await setupActionMarkers(page);
  await action();
  const outcome = await page.evaluate(async (condition) => {
    const check = new Function(`return (${condition});`);
    const deadline = performance.now() + 1200;
    while (performance.now() < deadline) {
      if (window.__respActionStart > 0 && check()) {
        return {
          started: true,
          ok: true,
          duration: performance.now() - window.__respActionStart,
        };
      }
      await new Promise((resolvePromise) =>
        requestAnimationFrame(resolvePromise),
      );
    }
    return {
      started: window.__respActionStart > 0,
      ok: false,
      duration: Infinity,
    };
  }, conditionSource);
  assert(outcome.started, `${label}: action event was not observed`);
  assert(outcome.ok, `${label}: DOM did not reach the expected state in time`);
  assert(
    outcome.duration < 150,
    `${label}: DOM update took ${outcome.duration.toFixed(1)}ms (expected <150ms)`,
  );
  return outcome.duration;
}

async function runPosLocalActions(browser, cashierState, openedByTestRef) {
  const context = await browser.newContext({
    viewport: VIEWPORTS.laptop,
    storageState: cashierState,
  });
  const page = await context.newPage();
  const errors = watchBrowserErrors(page);
  const networkRequests = [];
  const onRequest = (request) => {
    const url = request.url();
    if (!url.startsWith(BASE_URL)) return;
    if (
      url.includes("/_next/") ||
      url.includes("__nextjs") ||
      url.includes("/favicon")
    ) {
      return;
    }
    const type = request.resourceType();
    if (type === "fetch" || type === "xhr" || type === "document") {
      networkRequests.push(`${type} ${url}`);
    }
  };
  page.on("request", onRequest);

  let localOpenedShift = false;
  try {
    await runStep(
      "[laptop 1366x768] POS instant local actions (<150ms, zero network)",
      async () => {
        errors.length = 0;
        await page.goto(`${BASE_URL}/pos`, { waitUntil: "domcontentloaded" });
        await waitForMainReady(page, "/pos");
        localOpenedShift = await ensurePosShift(page);
        openedByTestRef.value = localOpenedShift;
        await page.waitForTimeout(250);
        networkRequests.length = 0;

        const searchBox = page.getByLabel("Search products or scan barcode");
        const catalogSection = page.locator("main section").nth(1);
        const cartSection = page.locator("main section").nth(0);

        const initialRows = await catalogSection.locator("table tbody tr").count();
        assert(
          initialRows > 0,
          "POS local actions require at least one product in the catalog",
        );

        const firstRow = catalogSection.locator("table tbody tr").first();
        const productName = (
          await firstRow.locator("td").nth(0).locator("div").first().innerText()
        ).trim();

        // 1) Typing in search filters the local catalog without network calls.
        await measureLocalAction(
          page,
          "POS search filter",
          () => searchBox.fill("zzzz-no-such-product"),
          `document.querySelector('main section:nth-of-type(2)')?.innerText.includes('No products match the current filter.')`,
        );
        assert(
          networkRequests.length === 0,
          `POS search triggered network requests: ${networkRequests.join(" | ")}`,
        );

        // Clear search, local catalog returns.
        await measureLocalAction(
          page,
          "POS search clear",
          () => searchBox.fill(""),
          `document.querySelectorAll('main section:nth-of-type(2) table tbody tr').length > 0`,
        );
        assert(
          networkRequests.length === 0,
          `POS search clear triggered network requests: ${networkRequests.join(" | ")}`,
        );

        // 2) Clicking Add updates the cart instantly with no network call.
        const addButton = catalogSection
          .locator("table tbody tr", { hasText: productName })
          .first()
          .getByRole("button", { name: "Add", exact: true });
        await measureLocalAction(
          page,
          "POS add to cart",
          () => addButton.click(),
          `document.querySelector('main section')?.innerText.includes(${JSON.stringify(productName)})`,
        );
        assert(
          networkRequests.length === 0,
          `POS add-to-cart triggered network requests: ${networkRequests.join(" | ")}`,
        );

        // 3) + quantity control updates DOM instantly.
        const increaseButton = cartSection
          .getByRole("button", { name: /^Increase / })
          .first();
        await measureLocalAction(
          page,
          "POS quantity increment",
          () => increaseButton.click(),
          `document.querySelectorAll('main section table tbody tr')[0]?.querySelector('td:nth-child(3) span')?.textContent?.trim() === '2'`,
        );
        assert(
          networkRequests.length === 0,
          `POS increment triggered network requests: ${networkRequests.join(" | ")}`,
        );

        // 4) - quantity control updates DOM instantly.
        const decreaseButton = cartSection
          .getByRole("button", { name: /^Decrease / })
          .first();
        await measureLocalAction(
          page,
          "POS quantity decrement",
          () => decreaseButton.click(),
          `document.querySelectorAll('main section table tbody tr')[0]?.querySelector('td:nth-child(3) span')?.textContent?.trim() === '1'`,
        );
        assert(
          networkRequests.length === 0,
          `POS decrement triggered network requests: ${networkRequests.join(" | ")}`,
        );

        // Clean up local cart without touching the backend.
        await cartSection
          .getByRole("button", { name: /^Remove / })
          .first()
          .click()
          .catch(() => {});
        await page.waitForTimeout(80);
        assert(
          networkRequests.length === 0,
          `POS local actions triggered network requests: ${networkRequests.join(" | ")}`,
        );
        assert(
          errors.length === 0,
          `Browser errors during POS local actions: ${errors.join(" | ")}`,
        );
      },
    );
  } finally {
    if (localOpenedShift) {
      try {
        await closeTestShift(page);
      } catch (error) {
        console.log(
          `[WARN] Could not close POS test shift: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    page.off("request", onRequest);
    await context.close().catch(() => {});
  }
}

async function auditPosViewport(browser, cashierState, viewportName, viewport) {
  const context = await browser.newContext({
    viewport,
    storageState: cashierState,
  });
  const page = await context.newPage();
  const errors = watchBrowserErrors(page);
  let openedByTest = false;
  const openedByTestRef = { value: false };

  try {
    await runStep(
      `[${viewportName} ${viewport.width}x${viewport.height}] POS /pos layout`,
      async () => {
        errors.length = 0;
        await page.goto(`${BASE_URL}/pos`, { waitUntil: "domcontentloaded" });
        await waitForMainReady(page, "/pos");
        openedByTest = await ensurePosShift(page);
        openedByTestRef.value = openedByTest;
        await page.waitForTimeout(200);

        const audit = await collectLayoutAudit(page);
        assertLayout(audit, `${viewportName} /pos`);

        const cards = page.locator("main section");
        assert((await cards.count()) >= 2, "Expected cart and catalog cards on /pos");
        const cartBox = await cards.nth(0).boundingBox();
        const catalogBox = await cards.nth(1).boundingBox();
        assert(cartBox && catalogBox, "Unable to measure POS cards");

        if (viewport.width < 1024) {
          assert(
            catalogBox.y >= cartBox.y + cartBox.height - 2,
            `POS panes should stack vertically at ${viewport.width}px (cart bottom ${(
              cartBox.y + cartBox.height
            ).toFixed(0)}, catalog top ${catalogBox.y.toFixed(0)})`,
          );
          assert(
            cartBox.width >= viewport.width * 0.85 &&
              catalogBox.width >= viewport.width * 0.85,
            `POS cards should span the tablet width at ${viewport.width}px`,
          );
        } else if (viewport.width >= 1280) {
          assert(
            Math.abs(cartBox.y - catalogBox.y) <= 2 &&
              catalogBox.x >= cartBox.x + cartBox.width - 1,
            `POS split panes should sit side-by-side at ${viewport.width}px`,
          );
          assert(
            cartBox.width >= 420 && catalogBox.width >= 420,
            `POS split panes are squished at ${viewport.width}px (cart ${cartBox.width.toFixed(
              0,
            )}px, catalog ${catalogBox.width.toFixed(0)}px)`,
          );
        }

        assert(
          errors.length === 0,
          `Browser errors on ${viewportName} /pos: ${errors.join(" | ")}`,
        );
      },
    );
  } finally {
    if (openedByTest && openedByTestRef.value) {
      try {
        await closeTestShift(page);
      } catch (error) {
        console.log(
          `[WARN] Could not close POS test shift at ${viewportName}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    await context.close().catch(() => {});
  }
}

async function delayRscRequests(page, delayMs = 500) {
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = request.url();
    const headers = request.headers();
    const isRsc =
      url.startsWith(BASE_URL) &&
      (headers["rsc"] === "1" || url.includes("_rsc=") || url.includes("_rsc"));
    if (isRsc) await sleep(delayMs);
    await route.continue();
  });
}

async function snapshotControl(page, buttonMatcherSource, containerSelector) {
  return page.evaluate(
    ({ buttonMatcherSource, containerSelector }) => {
      const matcher = new Function(
        "text",
        `return (${buttonMatcherSource})(text);`,
      );
      const buttons = Array.from(document.querySelectorAll("button"));
      const button = buttons.find((candidate) =>
        matcher(
          (candidate.innerText ?? "").replace(/\s+/g, " ").trim(),
        ),
      );
      if (!button) return null;
      const container = button.closest(containerSelector);
      const buttonRect = button.getBoundingClientRect();
      const containerRect = container?.getBoundingClientRect() ?? null;
      return {
        button: {
          x: buttonRect.x,
          y: buttonRect.y,
          width: buttonRect.width,
          height: buttonRect.height,
        },
        container: containerRect
          ? {
              x: containerRect.x,
              y: containerRect.y,
              width: containerRect.width,
              height: containerRect.height,
            }
          : null,
      };
    },
    { buttonMatcherSource, containerSelector },
  );
}

async function findBusyButtonSnapshot(page, containerSelector) {
  return page.evaluate((selector) => {
    const button = document.querySelector('button[aria-busy="true"]');
    if (!button) return null;
    const container = button.closest(selector);
    const buttonRect = button.getBoundingClientRect();
    const containerRect = container?.getBoundingClientRect() ?? null;
    return {
      disabled: button.disabled,
      ariaBusy: button.getAttribute("aria-busy"),
      button: {
        x: buttonRect.x,
        y: buttonRect.y,
        width: buttonRect.width,
        height: buttonRect.height,
      },
      container: containerRect
        ? {
            x: containerRect.x,
            y: containerRect.y,
            width: containerRect.width,
            height: containerRect.height,
          }
        : null,
    };
  }, containerSelector);
}

function assertStableBox(before, during, label) {
  assert(before && during, `${label}: unable to measure before/during loading`);
  for (const key of ["x", "y", "width", "height"]) {
    assert(
      Math.abs(before[key] - during[key]) <= 1.5,
      `${label}: layout shift on ${key} (${before[key].toFixed(
        1,
      )}px -> ${during[key].toFixed(1)}px)`,
    );
  }
}

async function runInteractionFeedbackChecks(browser, adminState) {
  const context = await browser.newContext({
    viewport: VIEWPORTS.laptop,
    storageState: adminState,
  });
  const page = await context.newPage();
  const errors = watchBrowserErrors(page);

  try {
    // ---------------------------------------------------------------------
    // Admin sidebar navigation triggers top progress bar
    // ---------------------------------------------------------------------
    await runStep(
      "[laptop 1366x768] Admin sidebar link triggers navigation progress bar",
      async () => {
        errors.length = 0;
        await page.goto(`${BASE_URL}/dashboard`, {
          waitUntil: "domcontentloaded",
        });
        await waitForMainReady(page, "/dashboard");

        await page.evaluate(() => {
          window.__navProgressLog = [];
          const record = () => {
            const bar = document.querySelector(
              '[data-testid="navigation-progress-bar"]',
            );
            if (bar) {
              window.__navProgressLog.push({
                width: bar.getBoundingClientRect().width,
              });
            }
          };
          const observer = new MutationObserver(record);
          observer.observe(document.body, { childList: true, subtree: true });
          window.__navProgressObserver = observer;
          record();
        });

        await page
          .locator("aside nav")
          .getByRole("link", { name: "Inventory", exact: true })
          .click();
        await page.waitForURL((url) => url.pathname === "/inventory", {
          timeout: 15000,
        });
        await page
          .locator("main")
          .getByRole("heading", { name: "Inventory", exact: true })
          .first()
          .waitFor({ state: "visible", timeout: 15000 });
        await page.waitForTimeout(350);

        const progress = await page.evaluate(() => {
          window.__navProgressObserver?.disconnect();
          return {
            log: window.__navProgressLog,
            stillVisible: Boolean(
              document.querySelector('[data-testid="navigation-progress"]'),
            ),
          };
        });
        assert(
          progress.log.some((entry) => entry.width > 0),
          "Navigation progress bar never became visible after sidebar link click",
        );
        assert(
          !progress.stillVisible,
          "Navigation progress bar stayed visible after navigation completed",
        );
        assert(
          errors.length === 0,
          `Browser errors during sidebar navigation: ${errors.join(" | ")}`,
        );
      },
    );

    // ---------------------------------------------------------------------
    // Dashboard filter controls loading state without layout shift
    // ---------------------------------------------------------------------
    await delayRscRequests(page, 500);

    await runStep(
      "[laptop 1366x768] Dashboard filter shows disabled/loading state without layout shift",
      async () => {
        errors.length = 0;
        await page.goto(`${BASE_URL}/dashboard`, {
          waitUntil: "domcontentloaded",
        });
        await waitForMainReady(page, "/dashboard");

        const before = await snapshotControl(
          page,
          `(text) => /^Refresh/.test(text)`,
          'div[class*="rounded-md"]',
        );
        assert(before, "Dashboard Refresh button not found");

        await page.getByLabel("Date range filter").selectOption("30d");
        await page.waitForFunction(
          () => {
            const button = document.querySelector('button[aria-busy="true"]');
            return Boolean(button && button.disabled);
          },
          null,
          { timeout: 4000 },
        );
        const during = await findBusyButtonSnapshot(
          page,
          'div[class*="rounded-md"]',
        );
        assert(during?.disabled, "Dashboard filter loading button was not disabled");
        assertStableBox(before.button, during.button, "Dashboard Refresh button");
        if (before.container && during.container) {
          assert(
            Math.abs(before.container.height - during.container.height) <= 1.5,
            `Dashboard toolbar height shifted during loading (${before.container.height.toFixed(
              1,
            )} -> ${during.container.height.toFixed(1)}px)`,
          );
        }

        await page.waitForURL((url) => url.searchParams.get("range") === "30d", {
          timeout: 15000,
        });
        await page.waitForFunction(
          () => !document.querySelector('button[aria-busy="true"]'),
          null,
          { timeout: 10000 },
        );
        assert(
          errors.length === 0,
          `Browser errors during dashboard filter: ${errors.join(" | ")}`,
        );
      },
    );

    // ---------------------------------------------------------------------
    // Reports filter controls loading state without layout shift
    // ---------------------------------------------------------------------
    await runStep(
      "[laptop 1366x768] Reports filter shows disabled/loading state without layout shift",
      async () => {
        errors.length = 0;
        await page.goto(`${BASE_URL}/reports`, {
          waitUntil: "domcontentloaded",
        });
        await waitForMainReady(page, "/reports");

        const before = await snapshotControl(
          page,
          `(text) => text === "Apply Dates" || text.startsWith("Applying")`,
          'div[class*="rounded-md"]',
        );
        assert(before, "Reports Apply Dates button not found");

        await page.getByRole("tab", { name: "Valuation" }).click();
        await page.waitForFunction(
          () => {
            const button = document.querySelector('button[aria-busy="true"]');
            return Boolean(button && button.disabled);
          },
          null,
          { timeout: 4000 },
        );
        const during = await findBusyButtonSnapshot(
          page,
          'div[class*="rounded-md"]',
        );
        assert(during?.disabled, "Reports filter loading button was not disabled");
        assertStableBox(before.button, during.button, "Reports Apply Dates button");
        if (before.container && during.container) {
          assert(
            Math.abs(before.container.height - during.container.height) <= 1.5,
            `Reports toolbar height shifted during loading (${before.container.height.toFixed(
              1,
            )} -> ${during.container.height.toFixed(1)}px)`,
          );
        }

        await page.waitForURL((url) => url.searchParams.get("view") === "valuation", {
          timeout: 15000,
        });
        await page.waitForFunction(
          () => !document.querySelector('button[aria-busy="true"]'),
          null,
          { timeout: 10000 },
        );
        assert(
          errors.length === 0,
          `Browser errors during reports filter: ${errors.join(" | ")}`,
        );
      },
    );

    // ---------------------------------------------------------------------
    // Inventory filter form submit: disabled/loading state without shift
    // ---------------------------------------------------------------------
    await runStep(
      "[laptop 1366x768] Inventory filter submit shows disabled/loading state without layout shift",
      async () => {
        errors.length = 0;
        await page.goto(`${BASE_URL}/inventory`, {
          waitUntil: "domcontentloaded",
        });
        await waitForMainReady(page, "/inventory");

        const before = await snapshotControl(
          page,
          `(text) => text === "Apply" || text.startsWith("Filtering")`,
          "form",
        );
        assert(before, "Inventory Apply button not found");

        await page.locator('input[name="q"]').fill("e2e-layout-probe");
        await page.getByRole("button", { name: "Apply", exact: true }).click();
        await page.waitForFunction(
          () => {
            const button = document.querySelector('button[aria-busy="true"]');
            return Boolean(button && button.disabled);
          },
          null,
          { timeout: 4000 },
        );
        const during = await findBusyButtonSnapshot(page, "form");
        assert(during?.disabled, "Inventory filter submit button was not disabled");
        assertStableBox(before.button, during.button, "Inventory Apply button");

        await page.waitForURL((url) => url.searchParams.get("q") === "e2e-layout-probe", {
          timeout: 15000,
        });
        await page.waitForFunction(
          () => !document.querySelector('button[aria-busy="true"]'),
          null,
          { timeout: 10000 },
        );
        assert(
          errors.length === 0,
          `Browser errors during inventory filter: ${errors.join(" | ")}`,
        );
      },
    );
  } finally {
    await page.unroute("**/*").catch(() => {});
    await context.close().catch(() => {});
  }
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
    WATCH ? { headless: false, slowMo: 250 } : { headless: true },
  );

  try {
    const adminState = await createStorageState(
      browser,
      adminEmail,
      adminPassword,
      "/dashboard",
    );
    const cashierState = await createStorageState(
      browser,
      cashierEmail,
      cashierPassword,
      "/pos",
    );

    const adminRoutes = [
      { path: "/dashboard" },
      { path: "/inventory", dialogs: [{ trigger: "Product", name: "New Product" }] },
      { path: "/transfers", dialogs: [{ trigger: "New Transfer", name: "New Stock Transfer" }] },
      { path: "/users", dialogs: [{ trigger: "Add Staff Member", name: "Add Staff Member" }] },
      { path: "/reports" },
      { path: "/settings" },
    ];

    // -----------------------------------------------------------------------
    // Phone 390x844: login + admin routes, mobile drawer, dialogs
    // -----------------------------------------------------------------------
    await auditLoginRoute(browser, "phone", VIEWPORTS.phone);
    await auditAdminRoutes(
      browser,
      adminState,
      "phone",
      VIEWPORTS.phone,
      adminRoutes,
    );

    // -----------------------------------------------------------------------
    // Tablet 768x1024: POS + admin dashboard/inventory
    // -----------------------------------------------------------------------
    await auditPosViewport(browser, cashierState, "tablet", VIEWPORTS.tablet);
    await auditAdminRoutes(browser, adminState, "tablet", VIEWPORTS.tablet, [
      { path: "/dashboard" },
      { path: "/inventory" },
    ]);

    // -----------------------------------------------------------------------
    // Compact POS monitor / laptop 1366x768: POS + dashboard + reports
    // -----------------------------------------------------------------------
    await auditPosViewport(browser, cashierState, "laptop", VIEWPORTS.laptop);
    await auditAdminRoutes(browser, adminState, "laptop", VIEWPORTS.laptop, [
      { path: "/dashboard" },
      { path: "/reports" },
    ]);

    // -----------------------------------------------------------------------
    // Desktop 1440x900: all routes
    // -----------------------------------------------------------------------
    await auditLoginRoute(browser, "desktop", VIEWPORTS.desktop);
    await auditAdminRoutes(
      browser,
      adminState,
      "desktop",
      VIEWPORTS.desktop,
      adminRoutes,
    );
    await auditPosViewport(browser, cashierState, "desktop", VIEWPORTS.desktop);

    // -----------------------------------------------------------------------
    // Part B: POS local interaction speed and zero network calls
    // -----------------------------------------------------------------------
    const openedByTestRef = { value: false };
    await runPosLocalActions(browser, cashierState, openedByTestRef);

    // -----------------------------------------------------------------------
    // Part B: navigation progress + filter/submit loading states
    // -----------------------------------------------------------------------
    await runInteractionFeedbackChecks(browser, adminState);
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
        `\nResponsiveness Audit: ${results.length - failed.length}/${results.length} steps passed`,
      );
    }
    if (failed.length > 0) {
      for (const result of failed) {
        console.log(`- FAILED ${result.name}: ${result.detail}`);
      }
      process.exitCode = 1;
    }
  });
