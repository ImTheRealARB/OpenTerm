// Retakes the README screenshots in docs/screenshots/ against a running OpenTerm with LIVE data.
//
//   1. Build the frontend (cd frontend; npm run build).
//   2. Start a throwaway server on its own port and database, so your saved layouts are not touched:
//        OPENTERM_PORT=8011 OPENTERM_STATIC_DIR=<repo>/frontend/dist OPENTERM_DB_PATH=<temp>/shots.db
//        OPENTERM_KEYRING=memory SEC_USER_AGENT="OpenTerm README screenshots" uv run --no-dev python -m openterm   (from backend/)
//   3. node scripts/screenshots.mjs [name ...]      (no names = all; BASE=http://127.0.0.1:8011 by default)
//
// FIXTURE MODE for docs/GUIDE.md: start the server in step 2 with OPENTERM_FIXTURES=1 as well (recorded responses, no network).
// Then the "guide/..." shots below are repeatable and write to docs/screenshots/guide/<name>.png. Select them by name
// (`node scripts/screenshots.mjs guide/des guide/chart`) or all at once with `guide`. Seed the PORT shot first: see the
// comment on "guide/port". Plain names (home, workspace, ...) are the live-data README pictures and are unchanged.
//
// Needs Playwright's Chromium (`.\scripts\setup.ps1 -Dev` installs it). Every shot uses a fresh browser context, because
// panels are saved to the server and would otherwise pile up from shot to shot.
// Why the page is small: GitHub shows a README picture about 880 px wide whatever its size, so a 1440 px page was shrunk to
// 60% and the 12 px text became unreadable. The page is VIEW_W x VIEW_H CSS pixels (close to the display width, so the text
// shows at about its real size) at 2x pixel density (so it stays sharp when the picture is viewed full size).
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { chromium } = require("@playwright/test");

const BASE = process.env.BASE ?? "http://127.0.0.1:8011";
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../docs/screenshots");
const VIEW_W = 960;
const VIEW_H = 600;
const WAIT = Number(process.env.SHOT_WAIT ?? 7000); // ms for live data to arrive before the picture is taken

/** Types a command in the command line. Shift+Enter opens it in a new panel next to the others. */
async function cmd(page, text, { newPanel = false, wait = 1500 } = {}) {
  const input = page.locator(".cmd input").first();
  await input.click();
  await input.fill(text);
  await page.keyboard.press(newPanel ? "Shift+Enter" : "Enter");
  await page.waitForTimeout(wait);
}

/** Closes panels from the last one back until only `n` are left (the GUI starter layout opens three). */
async function keepOnly(page, n) {
  while ((await page.locator("[data-panel]").count()) > n) {
    // Focus the last panel by clicking its title bar, then close it with Alt+W (the web binding; Ctrl+W is the browser's).
    await page.locator("[data-panel]").last().locator(".ph").click();
    await page.keyboard.press("Alt+w");
    await page.waitForTimeout(300);
  }
}

