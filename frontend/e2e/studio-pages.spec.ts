import { expect, test, type Page } from "@playwright/test";
import { mockOrders } from "./ordersMock";
import { env, now, T } from "./p19util";
import { chartArgs, drawer, legend, main, setup } from "./studioUtil";

/** The GUI shell's bottom panel (strategy tester, paper trading), order ticket, screener and symbol pages. Mocked routes only. */

const dock = (page: Page) => page.getByTestId("studio-dock");
const ticket = (page: Page) => page.getByTestId("studio-ticket");
const cmd = async (page: Page, text: string) => {
  await page.keyboard.press("Control+k");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
};

// --- Paper trading ---

test("the bottom panel opens under the chart, is no tab, and its height is kept", async ({ page }) => {
  const { errors } = await setup(page);
  await mockOrders(page);
  await page.getByTestId("dock-ORD").click();
  await expect(dock(page).locator(".panel")).toHaveAttribute("data-fn", "ORD");
  await expect(main(page)).toHaveAttribute("data-fn", "GP");
  await expect(page.getByTestId("studio-tabs").getByRole("tab")).toHaveCount(1);
  const height = async () => (await dock(page).boundingBox())!.height;
  const before = await height();
  await dock(page).getByRole("separator").focus();
  await page.keyboard.press("ArrowUp");
  await expect.poll(height).toBe(before + 20);
  await page.reload();
  await expect.poll(height).toBe(before + 20);
  await page.getByTestId("dock-close").click();
  await expect(dock(page)).toHaveCount(0);
  await expect(main(page)).toHaveAttribute("data-fn", "GP");
  expect(errors).toEqual([]);
});

test("a paper order takes two steps, and a double click on Review sends nothing", async ({ page }) => {
  await setup(page);
  const account = await mockOrders(page);
  await expect(page.getByTestId("paper-boxes")).toContainText("paper");
  await page.getByTestId("paper-boxes").getByRole("button", { name: /Sell/ }).click();
  await expect(ticket(page).getByRole("button", { name: "Sell" })).toHaveAttribute("aria-pressed", "true");
  await ticket(page).getByRole("button", { name: "Buy" }).click();
  await ticket(page).getByLabel("Shares").fill("5");
  await ticket(page).getByRole("button", { name: "Review order" }).dblclick();
  await expect(page.getByTestId("ticket-review").or(ticket(page).getByRole("button", { name: "Review order" })).first()).toBeVisible();
  expect(account.sent).toEqual([]);
  if (await ticket(page).getByRole("button", { name: "Review order" }).isVisible()) await ticket(page).getByRole("button", { name: "Review order" }).click();
  await expect(page.getByTestId("ticket-review")).toContainText("Buy 5 AAPL at the market price");
  // Enter in the form never sends.
  await ticket(page).getByLabel("Shares").press("Enter");
  expect(account.sent).toEqual([]);
  await ticket(page).getByRole("button", { name: /^Send paper buy order/ }).click();
  await expect(page.getByTestId("ticket-msg")).toBeVisible();
  expect(account.sent).toHaveLength(1);
  expect(account.sent[0]).toMatchObject({ symbol: "AAPL", side: "buy", qty: 5, type: "market" });
  await ticket(page).getByRole("button", { name: "See my orders" }).click();
  await expect(dock(page).getByRole("tabpanel")).toContainText("AAPL");
  await dock(page).getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => account.cancelled).toEqual(["o0"]);
});

test("changing a reviewed order takes the send button away", async ({ page }) => {
  await setup(page);
  await mockOrders(page);
  await page.getByTestId("paper-boxes").getByRole("button", { name: "Buy" }).click();
  await ticket(page).getByLabel("Shares").fill("5");
  await ticket(page).getByRole("button", { name: "Review order" }).click();
  await expect(ticket(page).getByRole("button", { name: /^Send paper/ })).toBeVisible();
  await ticket(page).getByLabel("Shares").fill("50");
  await expect(ticket(page).getByRole("button", { name: /^Send paper/ })).toHaveCount(0);
  await expect(ticket(page).getByRole("button", { name: "Review order" })).toBeVisible();
});

