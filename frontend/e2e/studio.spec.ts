import { expect, test, type Page } from "@playwright/test";
import { env } from "./p19util";
import { setup, main, legend, chartArgs, drawer } from "./studioUtil";

/** The GUI shell (src/studio): one chart with toolbars around it, every other screen in a drawer. Mocked routes only (no network). */

test("a screen opens in the drawer, the chart stays, and closing the drawer leaves only the chart", async ({ page }) => {
  const { errors } = await setup(page);
  await expect(legend(page)).toContainText("AAPL");
  await page.getByTestId("rail-CAL").click();
  await expect(drawer(page).locator(".panel")).toHaveAttribute("data-fn", "CAL");
  await expect(main(page)).toHaveAttribute("data-fn", "GP");
  await expect(page.getByTestId("rail-CAL")).toHaveAttribute("aria-pressed", "true");
  // Another screen reuses the drawer; the drawer is not a tab.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("EQS");
  await page.keyboard.press("Enter");
  await expect(drawer(page).locator(".panel")).toHaveAttribute("data-fn", "EQS");
  await expect(page.getByTestId("studio-tabs").getByRole("tab")).toHaveCount(1);
  await page.getByTestId("drawer-close").click();
  await expect(drawer(page)).toHaveCount(0);
  await expect(main(page)).toHaveAttribute("data-fn", "GP");
  expect(errors).toEqual([]);
});

test("a ticker on its own opens the chart: from the home page, and from a drawer without losing the indicators", async ({ page }) => {
  const type = async (text: string) => {
    await page.keyboard.press("Control+k");
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  };
  const home = { layout: { t: "leaf", id: 1 }, panels: { 1: { id: 1, views: [{ fn: "HOME", args: [] }], pos: 0 } }, focus: 1, maximized: null };
  await setup(page, { workspace: home });
  await expect(main(page)).toHaveAttribute("data-fn", "HOME");
  await type("AAPL");
  await expect(main(page)).toHaveAttribute("data-fn", "GP");
  await expect(legend(page)).toContainText("AAPL");
  await type("AAPL GP 5Y SMA20");
  await expect.poll(() => chartArgs(page)).toBe("5Y SMA20");
  await page.getByTestId("rail-CAL").click();
  await expect(drawer(page).locator(".panel")).toHaveAttribute("data-fn", "CAL");
  await type("MSFT");
  await expect(legend(page)).toContainText("MSFT");
  expect(await chartArgs(page)).toBe("5Y SMA20");
});

test("typing anywhere opens the search box; a screen's code opens it, for the chart's security", async ({ page }) => {
  await setup(page);
  await expect(legend(page)).toContainText("AAPL");
  await page.getByTestId("studio-symbol").click();
  await expect(page.locator("#cmdline")).toBeFocused();
  await page.keyboard.type("N");
  await page.keyboard.press("Enter");
  await expect(drawer(page).locator(".panel")).toHaveAttribute("data-fn", "N");
  await expect(page.locator("#cmdline")).not.toBeFocused(); // the box closed itself
  await expect(main(page)).toHaveAttribute("data-fn", "GP");
});

test("one Esc closes the search box", async ({ page }) => {
  await setup(page);
  await page.getByTestId("studio-symbol").click();
  await page.keyboard.type("news");
  await expect(page.locator(".ac")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#cmdline")).not.toBeFocused();
  await expect(page.getByTestId("studio-search")).toHaveCSS("pointer-events", "none");
});

test("a watchlist row changes the chart's security and keeps its range and indicators", async ({ page }) => {
  await setup(page);
  await expect(page.getByTestId("studio-details")).toContainText("AAPL");
  await page.getByTestId("studio-bottom").getByRole("button", { name: "5Y" }).click();
  await page.getByTestId("studio-watch").getByRole("button", { name: /MSFT/ }).click();
  await expect(legend(page)).toContainText("MSFT");
  await expect(page.getByTestId("studio-bottom").getByRole("button", { name: "5Y" })).toHaveAttribute("aria-pressed", "true");
  await expect(legend(page)).toContainText("SMA20");
  await expect(page.getByTestId("studio-details")).toContainText("MSFT");
});

test("no watchlist yet: the panel says so and offers to make one", async ({ page }) => {
  await setup(page, { lists: false });
  await expect(page.getByTestId("studio-watch")).toContainText("You have no watchlist yet");
  await page.getByRole("button", { name: "Add another company" }).click();
  await expect(page.locator("#cmdline")).toHaveValue("WL MAIN ADD ");
  await page.keyboard.press("Escape");
  const [sent] = await Promise.all([page.waitForRequest((r) => /watchlists\/MAIN/.test(r.url()) && r.method() !== "GET"), page.getByRole("button", { name: "Add AAPL" }).click()]);
  expect(sent.postDataJSON()).toMatchObject({ add: ["AAPL"] });
});

test("the toolbar menus change candle length and chart type, and work from the keyboard", async ({ page }) => {
  await setup(page);
  await expect(legend(page)).toContainText("AAPL");
  await page.getByTestId("studio-interval").click();
  await page.getByRole("menuitem", { name: "Weekly", exact: true }).click();
  await expect(page.getByTestId("studio-interval")).toHaveText("1W");
  await page.getByTestId("studio-type").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("studio-menu")).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Candles", exact: true })).toBeFocused(); // the current choice
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect.poll(() => chartArgs(page)).toContain("HOLLOW");
  await page.getByTestId("studio-type").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("studio-menu")).toHaveCount(0);
  await expect(page.getByTestId("studio-type")).toBeFocused();
});

