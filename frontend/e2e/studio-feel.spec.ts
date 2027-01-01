import { expect, test, type Page } from "@playwright/test";
import { bars, env, quote } from "./p19util";
import { chartArgs, legend, main, setup } from "./studioUtil";

/** GUI mode, the chart under the mouse: drawings that can be taken and moved, older candles, the price scale, and a length typed on the chart. */

type Pt = { t: number; p: number };
type Saved = { drawings: { kind: string; pts: unknown[] }[] }[];
const tool = (page: Page, name: string) => page.getByTestId("studio-left").getByRole("button", { name, exact: true });
const pts = (saved: Saved) => (saved.at(-1)?.drawings[0]?.pts ?? []) as Pt[];
/** Pulls the mouse between two spots, given in parts of the chart's width and height. */
async function pull(page: Page, from: [number, number], to: [number, number], drop = true) {
  const b = (await main(page).locator(".chart").boundingBox())!;
  const at = ([x, y]: [number, number]) => [b.x + b.width * x, b.y + b.height * y] as const;
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at(to), { steps: 8 });
  if (drop) await page.mouse.up();
}
/** Draws one line by pressing, pulling and letting go, and gives its points. */
async function line(page: Page, saved: Saved) {
  await tool(page, "Line").click();
  await pull(page, [0.3, 0.3], [0.6, 0.5]);
  await expect.poll(() => saved.at(-1)?.drawings.map((d) => d.kind)).toEqual(["SEG"]);
  return pts(saved);
}
/** The dates at two spots of the chart, as the legend names them: they say which candles are on show. */
async function dates(page: Page) {
  const b = (await main(page).locator(".chart").boundingBox())!;
  const out: number[] = [];
  for (const x of [0.3, 0.7]) {
    await page.mouse.move(b.x + b.width * x, b.y + 200);
    out.push(Date.parse((await legend(page).locator(".st-lg-v").getAttribute("title"))!));
  }
  return out;
}

test("a line is pulled out in one go, then moved as a whole, and one point of it on its own", async ({ page }) => {
  const { errors, saved } = await setup(page);
  await expect(legend(page)).toContainText("SMA20");
  const first = await line(page, saved);
  expect(first).toHaveLength(2);
  expect(first[1].t).toBeGreaterThan(first[0].t);
  expect(first[1].p).toBeLessThan(first[0].p);

  // Taken in its middle, 0.1 to the right and up: both points move by the same.
  await pull(page, [0.45, 0.4], [0.55, 0.3]);
  await expect.poll(() => pts(saved)[0].t).toBeGreaterThan(first[0].t);
  const second = pts(saved);
  expect(second[1].t).toBeGreaterThan(first[1].t);
  expect(second[0].p).toBeGreaterThan(first[0].p);
  expect(second[0].p - first[0].p).toBeCloseTo(second[1].p - first[1].p, 1);

  // Taken at its first point (now at 0.4, 0.2): the other one stays.
  await pull(page, [0.4, 0.2], [0.35, 0.6]);
  await expect.poll(() => pts(saved)[0].p).toBeLessThan(second[0].p);
  expect(pts(saved)[1]).toEqual(second[1]);

  // Each drag is one step back.
  await page.keyboard.press("Control+z");
  await expect.poll(() => pts(saved)).toEqual(second);
  await page.keyboard.press("Control+z");
  await expect.poll(() => pts(saved)).toEqual(first);
  expect(errors).toEqual([]);
});

test("Esc gives a drag up, a locked line stays, and pulling beside a line scrolls the chart", async ({ page }) => {
  const { errors, saved } = await setup(page);
  await expect(legend(page)).toContainText("SMA20");
  await line(page, saved);
  const puts = saved.length;
  await pull(page, [0.45, 0.4], [0.55, 0.3], false);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.getByTestId("draw-bar").getByRole("button", { name: "Lock", exact: true }).click();
  await expect.poll(() => saved.length).toBe(puts + 1); // the lock, and no move before it
  const before = await dates(page);
  await pull(page, [0.45, 0.4], [0.35, 0.3]);
  await expect.poll(async () => (await dates(page))[0]).toBeGreaterThan(before[0]); // the chart went along instead
  expect(saved.length).toBe(puts + 1);
  await expect(page.getByTestId("draw-bar")).toBeVisible(); // and a scroll does not drop the selection
  expect(errors).toEqual([]);
});

