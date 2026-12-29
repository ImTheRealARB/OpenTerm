import { expect, type Page } from "@playwright/test";
import { openApp } from "./app";
import { bars, env, quote } from "./p19util";

/** Shared by the GUI shell's specs: one AAPL chart with mocked prices (no network). */

export const CHART = { layout: { t: "leaf", id: 1 }, panels: { 1: { id: 1, views: [{ fn: "GP", security: { symbol: "AAPL" }, args: ["SMA20"] }], pos: 0 } }, focus: 1, maximized: null };

export async function setup(page: Page, opts: { workspace?: object; lists?: boolean } = {}) {
  const errors: string[] = [];
  const saved: { drawings: { kind: string; pts: unknown[] }[] }[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.routeWebSocket(/\/ws$/, (route) => {
    route.onMessage((m) => {
      const msg = JSON.parse(String(m));
      if (msg[0] === "ping") route.send(JSON.stringify(["pong", msg[1], Date.now()]));
    });
  });
  await page.route("**/api/quote?**", (r) => {
    const syms = new URL(r.request().url()).searchParams.get("symbols")!.split(",");
    return r.fulfill({ json: { results: Object.fromEntries(syms.map((s) => [s, env(quote(s, s === "MSFT" ? 200 : 100))])) } });
  });
  await page.route("**/api/history?**", (r) => {
    const u = new URL(r.request().url());
    return r.fulfill({ json: env(bars(u.searchParams.get("symbol")!, u.searchParams.get("range") ?? "", u.searchParams.get("interval") ?? "")) });
  });
  await page.route("**/api/drawings/**", (r) => {
    if (r.request().method() === "PUT") saved.push(r.request().postDataJSON());
    return r.fulfill({ json: { symbol: "AAPL", drawings: r.request().method() === "PUT" ? r.request().postDataJSON().drawings : [], updated_at: 1 } });
  });
  await page.route("**/api/watchlists**", (r) => {
    const one = /watchlists\/MAIN/.test(r.request().url());
    if (one) return r.fulfill({ json: { name: "MAIN", symbols: ["AAPL", "MSFT"], updated_at: 1 } });
    return r.fulfill({ json: { watchlists: opts.lists === false ? [] : [{ name: "MAIN", count: 2, updated_at: 1 }] } });
  });
  await page.addInitScript((w) => {
    if (!localStorage.getItem("openterm.workspace")) localStorage.setItem("openterm.workspace", JSON.stringify(w));
  }, opts.workspace ?? CHART);
  await openApp(page, { mode: "gui", tabs: true });
  await expect(page.getByTestId("studio")).toBeVisible();
  return { errors, saved };
}

export const main = (page: Page) => page.locator(".st-main .panel");
export const legend = (page: Page) => main(page).getByTestId("chart-legend");
/** The arguments of the chart in panel 1, as saved: what a command line would show ("5Y HOLLOW SMA20"). */
export const chartArgs = (page: Page) => page.evaluate(() => {
  const p = JSON.parse(localStorage.getItem("openterm.workspace")!).panels[1];
  return p.views[p.pos].args.join(" ") as string;
});
export const drawer = (page: Page) => page.getByTestId("studio-drawer");