test("an order over the limits is refused with the reason, and the limits can be changed", async ({ page }) => {
  await setup(page);
  const account = await mockOrders(page, { symbols: [] });
  await page.getByTestId("paper-boxes").getByRole("button", { name: "Buy" }).click();
  await ticket(page).getByLabel("Shares").fill("5");
  await ticket(page).getByRole("button", { name: "Review order" }).click();
  await expect(page.getByTestId("ticket-review")).toContainText("AAPL is not on the allowlist");
  await expect(ticket(page).getByRole("button", { name: /^Send paper/ })).toHaveCount(0);
  await ticket(page).getByRole("button", { name: "See my limits" }).click();
  await dock(page).getByLabel("Symbols I may trade").fill("aapl, msft");
  await dock(page).getByRole("button", { name: "Save limits" }).click();
  await expect.poll(() => account.mandate.symbols).toEqual(["AAPL", "MSFT"]);
  // The old answer was given under the old limits: it is gone.
  await ticket(page).getByRole("button", { name: "Review order" }).click();
  await expect(ticket(page).getByRole("button", { name: /^Send paper/ })).toBeVisible();
});

test("positions: Close opens the opposite order; Stop all trading refuses new ones", async ({ page }) => {
  await setup(page);
  const account = await mockOrders(page, { symbols: ["MSFT"] });
  await page.getByTestId("dock-ORD").click();
  await dock(page).getByRole("button", { name: "Close…" }).click();
  await expect(ticket(page).getByLabel("Symbol")).toHaveValue("MSFT");
  await expect(ticket(page).getByLabel("Shares")).toHaveValue("10");
  await expect(ticket(page).getByRole("button", { name: "Sell" })).toHaveAttribute("aria-pressed", "true");
  await dock(page).getByRole("button", { name: "Stop all trading" }).click();
  await expect(page.getByTestId("trade-stopped")).toBeVisible();
  await ticket(page).getByRole("button", { name: "Review order" }).click();
  await expect(ticket(page).getByRole("button", { name: /^Send paper/ })).toHaveCount(0);
  expect(account.sent).toEqual([]);
  await dock(page).getByRole("button", { name: "Allow trading again" }).click();
  await expect(page.getByTestId("trade-stopped")).toHaveCount(0);
});

// --- Strategy tester ---

const DAYS = T.slice(0, 60);
const RUN = {
  id: "r1", rule: "SMA20>SMA50", strategy: null, symbols: ["MSFT"], interval: "1D", range: "5Y", created_at: now(),
  labels: { headline: "HISTORICAL SIMULATION, NOT A FORECAST", prices: "ADJ", engine: "us", fees_bps: 0, slip_bps: 5, warmup_bars: 0, sources: [{ name: "yahoo", as_of: now() - 60, age_s: 60 }], data_note: "" },
  metrics: { final_value: 150_000, total_return: 0.5, annual_return: 0.1, max_drawdown: -0.21, sharpe: 0.81, win_rate: 0.41, profit_factor: 1.7, trade_count: 1 },
  equity: DAYS.map((t, i) => [t, 100_000 + i * 800]), benchmark: DAYS.map((t, i) => [t, 100_000 + i * 500]),
  trades: [{ symbol: "MSFT", direction: 1, entry_time: "2021-03-01", exit_time: "2021-05-03", entry_price: 120.1, exit_price: 131.4, size: 832.6, pnl: 9408.4, commission: 0, exit_reason: "signal" }],
};

async function mockBt(page: Page) {
  const asked: { symbols: string[] }[] = [];
  await page.route("**/api/bt/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/api/bt/templates") return r.fulfill({ json: { templates: [{ id: "sma_cross", title: "SMA CROSS", summary: "Long above the average.", code: "class SignalEngine: pass" }] } });
    if (path === "/api/bt/run") return asked.push(r.request().postDataJSON()), r.fulfill({ json: { id: "j1", kind: "bt.run", state: "queued", progress: 0, msg: "", cached: false } });
    if (path === "/api/bt/runs") return r.fulfill({ json: { runs: [RUN] } });
    if (path === "/api/bt/runs/r1") return r.fulfill({ json: RUN });
    return r.fulfill({ status: 404, json: { error: "not mocked" } });
  });
  await page.route("**/api/jobs/j1", (r) => r.fulfill({ json: { id: "j1", kind: "bt.run", state: "done", progress: 1, msg: "", cached: false, result: { run_id: "r1" } } }));
  return asked;
}