test("a drawing tool from the left bar is placed with two clicks on the chart", async ({ page }) => {
  const { saved } = await setup(page);
  await expect(legend(page)).toContainText("AAPL");
  await page.getByRole("button", { name: "Trend tools" }).click();
  await page.getByRole("menuitem", { name: "Ray", exact: true }).click();
  await expect(page.getByTestId("gp-draw-mode")).toContainText("1/2");
  const box = (await main(page).locator("canvas").first().boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.4);
  await expect(page.getByTestId("gp-draw-mode")).toContainText("2/2");
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.3);
  await expect(page.getByTestId("gp-draw-mode")).toHaveCount(0);
  await expect.poll(() => saved.at(-1)?.drawings.map((d) => [d.kind, d.pts.length])).toEqual([["RAY", 2]]);
});

test("the drawer can become a tab, a new tab shows the start page, and tabs close", async ({ page }) => {
  await setup(page);
  await page.getByTestId("rail-PORT").click();
  await drawer(page).getByRole("button", { name: "Open as a tab" }).click();
  await expect(drawer(page)).toHaveCount(0);
  await expect(page.getByTestId("studio-tabs").getByRole("tab")).toHaveCount(2);
  await expect(main(page)).toHaveAttribute("data-fn", "PORT");
  await expect(page.getByTestId("studio-left")).toHaveCount(0); // drawing tools belong to a chart
  await page.getByRole("button", { name: "New tab" }).click();
  await expect(page.getByTestId("studio-new")).toBeVisible();
  await page.getByTestId("studio-new").getByRole("button", { name: "Calendars" }).click();
  await expect(main(page)).toHaveAttribute("data-fn", "ECO"); // an empty tab is filled, no drawer
  await page.getByRole("button", { name: /^Close tab/ }).last().click();
  await expect(page.getByTestId("studio-tabs").getByRole("tab")).toHaveCount(2);
});

test("switching mode with the drawer open keeps both panels, and the drawer is back on return", async ({ page }) => {
  const { errors } = await setup(page);
  await page.getByTestId("rail-CAL").click();
  await expect(drawer(page)).toBeVisible();
  await page.keyboard.press("Alt+g"); // terminal
  await expect(page.locator("html")).toHaveAttribute("data-shell", "terminal");
  await expect(page.locator(".gt-tab")).toHaveCount(2);
  await page.keyboard.press("Alt+g"); // keyboard only
  await expect(page.locator(".panel")).toHaveCount(2);
  await page.keyboard.press("Alt+g"); // gui
  await expect(drawer(page).locator(".panel")).toHaveAttribute("data-fn", "CAL");
  expect(errors).toEqual([]);
});