test("the magnet puts a point on a price of its candle", async ({ page }) => {
  const { errors, saved } = await setup(page);
  await expect(legend(page)).toContainText("SMA20");
  const b = (await main(page).locator(".chart").boundingBox())!;
  const first = await line(page, saved); // without the magnet: its two prices tell how many pixels a price is
  const perPx = (first[0].p - first[1].p) / (b.height * 0.2);
  const x = b.x + b.width * 0.5;
  await page.mouse.move(x, b.y + 200);
  const high = Number(/H(\d+\.\d+)/.exec((await legend(page).textContent())!)![1]);
  const y = b.y + b.height * 0.3 + (first[0].p - high) / perPx - 12; // 12 pixels above the top of that candle
  await page.keyboard.press("Escape");
  await tool(page, "Magnet").click();
  await expect(tool(page, "Magnet")).toHaveAttribute("aria-pressed", "true");
  for (const ctrl of [false, true]) {
    if (ctrl) await page.keyboard.down("Control"); // turns the magnet round while it is held
    await tool(page, "Line").click();
    const n = saved.length;
    await page.mouse.click(x, y);
    await page.mouse.click(x + 200, y - 100);
    await expect.poll(() => saved.length).toBeGreaterThan(n);
    const got = (saved.at(-1)!.drawings.at(-1)!.pts as Pt[])[0].p;
    if (ctrl) expect(Math.abs(got - high)).toBeGreaterThan(perPx * 6);
    else expect(got).toBeCloseTo(high, 1);
    await page.keyboard.up("Control");
  }
  expect(errors).toEqual([]);
});

test("scrolling back loads older candles without a jump, and a button goes back to the newest", async ({ page }) => {
  const { errors } = await setup(page);
  const DAY = 86400;
  const end = 20_000 * DAY;
  const asked: string[] = [];
  const size: Record<string, number> = { "1Y": 250, "2Y": 500, "5Y": 500 };
  await page.route("**/api/history?**", (r) => {
    const u = new URL(r.request().url());
    const range = (u.searchParams.get("range") ?? "").toUpperCase();
    asked.push(`${range} ${u.searchParams.get("interval") ?? ""}`.trim());
    const n = size[range] ?? 250;
    const t = Array.from({ length: n }, (_, i) => end - (n - 1 - i) * DAY);
    const c = t.map((s) => 100 + 10 * Math.sin(s / DAY / 9));
    return r.fulfill({ json: env({ symbol: "MSFT", range, interval: "1d", currency: "USD", exchange: "X", tz: "UTC", t, o: c, h: c.map((v) => v + 1), l: c.map((v) => v - 1), c, v: c.map(() => 1000), source: "yahoo", as_of: 0 }) });
  });
  await page.evaluate(() => {
    const w = JSON.parse(localStorage.getItem("openterm.workspace")!);
    w.panels[1].views[0].security = { symbol: "MSFT" };
    localStorage.setItem("openterm.workspace", JSON.stringify(w));
  });
  await page.reload();
  await expect(legend(page)).toContainText("MSFT");
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  const toNewest = page.getByRole("button", { name: "Go to the newest candle" });
  await expect(toNewest).toHaveCount(0);

  await pull(page, [0.15, 0.3], [0.7, 0.3]);
  await expect.poll(() => asked.at(-1)).toBe("2Y 1d"); // the candle length stays, whatever a 2-year chart would pick
  await expect(toNewest).toBeVisible();
  await page.waitForTimeout(300); // one load is enough for this scroll: a second one would mean the chart misjudged where it stands
  expect(asked.at(-1)).toBe("2Y 1d");
  // 0.3 of the width was empty before the older candles came; now a candle from before the first year stands there.
  await expect.poll(async () => (await dates(page))[0]).toBeLessThan((end - 249 * DAY) * 1000);
  const [, right] = await dates(page);
  expect(right).toBeGreaterThan((end - 249 * DAY) * 1000);
  expect(await chartArgs(page)).toBe("SMA20"); // the chosen range is still the chosen range

  await toNewest.click();
  await expect(toNewest).toHaveCount(0);
  // The range that is on already shows its year whole again, without the older candles.
  await page.getByTestId("studio-bottom").getByRole("button", { name: "1Y", exact: true }).click();
  await expect.poll(async () => (await dates(page))[0]).toBeGreaterThan((end - 200 * DAY) * 1000);
  expect(errors).toEqual([]);
});