test("the tester starts with the chart's stock, keeps the simulation label, and its tabs change the view", async ({ page }) => {
  await setup(page);
  const asked = await mockBt(page);
  await page.getByTestId("studio-watch").getByRole("button", { name: /MSFT/ }).click();
  await page.getByTestId("dock-BT").click();
  await dock(page).getByTestId("bt-template").click();
  await dock(page).getByTestId("bt-starter").getByRole("button", { name: "Run backtest" }).click();
  const head = page.getByTestId("tester-head");
  await expect(head).toBeVisible();
  expect(asked[0].symbols).toEqual(["MSFT"]);
  await expect(dock(page)).toContainText("HISTORICAL SIMULATION, NOT A FORECAST");
  await expect(head.locator('[data-metric="total_return"]')).toContainText("50.00%");
  await expect(head.locator('[data-metric="max_drawdown"] b')).toHaveClass("down");
  // The equity line keeps a readable height: a low panel scrolls instead of squashing it.
  await expect.poll(async () => (await dock(page).locator(".chart").boundingBox())!.height).toBeGreaterThan(200);
  await head.getByRole("tab", { name: "List of trades" }).click();
  await expect(head.getByRole("tab", { name: "List of trades" })).toHaveAttribute("aria-selected", "true");
  await expect(head.locator(".st-tiles")).toHaveCount(0);
  // The paper account and back: the same test is still open.
  await mockOrders(page);
  await dock(page).getByRole("tab", { name: "Paper trading" }).click();
  await expect(page.getByTestId("studio-trade")).toBeVisible();
  await dock(page).getByRole("tab", { name: "Strategy tester" }).click();
  await expect(head).toBeVisible();
  await expect(main(page)).toHaveAttribute("data-fn", "GP");
  await dock(page).getByRole("button", { name: "New test" }).click();
  await expect(dock(page).getByTestId("bt-starter")).toBeVisible();
  await expect(head).toHaveCount(0);
});

test("an earlier run opens with a double click", async ({ page }) => {
  await setup(page);
  await mockBt(page);
  await page.getByTestId("dock-BT").click();
  await page.getByRole("button", { name: "Earlier runs" }).click();
  await expect(dock(page)).toContainText("1 saved tests");
  await dock(page).locator("canvas").last().dblclick({ position: { x: 60, y: 36 } });
  await expect(page.getByTestId("tester-head")).toBeVisible();
});

// --- Screener ---

const ROWS = [
  ["AAPL", "Apple Inc.", 340, 3, 0.9, 40e6, 5e12, 0, 1980, 0, 0],
  ["XOM", "Exxon Mobil", 170, -2, -1.3, 11e6, 7e11, 0, null, 1, 1],
  ["NVDA", "NVIDIA", 217, -4, -1.8, 127e6, 5.2e12, 0, 1999, 0, 0],
];

async function openScreener(page: Page) {
  await setup(page);
  await page.route("**/api/screener?**", (r) => r.fulfill({ json: env({ rows: ROWS, count: ROWS.length, sectors: ["Technology", "Energy"], industries: ["Semiconductors", "Oil & Gas Production"], countries: ["United States"], market: "US" }) }));
  await page.route("**/api/screener", (r) => r.fulfill({ json: env({ rows: ROWS, count: ROWS.length, sectors: ["Technology", "Energy"], industries: ["Semiconductors", "Oil & Gas Production"], countries: ["United States"], market: "US" }) }));
  await cmd(page, "EQS");
  await expect(page.getByTestId("screener-bar")).toBeVisible();
}
const eqsArgs = (page: Page) => page.evaluate(() => {
  const ps = Object.values(JSON.parse(localStorage.getItem("openterm.workspace")!).panels) as { views: { fn: string; args: string[] }[]; pos: number }[];
  return ps.map((p) => p.views[p.pos]).find((v) => v.fn === "EQS")?.args.join(" ");
});

test("screener: a filter is added, changed and removed with buttons", async ({ page }) => {
  await openScreener(page);
  const bar = page.getByTestId("screener-bar");
  await expect(bar).toContainText("3 of 3 stocks");
  await page.getByTestId("screener-add").click();
  const form = page.locator(".st-ff");
  await expect(form.getByRole("button", { name: "Add" })).toBeDisabled();
  await form.getByLabel("Value").fill("1T");
  await form.getByRole("button", { name: "Add" }).click();
  await expect(bar).toContainText("2 of 3 stocks");
  await bar.getByRole("button", { name: "Change Market cap > 1T" }).click();
  await form.getByLabel("What").selectOption({ label: "Sector" });
  await form.getByLabel("Value").selectOption("Energy");
  await form.getByRole("button", { name: "Change" }).click();
  await expect(bar).toContainText("1 of 3 stocks");
  await expect.poll(() => eqsArgs(page)).toBe("SECTOR=ENERGY");
  await bar.getByRole("button", { name: "Remove Sector: Energy" }).click();
  await expect(bar).toContainText("3 of 3 stocks");
});