test("closing the drawer's panel with the keyboard, and closing the only chart, never leaves an empty window", async ({ page }) => {
  const { errors } = await setup(page);
  await page.getByTestId("rail-CAL").click();
  await expect(drawer(page).locator(".panel")).toHaveAttribute("data-fn", "CAL");
  await page.keyboard.press("Alt+w");
  await expect(drawer(page)).toHaveCount(0);
  await expect(main(page)).toHaveAttribute("data-fn", "GP");
  await page.getByRole("button", { name: /^Close tab/ }).click();
  await expect(page.getByTestId("studio-new")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a new tab after the drawer was closed with the keyboard is a tab, not an empty drawer", async ({ page }) => {
  const { errors } = await setup(page);
  await page.getByTestId("rail-CAL").click();
  await expect(drawer(page).locator(".panel")).toHaveAttribute("data-fn", "CAL");
  await expect(drawer(page).getByRole("button", { name: "Back" })).toHaveCount(0); // nothing came before it
  await page.keyboard.press("Alt+w");
  await expect(drawer(page)).toHaveCount(0);
  await page.getByRole("button", { name: "New tab" }).click(); // it gets the number the drawer had
  await expect(page.getByTestId("studio-new")).toBeVisible();
  await expect(drawer(page)).toHaveCount(0);
  await expect(page.getByTestId("studio-tabs").getByRole("tab")).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("a screen opens at its top, not where the one before it was scrolled to", async ({ page }) => {
  const { errors } = await setup(page);
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.getByRole("button", { name: "New tab" }).click();
  const open = async (code: string) => {
    await page.keyboard.press("Control+k");
    await page.keyboard.type(code);
    await page.keyboard.press("Enter");
    await expect(main(page)).toHaveAttribute("data-fn", code);
  };
  /** The furthest any part of the screen is scrolled. */
  const scrolled = () => main(page).evaluate((el) => Math.max(0, ...[...el.querySelectorAll(".pb, .pb *")].map((x) => x.scrollTop)));
  await open("SETTINGS");
  await main(page).getByRole("button", { name: "Charts", exact: true }).click(); // a part that is longer than the window
  await main(page).evaluate((el) => el.querySelectorAll(".pb, .pb *").forEach((x) => { x.scrollTop = 300; }));
  expect(await scrolled()).toBeGreaterThan(0);
  await open("HELP");
  expect(await scrolled()).toBe(0);
  expect(errors).toEqual([]);
});

// --- step 3: legend, right-click menu, settings window, drawing toolbar ---

const canvas = async (page: Page) => (await main(page).locator("canvas").first().boundingBox())!;
const drawRay = async (page: Page) => {
  await expect(legend(page)).toContainText("AAPL");
  await page.getByRole("button", { name: "Trend tools" }).click();
  await page.getByRole("menuitem", { name: "Ray", exact: true }).click();
  const b = await canvas(page);
  await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.5);
  await page.mouse.click(b.x + b.width * 0.6, b.y + b.height * 0.5); // level, so any point to its right is on it
  await expect(page.getByTestId("draw-bar")).toBeVisible();
  return b;
};

test("the legend names the security and its source, follows the pointer, and hides or removes an indicator", async ({ page }) => {
  const { errors } = await setup(page);
  const lg = legend(page);
  await expect(lg).toContainText("Yahoo");
  await expect(lg).toContainText(/O[\d.,]+ {2}H[\d.,]+ {2}L[\d.,]+ {2}C[\d.,]+/);
  await expect(lg.locator('[data-study="SMA20"] .st-lg-n')).toContainText(/\d/);
  const newest = await lg.locator(".st-lg-v").textContent();
  const b = await canvas(page);
  await page.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.5);
  await expect(lg.locator(".st-lg-v")).not.toHaveText(newest!);
  await lg.locator('[data-study="SMA20"]').hover();
  await lg.getByRole("button", { name: "Hide SMA20" }).click();
  await expect(lg.locator('[data-study="SMA20"]')).toHaveClass(/off/);
  expect(await chartArgs(page)).toContain("SMA20"); // hidden, not removed
  await lg.getByRole("button", { name: "Remove SMA20" }).click();
  await expect(lg.locator("[data-study]")).toHaveCount(0);
  expect(await chartArgs(page)).not.toContain("SMA20");
  expect(errors).toEqual([]);
});

test("right-click on the chart: an alert at that price, and remove the indicators", async ({ page }) => {
  const created: { symbol: string; value: number }[] = [];
  await page.route("**/api/alerts**", (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ json: { alerts: [] } });
    const body = r.request().postDataJSON();
    created.push(body);
    return r.fulfill({ json: { id: 1, ...body, status: "active", created_at: 1, triggered_at: null, trigger_price: null } });
  });
  await setup(page);
  await expect(legend(page)).toContainText("AAPL");
  const b = await canvas(page);
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.4, { button: "right" });
  const item = page.getByRole("menuitem", { name: /Add alert on AAPL at/ });
  const shown = Number((await item.textContent())!.replace(/.* at /, "").replace(/,/g, ""));
  await item.click();
  await expect.poll(() => created.length).toBe(1);
  expect(created[0]).toMatchObject({ symbol: "AAPL", value: shown }); // exactly the price the menu named
  await page.keyboard.press("Shift+F10"); // the same menu from the keyboard
  await page.getByRole("menuitem", { name: "Remove 1 indicator" }).click();
  await expect(legend(page).locator("[data-study]")).toHaveCount(0);
});

test("right-click on the price scale switches the log scale", async ({ page }) => {
  await setup(page);
  await expect(legend(page)).toContainText("AAPL");
  const area = (await main(page).locator(".chart").boundingBox())!;
  await page.mouse.click(area.x + area.width - 12, area.y + area.height * 0.4, { button: "right" });
  await page.getByRole("menuitem", { name: "Logarithmic" }).click();
  await expect.poll(() => chartArgs(page)).toContain("LOG");
});