/** Every shot: [file name without .png, mode, async (page) => void that sets the screen up]. */
const SHOTS = [
  // HOME: what a new browser tab opens on by default (markets by region, headlines, ticker tape).
  // Only this shot keeps the default `startup: home`; every other shot seeds `startup: layout` (see the loop below).
  ["home", "terminal", async (page) => {
    await page.getByTestId("sidebar-toggle").click();
  }],
  // Main picture: Terminal mode, the ready-made starter screen (watchlist, chart, news), tiles side by side.
  // The sidebar is hidden so the panels get the width (the category menus then run along the top instead).
  ["workspace", "terminal", async (page) => {
    await page.getByTestId("sidebar-toggle").click();
  }],
  // Sidebar open: one panel (DES) next to the list of every function, grouped by topic.
  ["gui-sidebar", "terminal", async (page) => {
    await cmd(page, "AAPL DES", { wait: 4000 });
  }],
  ["gui-search", "terminal", async (page) => {
    // The GUI has one text box (the command line); typing shows its suggestion list.
    // Menus instead of the sidebar, and the quote panel closed (its rows can read STALE when the stream is quiet), so the picture is the text box.
    await page.getByTestId("sidebar-toggle").click();
    await page.locator('[data-panel="1"] .ph').click();
    await page.keyboard.press("Alt+w");
    await page.waitForTimeout(400);
    const input = page.locator(".cmd input").first();
    await input.click();
    await input.fill("apple stock price past 5 years");
    await page.waitForTimeout(1500);
  }],
  ["gui-glossary", "terminal", async (page) => {
    await cmd(page, "AAPL DES", { wait: 4000 });
    await page.locator("[data-term]").first().hover();
    await page.waitForTimeout(800);
  }],
  ["gui-error-next-step", "terminal", async (page) => {
    await cmd(page, "ZZZZQ GP", { wait: 3000 });
  }],
  ["chart", "terminal", async (page) => {
    await page.getByTestId("sidebar-toggle").click();
    await keepOnly(page, 1); // one big chart instead of three small panels
    await cmd(page, "NVDA GP 1Y SMA20 SMA50 RSI", { wait: 3000 });
  }],
  ["backtest", "keyboard", async (page) => {
    await cmd(page, "BT AAPL SMA20>SMA50 1D 5Y", { wait: 6000 });
  }],
  ["fundamentals", "terminal", async (page) => {
    await page.getByTestId("sidebar-toggle").click();
    await keepOnly(page, 1);
    await cmd(page, "AAPL DES", { wait: 3000 });
    // HDS (top holders) comes from Yahoo and needs no key; FA needs SEC_USER_AGENT with a real contact address.
    await cmd(page, "AAPL HDS", { newPanel: true, wait: 5000 });
    // A new panel can open with its RELATED menu showing; Escape closes it so the holders table is the picture.
    await page.keyboard.press("Escape");
  }],
  ["macro", "keyboard", async (page) => {
    await cmd(page, "RATES", { wait: 3000 });
    await cmd(page, "FRED CPIAUCSL", { newPanel: true, wait: 5000 });
  }],
  ["bt-editor", "keyboard", async (page) => {
    await cmd(page, "BT EDIT demo", { wait: 2500 });
    // The template picker has the focus after Esc: pick the second row (RSI mean reversion) and load it.
    await page.keyboard.press("Escape");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(2500);
  }],

  // ---- Guide shots (fixture mode, docs/GUIDE.md). Names start with "guide/" so the file lands in docs/screenshots/guide/. ----
  // GUI mode (what a new user gets): the chart with its tools, the watchlist and the details of the chosen company.
  ["gui-chart", "gui", async (page) => {
    await page.request.put(BASE + "/api/watchlists/MAIN", { data: { name: "MAIN", symbols: ["AAPL", "MSFT", "META", "RELIANCE.NS", "^GSPC", "^NSEI", "GC=F", "EURUSD=X"] } });
    await page.reload();
    await page.getByTestId("studio-main-menu").waitFor();
    // In this mode the command line is the search box, which opens with Ctrl+K (`cmd` clicks the one at the top of the other modes).
    await page.keyboard.press("Control+k");
    await page.keyboard.type("AAPL GP 1Y SMA20 SMA50 RSI");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(4000);
  }],
  // Keyboard only mode (what Alt+G switches to): command line on top, tiled panels, no menus. Two panels side by side.
  ["guide/terminal-mode", "keyboard", async (page) => {
    await cmd(page, "Q AAPL MSFT META ^GSPC GC=F EURUSD=X", { wait: 2500 }); // symbols the recorded fixtures cover
    await cmd(page, "AAPL GP", { newPanel: true, wait: 3000 });
    await page.keyboard.press("Escape");
  }],
  // DES: company description for AAPL.
  ["guide/des", "keyboard", async (page) => {
    await cmd(page, "AAPL DES", { wait: 4000 });
    await page.keyboard.press("Escape");
  }],
  // Chart with two moving averages and an RSI pane.
  ["guide/chart", "keyboard", async (page) => {
    await cmd(page, "AAPL GP 1Y SMA20 SMA50 RSI", { wait: 4000 });
    await page.keyboard.press("Escape");
  }],
  // FA: financial statements from SEC EDGAR (recorded).
  ["guide/fa", "keyboard", async (page) => {
    await cmd(page, "AAPL FA", { wait: 4000 });
    await page.keyboard.press("Escape");
  }],
  // Quote board: WEI, world equity indices.
  ["guide/quotes", "keyboard", async (page) => {
    await cmd(page, "WEI", { wait: 3500 });
    await page.keyboard.press("Escape");
  }],
  // N: news headlines.
  ["guide/news", "keyboard", async (page) => {
    await cmd(page, "N", { wait: 4000 });
    await page.keyboard.press("Escape");
  }],
  // EQS: equity screener over the whole US universe.
  ["guide/eqs", "keyboard", async (page) => {
    await cmd(page, "EQS", { wait: 4000 });
    await page.keyboard.press("Escape");
  }],
  // Macro: US rates next to the CPI series from FRED.
  ["guide/macro", "keyboard", async (page) => {
    await cmd(page, "RATES", { wait: 3000 });
    await cmd(page, "FRED CPIAUCSL", { newPanel: true, wait: 4000 });
    await page.keyboard.press("Escape");
  }],
  // PORT: a stored portfolio. Seed it first (the PUT is the same one the app uses):
  //   curl -X PUT $BASE/api/portfolios/Demo -H "Content-Type: application/json" -d '{"positions":[{"symbol":"AAPL","qty":50,"cost":150},{"symbol":"MSFT","qty":20,"cost":300},{"symbol":"META","qty":10,"cost":500},{"symbol":"RELIANCE.NS","qty":100,"cost":1100}]}'
  // The name is stored upper case (DEMO). The shot seeds it itself through the same API so it works on a fresh database.
  ["guide/port", "keyboard", async (page) => {
    await page.request.put(BASE + "/api/portfolios/Demo", {
      headers: { "Content-Type": "application/json" },
      data: { positions: [
        { symbol: "AAPL", qty: 50, cost: 150 }, { symbol: "MSFT", qty: 20, cost: 300 },
        { symbol: "META", qty: 10, cost: 500 }, { symbol: "RELIANCE.NS", qty: 100, cost: 1100 } ] },
    });
    await cmd(page, "PORT DEMO", { wait: 4000 });
    await page.keyboard.press("Escape");
  }],
  // ALRT: add one price alert, then show the alert list in the panel.
  ["guide/alrt", "keyboard", async (page) => {
    await cmd(page, "ALRT AAPL > 400", { wait: 2500 });
    await cmd(page, "ALRT", { wait: 2500 });
    await page.keyboard.press("Escape");
  }],
  // OMON: option chain with IV and Greeks.
  ["guide/omon", "keyboard", async (page) => {
    await cmd(page, "AAPL OMON", { wait: 4000 });
    await page.keyboard.press("Escape");
  }],
  // BT: backtest of an SMA20 > SMA50 rule, with the HISTORICAL SIMULATION label.
  ["guide/bt", "keyboard", async (page) => {
    await cmd(page, "BT AAPL SMA20>SMA50 1D 5Y", { wait: 7000 });
    await page.keyboard.press("Escape");
  }],
  // HELP: the built-in help panel.
  ["guide/help", "keyboard", async (page) => {
    await cmd(page, "HELP", { wait: 2500 });
    await page.keyboard.press("Escape");
  }],
  // Window menu (Alt+M): opens RECENT; ArrowRight moves to RELATED (the functions that go with this security). Over a DES panel.
  ["guide/window-menu", "keyboard", async (page) => {
    await cmd(page, "AAPL DES", { wait: 4000 });
    await page.keyboard.press("Escape");
    await page.keyboard.press("Alt+m");
    await page.waitForTimeout(500);
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(800);
  }],
  // APIKEYS: where keys are typed (masked); none are set here.
  ["guide/apikeys", "keyboard", async (page) => {
    await cmd(page, "APIKEYS", { wait: 3500 });
    await page.keyboard.press("Escape");
  }],
];

