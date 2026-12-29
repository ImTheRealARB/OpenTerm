import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./app";
import { env, quote } from "./p19util";

/**
 * The 2026-12-22 polish pass: tabs a mouse can click, notes that fold, a stale answer that is asked again, tables that scroll
 * sideways, one help button per panel. Mocked routes only (no network).
 */
const col = (key: string, title: string, kind = "text") => ({ key, title, kind, align: kind === "text" ? "left" : "right" });
const ee = (extra = {}) => ({
  ...env({
    symbol: "AAPL", title: "EE AAPL", headline: [], key_required: [{ key: "SOME_KEY", what: "MORE PEERS" }], source: "test",
    notes: ["NOTE ONE", "NOTE TWO", "NOTE TWO", "NOTE THREE", "NOTE FOUR", "NOTE FIVE"],
    sections: [
      { id: "a", title: "IMPLIED", note: null, columns: [col("m", "MULTIPLE"), col("iv", "IV", "pct"), col("growth", "GROWTH", "pct")], rows: [{ m: "P/E", iv: 0.25, growth: 0.1 }] },
      { id: "b", title: "PEERS", note: null, columns: [col("p", "PEER"), ...Array.from({ length: 24 }, (_, i) => col(`c${i}`, `COLUMN ${i}`, "num"))], rows: [{ p: "MSFT" }] },
    ],
  }),
  ...extra,
});

async function setup(page: Page) {
  await page.routeWebSocket(/\/ws$/, () => undefined);
  await page.route("**/api/quote?**", (r) => {
    const syms = new URL(r.request().url()).searchParams.get("symbols")!.split(",");
    return r.fulfill({ json: { results: Object.fromEntries(syms.map((s) => [s, env(quote(s, 100))])) } });
  });
}
async function run(page: Page, text: string) {
  await page.locator("#cmdline").fill(text);
  await page.keyboard.press("Enter");
}
const panel = (page: Page) => page.locator('[data-panel="1"]');

test("a panel's views are tabs the mouse can click, and the number keys still work", async ({ page }) => {
  await setup(page);
  await page.route("**/api/research/**", (r) => r.fulfill({ json: ee() }));
  await openApp(page, { mode: "terminal" });
  await run(page, "AAPL EE");
  const tabs = page.getByTestId("research-tabs");
  await expect(tabs.locator(".on")).toHaveText("1 IMPLIED");
  await tabs.getByRole("tab", { name: "PEERS" }).click();
  await expect(tabs.locator(".on")).toHaveText("2 PEERS");
  await expect(panel(page).locator(".grid")).toHaveAttribute("data-cols", /PEER,COLUMN 0/);
  await panel(page).locator(".grid canvas").click();
  await page.keyboard.press("1");
  await expect(tabs.locator(".on")).toHaveText("1 IMPLIED");
  // A level has no plus sign, a change has one.
  await expect(panel(page).locator(".sr")).toContainText("IV 25.00% · GROWTH +10.00%");
});

test("notes: repeats print once, the rest fold behind a button; an optional key is one line with a button", async ({ page }) => {
  await setup(page);
  await page.route("**/api/research/**", (r) => r.fulfill({ json: ee() }));
  await openApp(page, { mode: "terminal" });
  await run(page, "AAPL EE");
  const notes = page.getByTestId("notes");
  await expect(notes.locator(".summary")).toHaveText(["NOTE ONE", "NOTE TWO"]);
  await notes.getByRole("button", { name: "3 more notes" }).click();
  await expect(notes.locator(".summary")).toHaveCount(5);
  await notes.getByRole("button", { name: "Show fewer notes" }).click();
  await expect(notes.locator(".summary")).toHaveCount(2);
  await expect(panel(page).locator(".keyline")).toContainText("KEY REQUIRED: set SOME_KEY in APIKEYS");
  await panel(page).getByRole("button", { name: "Open API keys" }).click();
  await expect(panel(page).locator(".ph")).toContainText("APIKEYS");
});