test("chart settings: a change shows at once, Cancel takes it back, Ok keeps it over a reload", async ({ page }) => {
  const { errors } = await setup(page);
  await expect(legend(page)).toContainText("Vol");
  const open = () => page.getByRole("button", { name: "Chart settings" }).click();
  const dlg = page.getByTestId("chart-settings");
  await open();
  await dlg.getByRole("tab", { name: "Status line" }).click();
  await dlg.getByRole("checkbox", { name: "Volume" }).uncheck();
  await expect(legend(page)).not.toContainText("Vol");
  await dlg.getByRole("tab", { name: "Scales and lines" }).click();
  await dlg.getByRole("checkbox", { name: "Logarithmic" }).check();
  await expect.poll(() => chartArgs(page)).toContain("LOG");
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
  await expect(legend(page)).toContainText("Vol");
  expect(await chartArgs(page)).not.toContain("LOG");
  await open();
  await dlg.getByLabel("Rising colour").fill("#123456");
  await dlg.getByRole("tab", { name: "Canvas" }).click();
  await dlg.getByRole("spinbutton", { name: "Top" }).fill("25");
  await dlg.getByRole("button", { name: "Ok" }).click();
  await page.reload();
  await expect(legend(page)).toContainText("AAPL");
  await open();
  await expect(dlg.getByLabel("Rising colour")).toHaveValue("#123456");
  await dlg.getByRole("button", { name: "Theme colour" }).click();
  // Whatever the theme's green is: read it from the page, so a new colour in studio.css does not break this.
  const themeUp = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--chart-up").trim());
  expect(themeUp).toMatch(/^#[0-9a-f]{6}$/);
  await expect(dlg.getByLabel("Rising colour")).toHaveValue(themeUp);
  expect(errors).toEqual([]);
});

test("plain keys typed in the settings window do not reach the chart", async ({ page }) => {
  await setup(page);
  await expect(legend(page)).toContainText("AAPL");
  const before = await chartArgs(page);
  await page.getByRole("button", { name: "Chart settings" }).click();
  await page.keyboard.press("c"); // the chart's "next type" key
  await page.keyboard.press("7"); // its "5 years" key
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("chart-settings")).toHaveCount(0);
  expect(await chartArgs(page)).toBe(before);
});

test("the toolbar of a selected drawing sets colour, width and style, locks it and removes it", async ({ page }) => {
  const { saved } = await setup(page);
  await drawRay(page);
  const bar = page.getByTestId("draw-bar");
  await bar.getByRole("button", { name: "Line colour" }).click();
  await page.getByRole("menuitem", { name: "Orange" }).click();
  await bar.getByRole("button", { name: "Line width" }).click();
  await page.getByRole("menuitem", { name: "4px" }).click();
  await bar.getByRole("button", { name: "Line style" }).click();
  await page.getByRole("menuitem", { name: "Dotted" }).click();
  await bar.getByRole("button", { name: "Lock" }).click();
  await expect(bar.getByRole("button", { name: "Remove" })).toBeDisabled();
  await expect.poll(() => saved.at(-1)?.drawings[0]).toMatchObject({ kind: "RAY", color: "#ff9800", width: 4, dash: "dotted", locked: true });
  await bar.getByRole("button", { name: "Lock" }).click();
  await bar.getByRole("button", { name: "Remove" }).click();
  await expect(bar).toHaveCount(0);
  await expect.poll(() => saved.at(-1)?.drawings.length).toBe(0);
});

test("right-click on a drawing opens its own menu; a copy gets a new id", async ({ page }) => {
  const { saved } = await setup(page);
  const b = await drawRay(page);
  await page.keyboard.press("Escape"); // let go of it
  await expect(page.getByTestId("draw-bar")).toHaveCount(0);
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.5, { button: "right" });
  await page.getByRole("menuitem", { name: "Make a copy" }).click();
  await expect.poll(() => (saved.at(-1)?.drawings as unknown as { id: string }[] | undefined)?.map((d) => d.id)).toEqual(["d1", "d2"]);
});

// --- step 4: side panels and drawer tabs ---