test("screener: a click on a title sorts, a double click opens the stock's page", async ({ page }) => {
  await openScreener(page);
  await expect(page.getByTestId("screener-bar")).toContainText("3 of 3 stocks");
  const grid = drawer(page).locator(".panel canvas").first();
  await grid.click({ position: { x: 90, y: 8 } }); // the NAME column
  await expect.poll(() => eqsArgs(page)).toBe("SORT=+NAME");
  await grid.click({ position: { x: 90, y: 8 } });
  await expect.poll(() => eqsArgs(page)).toBe("SORT=-NAME");
  await grid.dblclick({ position: { x: 330, y: 36 } }); // a number, not the name: that is a link (next test)
  await expect(page.getByTestId("symbol-head")).toContainText("NVDA");
});

test("a name in a table is a link: a click opens the company beside the list, a right click its menu", async ({ page }) => {
  await openScreener(page);
  const bar = page.getByTestId("screener-bar");
  await expect(bar).toContainText("3 of 3 stocks");
  const grid = drawer(page).locator(".panel canvas").first();
  const head = page.getByTestId("symbol-head");
  const cursor = () => grid.evaluate((el) => (el as HTMLElement).style.cursor);
  await grid.hover({ position: { x: 20, y: 36 } });
  expect(await cursor()).toBe("pointer");
  await grid.hover({ position: { x: 330, y: 36 } });
  expect(await cursor()).toBe("");
  await grid.click({ position: { x: 330, y: 36 } }); // the rest of the row still only selects
  await expect(head).toHaveCount(0);
  await grid.click({ position: { x: 20, y: 36 } });
  await expect(head).toHaveCount(1);
  const first = await head.locator(".st-chip").first().innerText();
  await expect(bar).toBeVisible(); // the list stays, and the next name changes the same page
  await grid.click({ position: { x: 20, y: 75 } });
  await expect(head.locator(".st-chip").first()).not.toHaveText(first);
  await expect(page.getByTestId("studio-tabs").getByRole("tab")).toHaveCount(2);
  await grid.click({ button: "right", position: { x: 20, y: 36 } });
  await page.getByTestId("studio-menu").getByRole("menuitem", { name: "Financials" }).click();
  await expect(main(page)).toHaveAttribute("data-fn", "FA");
  await expect(head.locator(".st-chip").first()).toHaveText(first);
  await grid.click({ button: "right", position: { x: 20, y: 36 } });
  await page.getByTestId("studio-menu").getByRole("menuitem", { name: "Chart" }).click();
  await expect(main(page)).toHaveAttribute("data-fn", "GP");
  await expect(page.getByTestId("studio-tabs").getByRole("tab")).toHaveCount(2);
});

test("screener: ready-made screens and the market switch", async ({ page }) => {
  await openScreener(page);
  const bar = page.getByTestId("screener-bar");
  await bar.getByRole("button", { name: "Ready-made screens" }).click();
  await page.getByRole("menuitem", { name: "Large companies" }).or(page.getByRole("button", { name: "Large companies" })).first().click();
  await expect.poll(() => eqsArgs(page)).toBe("MCAP>10B");
  await bar.getByRole("button", { name: "India" }).click();
  await expect.poll(() => eqsArgs(page)).toBe("MARKET=IN MCAP>10B");
});

// --- Symbol page ---

test("the chart has the company's tabs over it, and its way back keeps the chart as it was", async ({ page }) => {
  const { errors } = await setup(page);
  const tabs = page.getByTestId("company-tabs");
  await expect(tabs.getByRole("tab", { name: "Chart" })).toHaveAttribute("aria-selected", "true");
  await tabs.getByRole("tab", { name: "Financials" }).click();
  await expect(main(page)).toHaveAttribute("data-fn", "FA");
  await expect(page.getByTestId("symbol-head")).toContainText("AAPL");
  await tabs.getByRole("tab", { name: "Options" }).click(); // a part of the page too, not a drawer
  await expect(main(page)).toHaveAttribute("data-fn", "OMON");
  await expect(page.getByTestId("symbol-head")).toBeVisible();
  await expect(drawer(page)).toHaveCount(0);
  await tabs.getByRole("tab", { name: "Chart" }).click();
  await expect(main(page)).toHaveAttribute("data-fn", "GP");
  expect(await chartArgs(page)).toBe("SMA20");
  // News straight from the chart: the page opens on it, with its head.
  await page.getByTestId("studio-tabs").getByRole("button", { name: /^Close tab/ }).nth(1).click();
  await tabs.getByRole("tab", { name: "News" }).click();
  await expect(main(page)).toHaveAttribute("data-fn", "CN");
  await expect(page.getByTestId("symbol-head")).toBeVisible();
  // The name on the chart leads to the overview.
  await tabs.getByRole("tab", { name: "Chart" }).click();
  await legend(page).getByRole("button", { name: /AAPL|Apple/ }).first().click();
  await expect(main(page)).toHaveAttribute("data-fn", "DES");
  expect(errors).toEqual([]);
});

