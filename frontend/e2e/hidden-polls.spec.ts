/**
 * A panel that polls must go quiet while its tab is in the background, and catch up when it is looked at again.
 * Every API call is answered here (404), so no backend is needed: only the number of polls is checked.
 */
import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./app";
import { run } from "./p19util";

/** Tell the page it was hidden or shown, the way a tab switch does. */
async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate((value) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test("TAS (polls every 3 s) asks nothing while the page is hidden and refreshes when it is shown", async ({ page }) => {
  let polls = 0;
  await page.routeWebSocket(/\/ws$/, () => {});
  await page.route("**/api/**", async (route) => {
    if (route.request().url().includes("BTCUSDT")) polls++;
    await route.fulfill({ status: 404, json: { detail: "not mocked" } });
  });
  await openApp(page);
  await run(page, "TAS BTCUSDT");
  await expect.poll(() => polls, { timeout: 10_000 }).toBeGreaterThanOrEqual(2); // it does poll while visible

  await setHidden(page, true);
  await page.waitForTimeout(500); // let a request that was already on its way land
  const atHide = polls;
  await page.waitForTimeout(10_000); // three poll periods
  console.log(`polls in 10 s hidden: ${polls - atHide}`);
  expect(polls).toBe(atHide);

  await setHidden(page, false);
  await expect.poll(() => polls, { timeout: 2000 }).toBe(atHide + 1); // overdue, so at once
});