test("the zoom and a pulled price scale stay when the chart type changes, and Auto lets the scale follow again", async ({ page }) => {
  const { errors } = await setup(page);
  await expect(legend(page)).toContainText("SMA20");
  const auto = page.getByTestId("studio-bottom").getByRole("button", { name: "Auto", exact: true });
  await expect(auto).toHaveAttribute("aria-pressed", "true");
  const b = (await main(page).locator(".chart").boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.5, b.y + 200);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -200);
  await page.mouse.move(b.x + b.width - 20, b.y + 150);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 20, b.y + 260, { steps: 6 });
  await page.mouse.up();
  await expect(auto).toHaveAttribute("aria-pressed", "false");
  const before = await dates(page);
  await page.getByRole("button", { name: "Chart type" }).click();
  await page.getByRole("menuitem", { name: /^Line/ }).first().click();
  await expect.poll(() => chartArgs(page)).toContain("LINE");
  expect(await dates(page)).toEqual(before);
  await expect(auto).toHaveAttribute("aria-pressed", "false");
  await auto.click();
  await expect(auto).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

test("a number typed on the chart is a candle length, and the range gives way when the length does not reach it", async ({ page }) => {
  const { errors } = await setup(page);
  await page.route("**/api/history/limits?**", (r) => r.fulfill({ json: { symbol: "AAPL", intraday_days: { "5m": 60, "15m": 60, "60m": 730 }, source: "yahoo" } }));
  await expect(legend(page)).toContainText("SMA20");
  const field = page.getByTestId("quick-length").getByRole("textbox", { name: "Candle length" });
  await main(page).locator(".chart").click({ position: { x: 300, y: 300 } });
  await page.keyboard.type("15");
  await expect(field).toHaveValue("15");
  await expect(page.getByTestId("quick-length")).toContainText("15 minutes per candle");
  await page.keyboard.press("Enter");
  await expect(field).toHaveCount(0);
  await expect.poll(() => chartArgs(page)).toBe("1M 15m SMA20");
  // The other way round: 15-minute candles do not reach a year back, so that range picks its own.
  await page.getByTestId("studio-bottom").getByRole("button", { name: "1Y", exact: true }).click();
  await expect.poll(() => chartArgs(page)).toBe("1Y SMA20");
  await page.getByTestId("studio-bottom").getByRole("button", { name: "1M", exact: true }).click();
  await expect.poll(() => chartArgs(page)).toBe("1M SMA20");
  // The focus is back on the chart, so the next length can be typed at once.
  await page.keyboard.type("1D");
  await page.keyboard.press("Enter");
  await expect.poll(() => chartArgs(page)).toBe("1M DAILY SMA20");
  // No such length: it says what it takes, and Esc leaves the chart alone.
  await page.keyboard.type("7");
  await expect(page.getByTestId("quick-length")).toContainText("Try 15");
  await page.keyboard.press("Enter");
  await expect(field).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  expect(await chartArgs(page)).toBe("1M DAILY SMA20");
  await page.keyboard.type("5y");
  await page.keyboard.press("Enter");
  await expect.poll(() => chartArgs(page)).toBe("5Y DAILY SMA20");
  // The menu gives daily candles too, not the 1-day range.
  await page.getByTestId("studio-interval").click();
  await page.getByRole("menuitem", { name: "Weekly" }).click();
  await expect.poll(() => chartArgs(page)).toBe("5Y 1wk SMA20");
  await page.getByTestId("studio-interval").click();
  await page.getByRole("menuitem", { name: "Daily" }).click();
  await expect.poll(() => chartArgs(page)).toBe("5Y DAILY SMA20");
  expect(errors).toEqual([]);
});