test("alerts panel: make one, see it, delete it, and read the log", async ({ page }) => {
  type A = { id: number; symbol: string; op: string; unit: string; value: number; status: string; created_at: number; triggered_at: number | null; trigger_price: number | null; channels: null };
  const base = { unit: "price", created_at: 1, channels: null };
  let list: A[] = [{ id: 1, symbol: "MSFT", op: "<", value: 90, status: "triggered", triggered_at: 2, trigger_price: 89.5, ...base }];
  await page.route("**/api/alerts**", (r) => {
    const id = Number(new URL(r.request().url()).pathname.split("/api/alerts/")[1]);
    if (r.request().method() === "POST") {
      const a = { ...base, ...r.request().postDataJSON(), id: 2, status: "active", triggered_at: null, trigger_price: null } as A;
      list = [...list, a];
      return r.fulfill({ json: a });
    }
    if (r.request().method() === "DELETE") list = list.filter((a) => a.id !== id);
    return r.fulfill({ json: r.request().method() === "DELETE" ? { deleted: id } : { alerts: list } });
  });
  await page.route("**/api/newsalerts**", (r) => r.fulfill({ json: { alerts: [] } }));
  const { errors } = await setup(page);
  await expect(legend(page)).toContainText("AAPL");
  await page.getByTestId("rail-alerts").click();
  const box = page.getByTestId("studio-alerts");
  await expect(page.getByTestId("studio-watch")).toHaveCount(0); // one panel at a time
  await box.getByRole("button", { name: "New alert" }).click();
  const dlg = page.getByTestId("alert-dialog");
  await expect(dlg.getByRole("textbox", { name: "Symbol" })).toHaveValue("AAPL");
  await dlg.getByRole("textbox", { name: "Price" }).fill("250");
  await page.keyboard.press("Enter");
  await expect(box.locator("[data-alert]")).toHaveText(/AAPL goes above 250/);
  await expect(dlg).toHaveCount(0);
  await box.getByRole("button", { name: "Delete: AAPL goes above 250" }).click();
  await expect(box.locator("[data-alert]")).toHaveCount(0);
  await box.getByRole("tab", { name: "Log" }).click();
  await expect(box.locator("[data-alert]")).toContainText(/MSFT goes below 90.*at 89\.50/);
  expect(errors).toEqual([]);
});

