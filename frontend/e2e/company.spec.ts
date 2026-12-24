import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./app";

// The company page (DES): every tile loads by itself, says where its numbers come from, and the headlines work from the keyboard.
// Mocked routes only. Numbers are MADE-UP test data in the backend's shape.

const now = () => Date.now() / 1000;
const env = (data: unknown, extra = {}) => ({ data, source: "test feed", as_of: now(), age_s: 5, stale: false, fallback_from: [], ...extra });
const notFound = (error: string) => ({ status: 404, json: { error, kind: "not_found" } });

const items = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, title: `headline ${i}`, url: `https://news.invalid/${i}`, publisher: "test wire", published: Math.floor(now()) - 60 * i, source: "test" }));
const line = (key: string, label: string, unit: string, values: (number | null)[]) => ({ key, label, unit, values, flags: values.map(() => ""), tags: values.map(() => null) });

/** `asked` collects the paths requested, so a test can prove what was NOT asked for. */
async function setup(page: Page, opts: { type?: string; news?: "down" | "none"; width?: number } = {}) {
  const asked: string[] = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/api/")) asked.push(u.pathname); });
  if (opts.width) await page.setViewportSize({ width: opts.width, height: 900 });
  await page.routeWebSocket(/\/ws$/, (route) => {
    route.onMessage((m) => {
      const msg = JSON.parse(String(m));
      if (msg[0] === "ping") route.send(JSON.stringify(["pong", msg[1], Date.now()]));
    });
  });
  await page.route("**/api/quote?**", (r) => {
    const syms = new URL(r.request().url()).searchParams.get("symbols")!.split(",");
    const q = (s: string) => ({ symbol: s, name: s, currency: "INR", exchange: "NSE", tz: "UTC", price: 100, prev_close: 99, change: 1, change_pct: 1, open: null, high: 101, low: 98, volume: 1, high_52w: 150, low_52w: 50, market_time: Math.floor(now()), source: "yahoo", as_of: now() });
    return r.fulfill({ json: { results: Object.fromEntries(syms.map((s) => [s, env(q(s), { source: "yahoo" })])) } });
  });
  await page.route("**/api/profile?**", (r) => r.fulfill({ json: env({ symbol: "TEST.NS", name: "Test Industries Limited", currency: "INR", quote_type: opts.type ?? "EQUITY", sector: "Energy", description: "Makes tests.", market_cap: 5e12, pe: 20, source: "yahoo" }) }));
  await page.route("**/api/history?**", (r) => {
    const t = Array.from({ length: 250 }, (_, i) => 1_790_000_000 + i * 86400);
    const c = t.map((_, i) => 100 + i * 0.1);
    return r.fulfill({ json: env({ symbol: "TEST.NS", range: "1y", interval: "1d", currency: "INR", exchange: "NSE", tz: "UTC", t, o: c, h: c, l: c, c, v: c.map(() => 1), source: "yahoo", as_of: 0 }) });
  });
  await page.route("**/api/fa?**", (r) => r.fulfill({ json: env({
    symbol: "TEST.NS", cik: 0, name: "Test Industries", currency: "USD", period: "A", source: "yahoo_fa",
    periods: [2026, 2025].map((y) => ({ key: String(y), label: `FY${y}`, end: `${y}-03-31`, start: null, fy: y, fp: "FY", form: null, filed: null, derived: false })),
    statements: { IS: [line("revenue", "Revenue", "USD", [20158e6, 19277e6]), line("net_income", "Net income", "USD", [3313e6, 3158e6])], BS: [], CF: [] },
  }, { source: "yahoo_fa" }) }));
  await page.route("**/api/holders?**", (r) => r.fulfill({ json: env({
    symbol: "TEST.NS", breakdown: { insiders_pct: 0.5186, institutions_pct: 0.2855, institutions_float_pct: null, institutions_count: 384 },
    institutions: [{ holder: "Test Fund House", pct_held: 0.0796, shares: 1, value: 1, pct_change: null, report_date: "2026-09-30" }], funds: [], source: "yahoo_own",
  }) }));
  await page.route("**/api/news?**", (r) => {
    if (opts.news === "down") return r.fulfill({ status: 502, json: { error: "ALL NEWS SOURCES DOWN", kind: "unavailable" } });
    if (opts.news === "none") return r.fulfill(notFound("NO HEADLINES FOUND"));
    return r.fulfill({ json: env({ kind: "symbol", query: "TEST.NS", items, failed: [] }) });
  });
  await openApp(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("TEST.NS DES");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  return asked;
}

test("one page: chart, accounts, news and holders, each with its source, and the accounts' own currency", async ({ page }) => {
  await setup(page, { width: 1440 });
  const accounts = page.getByTestId("des-tile-accounts");
  await expect(accounts).toContainText("20,158");
  await expect(accounts).toContainText("16.4%"); // net margin, 3,313 / 20,158
  // The price is in rupees and the accounts are in dollars: the tile must say so.
  await expect(accounts).toContainText("USD MILLIONS");
  await expect(accounts.locator(".hb-meta")).toContainText("5S");
  await expect(page.getByTestId("des-chart")).toContainText("+24.90%");
  await expect(page.getByTestId("des-chart").getByRole("img")).toHaveAttribute("aria-label", /low 100\.00, high 124\.90/);
  const holders = page.getByTestId("des-tile-holders");
  for (const text of ["51.86%", "28.55%", "Test Fund House", "7.96%", "2026-09-30"]) await expect(holders).toContainText(text);
  await expect(page.getByTestId("des-tile-news").locator(".hn")).toHaveCount(8);
  // Wide panel: the tiles sit in pairs.
  const [price, figures] = [await page.getByTestId("des-tile-price").boundingBox(), await page.getByTestId("des-tile-figures").boundingBox()];
  expect(figures!.y).toBe(price!.y);
});

test("a narrow panel puts the tiles under each other, with nothing wider than the panel", async ({ page }) => {
  await setup(page, { width: 700 });
  await expect(page.getByTestId("des-tile-accounts")).toContainText("20,158");
  const [price, figures] = [await page.getByTestId("des-tile-price").boundingBox(), await page.getByTestId("des-tile-figures").boundingBox()];
  expect(figures!.y).toBeGreaterThan(price!.y + price!.height);
  expect(await page.locator(".des").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("J and K move through the headlines and Enter opens the article; Enter before that opens nothing", async ({ page, context }) => {
  await context.route("https://news.invalid/**", (r) => r.fulfill({ contentType: "text/html", body: "article" }));
  await setup(page);
  const news = page.getByTestId("des-tile-news");
  await expect(news).toContainText("headline 0");
  await page.keyboard.press("Enter");
  await expect(news.locator('[aria-selected="true"]')).toHaveCount(0);
  await page.keyboard.press("j");
  await expect(news.locator('[aria-selected="true"]')).toContainText("headline 0");
  await page.keyboard.press("j");
  await expect(news.locator('[aria-selected="true"]')).toContainText("headline 1");
  const [article] = await Promise.all([context.waitForEvent("page"), page.keyboard.press("Enter")]);
  expect(article.url()).toBe("https://news.invalid/1");
  expect(context.pages()).toHaveLength(2); // the Enter pressed first, with no row selected, opened no page
});

test("a source that is down takes only its own tile with it, and F5 asks every source again", async ({ page }) => {
  const asked = await setup(page, { news: "down" });
  await expect(page.getByTestId("des-tile-news")).toContainText("ERR ALL NEWS SOURCES DOWN");
  await expect(page.getByTestId("des-tile-accounts")).toContainText("20,158");
  await expect(page.getByTestId("des-tile-holders")).toContainText("51.86%");
  const count = (p: string) => asked.filter((x) => x === p).length;
  const before = ["/api/fa", "/api/holders", "/api/news", "/api/history"].map(count);
  await page.keyboard.press("F5");
  await expect.poll(() => ["/api/fa", "/api/holders", "/api/news", "/api/history"].every((p, i) => count(p) > before[i])).toBe(true);
});

test("no headlines is an answer, not an error", async ({ page }) => {
  await setup(page, { news: "none" });
  const note = page.getByTestId("des-tile-news").locator(".des-note");
  await expect(note).toHaveText("NO HEADLINES FOUND");
  await expect(note).not.toHaveClass(/err/);
});

test("a fund has no accounts or holders of its own, so neither is shown", async ({ page }) => {
  await setup(page, { type: "ETF" });
  await expect(page.getByTestId("des-tile-news")).toContainText("headline 0");
  await expect(page.getByTestId("des-tile-company")).toBeVisible();
  await expect(page.getByTestId("des-tile-accounts")).toHaveCount(0);
  await expect(page.getByTestId("des-tile-holders")).toHaveCount(0);
});