test("on a narrow screen the tabs that do not fit are under More, and the open one is in sight", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 800 });
  await setup(page);
  const more = page.getByTestId("company-more");
  await expect(page.getByTestId("company-tabs")).toBeVisible();
  await expect(more).toHaveCount(0); // all fit
  await page.setViewportSize({ width: 1000, height: 800 });
  await more.click();
  await page.getByTestId("studio-menu").getByRole("menuitem", { name: "Price history" }).click();
  await expect(main(page)).toHaveAttribute("data-fn", "HIST");
  await expect(page.getByTestId("company-tabs").getByRole("tab", { name: "Price history" })).toBeInViewport({ ratio: 1 });
  await expect(more).toBeVisible();
});

test("a company opens in a tab of its own; its tabs move inside it, and the chart stays where it was", async ({ page }) => {
  const { errors } = await setup(page);
  await cmd(page, "AAPL DES");
  const head = page.getByTestId("symbol-head");
  await expect(head.locator("h1")).toBeVisible();
  await expect(drawer(page)).toHaveCount(0);
  const tabs = page.getByTestId("studio-tabs").getByRole("tab");
  await expect(tabs).toHaveCount(2);
  await expect(page.getByTestId("symbol-chart")).toBeVisible();
  // Words, not codes, tell the two tabs of one company apart.
  await expect(tabs.first()).toHaveText(/^AAPL\s*[\d.,]+ /);
  await expect(tabs.nth(1)).toHaveText("AAPLOverview");
  await page.getByTestId("symbol-chart").getByRole("button", { name: /5 years/ }).click();
  await expect(page.getByTestId("symbol-chart").getByRole("button", { name: /5 years/ })).toHaveAttribute("aria-pressed", "true");
  await head.getByRole("tab", { name: "Financials" }).click();
  await expect(main(page)).toHaveAttribute("data-fn", "FA");
  await head.getByRole("button", { name: "Scores" }).click();
  await expect(main(page)).toHaveAttribute("data-fn", "SCORE");
  // Company news belongs to the page here.
  await head.getByRole("tab", { name: "News" }).click();
  await expect(main(page)).toHaveAttribute("data-fn", "CN");
  await expect(head).toBeVisible();
  // Back to a group: the screen one left.
  await head.getByRole("tab", { name: "Financials" }).click();
  await expect(main(page)).toHaveAttribute("data-fn", "SCORE");
  await expect(tabs).toHaveCount(2);
  await head.getByRole("tab", { name: "Chart" }).click();
  await expect(main(page)).toHaveAttribute("data-fn", "GP");
  await expect(tabs).toHaveCount(2);
  // Another company reuses the page's tab.
  await cmd(page, "MSFT DES");
  await expect(tabs).toHaveCount(2);
  await expect(head).toContainText("MSFT");
  expect(errors).toEqual([]);
});

test("GUI mode has a font of its own: a list, any installed font, and a missing one is refused", async ({ page }) => {
  await setup(page);
  const font = () => page.evaluate(() => getComputedStyle(document.querySelector(".st")!).fontFamily);
  expect(await font()).toMatch(/^"?Geist/);
  await cmd(page, "SETTINGS");
  const prefs = page.getByTestId("studio-settings");
  await prefs.getByRole("button", { name: "Look", exact: true }).click();
  const row = (name: string) => prefs.locator(".st-row").filter({ has: page.getByText(name, { exact: true }) });
  const list = row("Font").locator("select");
  await list.selectOption("Inter");
  await expect.poll(font).toMatch(/^"?Inter/);
  // A name that is not on this computer changes nothing and says so.
  await list.selectOption("*");
  await page.getByTestId("own-font").fill("No Such Font");
  await page.getByTestId("own-font").press("Enter");
  await expect(row("Name of the font").getByRole("alert")).toContainText("No Such Font");
  expect(await font()).toMatch(/^"?Inter/);
  // The terminal modes keep their own font.
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--font-user"))).toBe("");
  await list.selectOption("");
  await expect.poll(font).toMatch(/^"?Geist/);
});