test("object tree: hide, lock and remove what is on the chart; the data window shows the bar's numbers", async ({ page }) => {
  const { errors, saved } = await setup(page);
  await drawRay(page);
  await page.getByTestId("rail-objects").click();
  const box = page.getByTestId("studio-objects");
  await box.getByRole("button", { name: "Lock Ray" }).click();
  await expect(box.getByRole("button", { name: "Remove Ray" })).toBeDisabled();
  await box.getByRole("button", { name: "Hide Ray" }).click();
  await expect.poll(() => saved.at(-1)?.drawings[0]).toMatchObject({ locked: true, hidden: true });
  await box.getByRole("button", { name: "Unlock Ray" }).click();
  await box.getByRole("button", { name: "Remove Ray" }).click();
  await expect(box.locator('[data-object="d1"]')).toHaveCount(0);
  await box.getByRole("button", { name: "Hide SMA20" }).click();
  await expect(legend(page).locator('[data-study="SMA20"]')).toHaveClass(/off/);
  await box.getByRole("button", { name: "Show SMA20" }).click();
  await box.getByRole("tab", { name: "Data window" }).click();
  await expect(box.locator(".st-data")).toContainText(/Close\d/); // the newest bar, before the pointer moves
  await expect(box.locator(".st-data")).toContainText(/SMA20\d/);
  const first = await box.locator(".st-data").textContent();
  const b = await canvas(page);
  await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.5);
  await expect(box.locator(".st-data")).not.toHaveText(first!);
  await page.getByTestId("rail-objects").click(); // the lit button closes the panel
  await expect(page.getByTestId("studio-side")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("watchlist: sort by a column, fold a section, flag and remove from the row menu", async ({ page }) => {
  await setup(page);
  const puts: { url: string; body: unknown }[] = [];
  const list = { name: "MAIN", symbols: ["AAPL", "MSFT"], updated_at: 1, meta: { flags: { MSFT: "RED" }, sections: [{ before: "MSFT", title: "Software" }] } };
  await page.route("**/api/watchlists/MAIN**", (r) => {
    if (r.request().method() !== "GET") puts.push({ url: r.request().url(), body: r.request().postDataJSON() });
    return r.fulfill({ json: list });
  });
  await page.reload();
  const box = page.getByTestId("studio-watch");
  const names = () => box.locator(".st-wl-n").allTextContents();
  await expect(box.locator(".st-flag")).toHaveCount(1);
  expect(await names()).toEqual(["AAPL", "MSFT"]);
  await box.getByRole("button", { name: "Software" }).click();
  await expect.poll(names).toEqual(["AAPL"]);
  await box.getByRole("button", { name: "Software" }).click();
  await box.getByRole("button", { name: "Sort by Last" }).click(); // MSFT 200, AAPL 100
  await expect.poll(names).toEqual(["MSFT", "AAPL"]);
  await expect(box.locator(".st-wl-s")).toHaveCount(0); // a sorted list has no sections
  await box.locator(".st-wl-r", { hasText: "AAPL" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove AAPL from MAIN" }).click();
  await expect.poll(() => puts.length).toBeGreaterThan(0);
  expect(JSON.stringify(puts[0].body)).toContain('"remove":["AAPL"]');
});

test("details show the newest headlines, and only web links are clickable", async ({ page }) => {
  const item = { published: Math.floor(Date.now() / 1000) - 3600, summary: null, source: "test", publisher: "Paper" };
  await page.route("**/api/news?**", (r) => r.fulfill({ json: env({ kind: "symbol", query: "AAPL", failed: [], items: [{ id: "1", title: "Good link", url: "https://example.com/a", ...item }, { id: "2", title: "Bad link", url: "javascript:alert(1)", ...item }] }) }));
  await setup(page);
  const box = page.getByTestId("studio-headlines");
  await expect(box.getByRole("link", { name: /Good link/ })).toHaveAttribute("href", "https://example.com/a");
  await expect(box).toContainText("Bad link");
  await expect(box.getByRole("link")).toHaveCount(1);
});

test("the drawer's tabs switch between related screens, and the rail button stays lit", async ({ page }) => {
  await setup(page);
  await expect(legend(page)).toContainText("AAPL");
  const shows = (fn: string) => expect(drawer(page).locator(".panel")).toHaveAttribute("data-fn", fn);
  await page.getByTestId("rail-CAL").click();
  await shows("CAL");
  await drawer(page).getByRole("tab", { name: "Earnings" }).click();
  await shows("ERN");
  await expect(drawer(page).getByRole("tab", { name: "Earnings" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("rail-CAL")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("drawer-close").click();
  await page.getByTestId("rail-N").click();
  await expect(drawer(page).getByRole("tab", { name: "Top stories" })).toHaveAttribute("aria-selected", "true");
  await drawer(page).getByRole("tab", { name: "This company" }).click();
  await shows("CN");
  await page.getByTestId("drawer-close").click();
  await page.getByTestId("rail-AI").click();
  await drawer(page).getByRole("tab", { name: "My files" }).click();
  await shows("LIB");
});

test("the side panel's width changes with the keyboard and survives a reload; an old saved state still opens", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("openterm.studio")) localStorage.setItem("openterm.studio", JSON.stringify({ drawer: null, main: 1, side: true })); // as saved before step 4
  });
  await setup(page);
  const side = page.getByTestId("studio-side");
  await expect(page.getByTestId("studio-watch")).toBeVisible();
  await page.getByRole("separator", { name: "Panel width" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(side).toHaveCSS("width", "320px");
  await page.reload();
  await expect(side).toHaveCSS("width", "320px");
});

// --- step 5: symbol search, indicators, alert ---

const hits = [
  { symbol: "TCS.NS", name: "Tata Consultancy", exchange: "NSE", type: "Equity", source: "t" },
  { symbol: "TCSX", name: "Tata Fund", exchange: "NYSE", type: "ETF", source: "t" },
];

test("symbol search: kinds filter the list, a highlighted row opens with Enter, and recent symbols come first", async ({ page }) => {
  await page.route("**/api/search?**", (r) => r.fulfill({ json: env(hits) }));
  await setup(page);
  const rows = page.locator(".ac [role=option]");
  await page.getByTestId("studio-symbol").click();
  await page.keyboard.type("tcs");
  await expect(page.locator(".ac")).toContainText("Tata Consultancy");
  await expect(page.locator(".ac")).toContainText("Stock · NSE");
  await page.getByRole("button", { name: "Funds", exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("TCSX");
  await expect(page.locator("#cmdline")).toBeFocused();
  await page.keyboard.press("Alt+ArrowLeft"); // Stocks
  await expect(rows).toContainText("TCS.NS");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(legend(page)).toContainText("TCS.NS");
  await expect(page.locator("#cmdline")).not.toBeFocused();
  expect(await chartArgs(page)).toContain("SMA20");
  await page.keyboard.press("Control+k");
  await expect(rows.first()).toContainText("TCS.NS"); // the empty box starts with the last used, under All again
  await expect(rows.first()).toContainText("Recent");
});

test("indicators: search with numbers, switch several on, set numbers, and take one off", async ({ page }) => {
  const { errors } = await setup(page);
  await expect(legend(page)).toContainText("AAPL");
  await page.getByTestId("studio-top").getByRole("button", { name: "Indicators" }).click();
  const dlg = page.getByTestId("indicators-dialog");
  await expect(dlg.getByRole("textbox", { name: "Search indicators" })).toBeFocused();
  await page.keyboard.type("rsi 21");
  await dlg.locator('[data-ind="RSI"]').first().click();
  await expect(legend(page)).toContainText(/RSI.*21/);
  await expect(dlg.locator('[data-ind="RSI"]').first()).toHaveAttribute("aria-pressed", "true");
  await dlg.getByRole("textbox", { name: "Search indicators" }).fill("");
  await dlg.getByRole("button", { name: "Quick picks" }).click();
  await expect(dlg.locator('[data-ind="SMA20"]')).toHaveAttribute("aria-pressed", "true"); // it was on the chart already
  await dlg.locator('[data-ind="SMA20"]').click();
  await expect(legend(page).locator('[data-study="SMA20"]')).toHaveCount(0);
  await dlg.locator('[data-ind="BB"]').click();
  await expect(legend(page).locator('[data-study="BB"]')).toHaveCount(1);
  await dlg.getByRole("button", { name: "Volatility" }).click();
  await dlg.getByRole("button", { name: /^Settings of / }).first().click();
  await dlg.locator(".st-ind-p input").first().fill("33");
  await dlg.locator(".st-ind-p").getByRole("button", { name: "Add" }).click();
  await expect.poll(() => chartArgs(page)).toContain("33");
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("indicators: a formula with a mistake says why and cannot be added; a good one goes on the chart", async ({ page }) => {
  await setup(page);
  await expect(legend(page)).toContainText("AAPL");
  await page.getByTestId("studio-top").getByRole("button", { name: "Indicators" }).click();
  const dlg = page.getByTestId("indicators-dialog");
  await dlg.getByRole("button", { name: "Formula", exact: true }).click();
  await dlg.getByRole("textbox", { name: "Formula" }).fill("close / nope(");
  await expect(dlg.locator("p.err")).not.toBeEmpty();
  await expect(dlg.getByRole("button", { name: "Add to chart" })).toBeDisabled();
  await dlg.getByRole("textbox", { name: "Formula" }).fill("close / sma(close, 50)");
  await dlg.getByRole("button", { name: "Add to chart" }).click();
  await expect.poll(() => chartArgs(page)).toContain("F:");
});

test("alert dialog: says what it will do, warns when it is true already, and sends a falling and a news alert", async ({ page }) => {
  const sent: unknown[] = [];
  const answer = (r: import("@playwright/test").Route) => {
    if (r.request().method() !== "POST") return r.fulfill({ json: { alerts: [] } });
    sent.push(r.request().postDataJSON());
    return r.fulfill({ json: { id: 1, status: "active", created_at: 1 } });
  };
  await page.route("**/api/alerts**", answer);
  await page.route("**/api/newsalerts**", answer);
  await setup(page);
  await expect(legend(page)).toContainText("AAPL");
  const open = () => page.getByTestId("studio-top").getByRole("button", { name: "Alert" }).click();
  const dlg = page.getByTestId("alert-dialog");
  const says = page.getByTestId("alert-says");
  await open();
  await dlg.getByRole("textbox", { name: "Price" }).fill("50"); // the price is 100
  await expect(says).toHaveText("Alert when AAPL goes above 50. This is true already, so it can fire at once.");
  await dlg.getByRole("combobox").selectOption("down");
  await dlg.getByRole("textbox", { name: "Percent" }).fill("7");
  await expect(says).toHaveText("Alert when AAPL moves down more than 7% in a day.");
  await dlg.getByRole("button", { name: "Create" }).click();
  await expect(dlg).toHaveCount(0);
  await open();
  await dlg.getByRole("combobox").selectOption("news");
  await dlg.getByRole("textbox", { name: "Word" }).fill("recall");
  await page.keyboard.press("Enter");
  await expect.poll(() => sent).toEqual([{ symbol: "AAPL", op: "<", unit: "pct", value: -7 }, { word: "recall", symbol: "AAPL" }]);
});

test("a screen opens beside the chart, not over it, and shares its place with the side panel", async ({ page }) => {
  await setup(page);
  await page.getByTestId("rail-CAL").click();
  const [chart, side, rail] = await Promise.all([main(page), drawer(page), page.getByTestId("studio-rail")].map(async (l) => (await l.boundingBox())!));
  expect(chart.x + chart.width).toBeLessThanOrEqual(side.x + 1);
  expect(side.x + side.width).toBeLessThanOrEqual(rail.x + 1);
  expect(chart.width).toBeGreaterThan(400);
  await expect(page.getByTestId("studio-side")).toBeHidden();
  await page.getByTestId("rail-watch").click(); // the side panel takes the place back
  await expect(drawer(page)).toHaveCount(0);
  await expect(page.getByTestId("studio-side")).toBeVisible();
});

test("the legend goes back to the newest candle when the pointer leaves the chart", async ({ page }) => {
  await setup(page);
  const values = page.locator(".st-lg-v").first();
  await expect(values).toContainText("C");
  const newest = await values.innerText();
  const c = await canvas(page);
  await page.mouse.move(c.x + 80, c.y + 200);
  await expect(values).not.toHaveText(newest);
  await page.getByTestId("rail-HELP").hover();
  await expect(values).toHaveText(newest);
});

test("a button's tooltip shows its name and key, and the button keeps its title afterwards", async ({ page }) => {
  await setup(page);
  const button = page.getByTestId("rail-CAL");
  const title = (await button.getAttribute("title"))!;
  await button.hover();
  await expect(page.getByTestId("studio-tip")).toHaveText(title);
  await expect(button).toHaveAttribute("title", ""); // else the browser would show a second one
  await page.mouse.move(300, 300);
  await expect(page.getByTestId("studio-tip")).toHaveCount(0);
  await expect(button).toHaveAttribute("title", title);
});

test("the empty search box offers examples, and one click opens one", async ({ page }) => {
  await setup(page);
  await page.getByTestId("studio-symbol").click();
  await page.locator(".st-try").getByRole("button", { name: /Biggest movers/ }).click();
  await expect(drawer(page).locator(".panel")).toHaveAttribute("data-fn", "MOV");
  await expect(page.locator("#cmdline")).not.toBeFocused();
});

test("a word that is a section of the company page finds its screens, below the plain-English reading", async ({ page }) => {
  await setup(page);
  await page.getByTestId("studio-symbol").click();
  await page.keyboard.type("financials");
  await expect(page.locator(".ac")).toContainText("Statements");
  await page.waitForTimeout(600); // the reading arrives later and must not take the rows away
  await expect(page.locator(".ac")).toContainText("Statements");
});

test("Settings are plain controls that apply at once, and the shortcut editor is one click away", async ({ page }) => {
  await setup(page);
  await page.getByTestId("studio-main-menu").click();
  await page.getByRole("menuitem", { name: "App settings" }).click();
  const settings = page.getByTestId("studio-settings");
  await settings.getByRole("button", { name: "Look", exact: true }).click();
  await settings.getByRole("radio", { name: "Light" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await settings.getByLabel("Number style").selectOption("1.234.567,89");
  await expect(settings.getByLabel("Number style")).toHaveValue("1.234.567,89");
  // A search finds a setting of any part, by a word that is not on it.
  await settings.getByLabel("Search the settings").fill("candle up");
  await expect(settings.getByText("Colour when the price rises")).toBeVisible();
  await expect(settings.getByText("Number style")).toBeHidden();
  await settings.getByRole("button", { name: "Keyboard", exact: true }).click();
  await settings.getByRole("button", { name: "Change shortcuts" }).click();
  await expect(drawer(page).locator("tr[data-row='maximize']")).toBeVisible();
  await expect(drawer(page).getByRole("button", { name: "Back to Settings" })).toBeInViewport();
  await drawer(page).getByRole("button", { name: "Back to Settings" }).click();
  await expect(settings).toBeVisible();
});

test("Help: every function can be found, and one opens from its line", async ({ page }) => {
  await setup(page);
  await page.getByTestId("rail-HELP").click();
  const help = page.getByTestId("studio-help");
  await help.getByLabel("Search the help").fill("dividend");
  await expect(help.locator("[data-help]").first()).toBeVisible();
  await help.getByRole("button", { name: "All functions" }).click();
  await help.locator("[data-help=EQS]").getByRole("button", { name: /^Open/ }).click();
  await expect(drawer(page).locator("[data-fn=EQS]")).toBeVisible();
  // HELP GP is about that function alone.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("HELP GP");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-help]")).toHaveCount(1);
});

test("the tour is offered once, and every step of every lesson points at something on the screen", async ({ page }) => {
  test.setTimeout(120_000);
  await setup(page);
  await page.setViewportSize({ width: 1440, height: 860 });
  const card = page.getByTestId("tour-card");
  const steps = async (lesson: string) => {
    for (let last = false; !last; ) {
      const title = await card.locator("b").textContent();
      await expect(page.getByTestId("tour-ring"), `${lesson}: ${title}`).toBeVisible();
      await expect(card, `${lesson}: ${title}`).toBeInViewport({ ratio: 1 });
      const next = card.getByRole("button", { name: /^(Next|Done)$/ });
      last = (await next.textContent()) === "Done";
      await next.click();
    }
    await expect(card).toBeHidden();
  };
  await page.getByRole("button", { name: "New here? Take the tour" }).click();
  await steps("tour");
  await expect(page.getByRole("button", { name: "New here? Take the tour" })).toBeHidden();
  const open = async () => {
    await page.getByTestId("rail-HELP").click();
    await page.getByTestId("studio-help").getByRole("button", { name: "Lessons", exact: true }).click();
  };
  await open();
  const ids = await page.locator("[data-lesson]").evaluateAll((l) => l.map((x) => (x as HTMLElement).dataset.lesson!));
  expect(ids.length).toBeGreaterThan(10);
  for (const id of ids.slice(1)) {
    if (!(await page.locator(`[data-lesson=${id}]`).isVisible())) await open();
    await page.locator(`[data-lesson=${id}]`).getByRole("button", { name: "Show me" }).click();
    await steps(id);
  }
  // Esc stops a lesson.
  await open();
  await page.locator("[data-lesson=draw]").getByRole("button", { name: "Show me" }).click();
  await expect(card).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
});