const wanted = process.argv.slice(2);
const browser = await chromium.launch();
for (const [name, mode, setup] of SHOTS) {
  if (wanted.length && !wanted.includes(name) && !(wanted.includes("guide") && name.startsWith("guide/"))) continue;
  const ctx = await browser.newContext(
    // GUI mode needs a normal window to show its side panel. Both sizes give a picture 1920 px wide.
    mode === "gui" ? { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 } : { viewport: { width: VIEW_W, height: VIEW_H }, deviceScaleFactor: 2 },
  );
  const page = await ctx.newPage();
  // Seed the same browser storage the e2e tests use: GUI or Keyboard only mode, welcome card already seen, panels as tiles.
  await page.addInitScript(([m, home]) => {
    // Terminal mode leaves "welcomed" unset on purpose: a first-time GUI user is what gets the starter layout (watchlist, chart, news).
    if (m !== "terminal") localStorage.setItem("openterm.welcomed", "1");
    localStorage.setItem("openterm.guiTabs", m === "gui" ? "1" : "0"); // GUI mode without tabs would tile its panels
    // The default `startup` is "home", which would put the HOME page in every picture; only the "home" shot keeps it.
    const settings = { ...(m === "keyboard" ? {} : { shell: m }), ...(home ? {} : { startup: "layout" }) };
    localStorage.setItem("openterm.settings", JSON.stringify({ settings, updatedAt: 0, dirty: false }));
  }, [mode, name === "home"]);
  await page.goto(BASE);
  await page.waitForFunction(() => window.__openterm_perf?.ready);
  await page.waitForTimeout(1200);
  if (mode === "terminal") {
    // Close the welcome card (Esc) and the blue "Switch to Keyboard only mode" banner so the panels are the picture.
    await page.keyboard.press("Escape");
    const banner = page.locator('button:has-text("×")').first();
    if (await banner.count()) await banner.click();
    await page.waitForTimeout(500);
  }
  await setup(page);
  await page.waitForTimeout(WAIT);
  fs.mkdirSync(path.dirname(path.join(OUT, name + ".png")), { recursive: true }); // "guide/x" needs docs/screenshots/guide/
  await page.screenshot({ path: path.join(OUT, name + ".png") });
  console.log("saved", name);
  await ctx.close();
}
await browser.close();