test("the price scale can sit on the left, and drawings and the mouse follow it", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("openterm.chartLook", JSON.stringify({ leftScale: true })));
  const { errors, saved } = await setup(page);
  await expect(legend(page)).toContainText("SMA20");
  const box = (await main(page).locator(".chart").boundingBox())!;
  // The legend starts beside the scale, not on it, and the drawing layer adds no scroll bar.
  await expect.poll(async () => (await legend(page).boundingBox())!.x - box.x).toBeGreaterThan(40);
  expect(await main(page).locator(".chart").evaluate((el) => el.parentElement!.scrollWidth <= el.parentElement!.clientWidth)).toBe(true);
  const first = await line(page, saved);
  // Taken where it was drawn: the drawing is under the mouse, not a scale's width beside it.
  await pull(page, [0.45, 0.4], [0.55, 0.3]);
  await expect.poll(() => pts(saved)[0].t).toBeGreaterThan(first[0].t);
  expect(pts(saved)[0].p).toBeGreaterThan(first[0].p);
  expect(errors).toEqual([]);
});

test("the side panel lists and deletes indicator and drawing alerts, and a line can be given one", async ({ page }) => {
  const now = Date.now() / 1000;
  let indicator = [{ id: "i1", type: "ind", symbol: "AAPL", rule: "RSI14<30", status: "active", created: now, note: "NOT CHECKED: PROVIDER DOWN" }];
  const drawing: object[] = [{ id: "d1", type: "draw", symbol: "AAPL", kind: "PCHAN", drawing_id: "x", status: "triggered", created: now, triggered_at: now, note: "PRICE 101" }];
  const asked: { id?: string }[] = [];
  await page.route("**/api/smartalerts**", (r) => r.fulfill({ json: { indicator, drawing, every_min: 15 } }));
  await page.route("**/api/smartalerts/i1", (r) => { indicator = []; return r.fulfill({ json: { deleted: "i1" } }); });
  await page.route("**/api/smartalerts/drawing", (r) => {
    asked.push(r.request().postDataJSON());
    drawing.push({ id: "d2", type: "draw", symbol: "AAPL", kind: "TREND", drawing_id: "y", status: "active", created: now, note: "" });
    return r.fulfill({ json: { alert: drawing[1] } });
  });
  const { errors, saved } = await setup(page);
  await page.getByRole("button", { name: "Alerts", exact: true }).click();
  const box = page.getByTestId("studio-alerts");
  await expect(box).toContainText("RSI14<30 on AAPL, daily candles");
  await expect(box).toContainText("PROVIDER DOWN"); // a check that could not run is never silent
  await box.getByRole("tab", { name: "Log" }).click();
  await expect(box).toContainText("AAPL leaves your channel");
  await box.getByRole("tab", { name: "Alerts" }).click();
  await box.getByRole("button", { name: /^Delete: RSI14/ }).click();
  await expect(box).not.toContainText("RSI14<30");

  // A line that ends at its points cannot alert: the button says so. One that runs on can.
  await line(page, saved);
  await expect(page.getByTestId("draw-bar").getByRole("button", { name: "Add alert" })).toBeDisabled();
  expect(asked).toEqual([]);
  expect(errors).toEqual([]);
});

test("the details say how the price did and whether the market is open", async ({ page }) => {
  const now = Math.floor(Date.now() / 1000);
  const { errors } = await setup(page);
  await expect(page.getByTestId("studio-performance")).toContainText("1 month");
  await expect(page.getByTestId("studio-market")).toHaveCount(0); // this source gives no hours, so nothing is claimed
  await page.route("**/api/quote?**", (r) => r.fulfill({ json: { results: { AAPL: env({ ...quote("AAPL", 100), session: [now - 3600, now + 3600] }) } } }));
  await page.reload();
  await expect(page.getByTestId("studio-market")).toContainText("Market open, closes");
  expect(errors).toEqual([]);
});

test("an old copy of the prices is replaced by the fresh one without a click", async ({ page }) => {
  const { errors } = await setup(page);
  let n = 0;
  await page.route("**/api/history?**", (r) => {
    const u = new URL(r.request().url());
    return r.fulfill({ json: { ...env(bars("AAPL", u.searchParams.get("range") ?? "", "1d")), stale: !u.searchParams.get("interval") && n++ === 0 } }); // the details panel names its interval, the chart does not
  });
  await page.reload();
  await expect(legend(page)).toContainText("Old data");
  await expect(legend(page)).not.toContainText("Old data", { timeout: 8000 });
  expect(errors).toEqual([]);
});