test("a stale answer is asked again on its own, and the label goes away; a source that stays down is asked at most twice more", async ({ page }) => {
  await setup(page);
  let calls = 0;
  let down = false;
  await page.route("**/api/research/**", (r) => {
    calls++;
    return r.fulfill({ json: ee(calls === 1 || down ? { stale: true, age_s: 600 } : {}) });
  });
  await openApp(page, { mode: "terminal" });
  await run(page, "AAPL EE");
  await expect(panel(page)).toContainText("STALE 10M");
  await expect(panel(page)).not.toContainText("STALE", { timeout: 8000 });
  expect(calls).toBe(2);
  down = true;
  calls = 1;
  await run(page, "MSFT EE");
  await expect.poll(() => calls, { timeout: 15_000 }).toBe(4); // the answer, then two more tries
  await page.waitForTimeout(3000);
  expect(calls).toBe(4);
  await expect(panel(page)).toContainText("STALE 10M");
});

test("a table wider than its panel scrolls sideways with Shift + wheel or Shift + arrows; the first column stays", async ({ page }) => {
  await setup(page);
  await page.route("**/api/research/**", (r) => r.fulfill({ json: ee() }));
  await openApp(page, { mode: "terminal" });
  await run(page, "AAPL EE");
  await page.getByRole("tab", { name: "PEERS" }).click();
  const canvas = panel(page).locator(".grid canvas");
  const shot = (x: number, w: number) => canvas.evaluate((c: HTMLCanvasElement, a) => {
    const k = window.devicePixelRatio;
    return Array.from(c.getContext("2d")!.getImageData(a.x * k, 0, a.w * k, 20 * k).data).join();
  }, { x, w });
  await expect(panel(page).locator(".grid")).toHaveAttribute("data-cols", /COLUMN 23/);
  const [name, rest] = [await shot(0, 30), await shot(60, 400)];
  await canvas.hover();
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 130);
  await page.keyboard.up("Shift");
  await expect.poll(() => shot(60, 400)).not.toBe(rest);
  expect(await shot(0, 30)).toBe(name);
  // The keyboard does the same: Shift + Left goes back to the start, Shift + Right moves on.
  await canvas.click();
  const start = await shot(60, 400);
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => shot(60, 400)).not.toBe(start);
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft");
  await expect.poll(() => shot(60, 400)).toBe(rest);
});

test("each panel has one help button, no empty link dot, and no menu row above the workspace", async ({ page }) => {
  await setup(page);
  await openApp(page, { mode: "terminal" });
  await run(page, "HELP");
  await expect(panel(page).getByRole("button", { name: /^Help/ })).toHaveCount(1);
  await expect(panel(page).getByTestId("panel-link")).toBeHidden();
  await expect(page.getByTestId("gui-menubar")).toHaveCount(0);
});

test("WEI: the retry after a stale quote reaches the server instead of the browser's own 2 s cache", async ({ page }) => {
  await setup(page);
  let calls = 0;
  await page.route("**/api/quote?**", (r) => {
    // Only the board's own request (many symbols) counts; the ticker tape asks for quotes too.
    const syms = new URL(r.request().url()).searchParams.get("symbols")!.split(",");
    const board = syms.length > 20;
    if (board) calls++;
    const stale = board && calls === 1 ? { stale: true, age_s: 600 } : {};
    return r.fulfill({ json: { results: Object.fromEntries(syms.map((s) => [s, { ...env(quote(s, 100)), ...stale }])) } });
  });
  await openApp(page, { mode: "terminal" });
  await run(page, "WEI");
  await expect(panel(page).locator(".sr")).toContainText("STALE");
  // The second try is due 1.5 s after the first answer; the third (5 s later) would hide the bug, so 4 s is the limit.
  await expect(panel(page).locator(".sr")).not.toContainText("STALE", { timeout: 4000 });
  expect(calls).toBe(2);
});
