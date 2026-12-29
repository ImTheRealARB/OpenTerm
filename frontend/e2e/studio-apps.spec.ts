/** GUI shell, spec step 7: the apps window, and the form above a screen that must be told what to show. */
import { expect, test } from "@playwright/test";
import { drawer, main, setup } from "./studioUtil";

test("the apps window opens an app, finds a screen by a word, and lists them all", async ({ page }) => {
  await setup(page);
  const all = page.getByTestId("studio-all");
  await page.getByTestId("rail-all").click();
  await expect(page.getByLabel("Find a screen")).toBeFocused();
  await all.locator('[data-app="Commodities"]').click();
  await expect(all).toHaveCount(0);
  await expect(drawer(page).getByRole("tab", { selected: true })).toHaveText("Prices");
  await expect(page.getByTestId("rail-all")).toHaveClass(/\bon\b/); // no button of the rail's own stands for this app

  await page.getByTestId("drawer-close").click(); // it lies over the rail
  await page.getByTestId("rail-all").click();
  await page.keyboard.type("commitments"); // in the function's long title only
  await expect(all.locator("[data-code]")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(drawer(page).locator(".panel")).toHaveAttribute("data-fn", "COT");

  await page.getByTestId("drawer-close").click();
  await page.getByTestId("rail-all").click();
  await all.getByRole("button", { name: "All screens" }).click();
  expect(await all.locator("[data-code]").count()).toBeGreaterThan(170);
  await all.locator('[data-code="PORT"]').click();
  await expect(drawer(page).locator(".panel")).toHaveAttribute("data-fn", "PORT");
});

test("arrow keys walk the tiles, and the window fits the screen in each view", async ({ page }) => {
  await setup(page);
  await page.getByTestId("rail-all").click();
  const at = () => page.evaluate(() => document.activeElement?.getAttribute("data-app") ?? document.activeElement?.tagName);
  await page.keyboard.press("ArrowDown");
  expect(await at()).toBe("Chart");
  await page.keyboard.press("ArrowRight");
  expect(await at()).toBe("Company");
  await page.keyboard.press("ArrowDown");
  expect(await at()).toBe("India"); // the tile below, not the next one
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  expect(await at()).toBe("INPUT");
  const fits = async () => {
    const b = (await page.getByTestId("studio-all").boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  };
  await fits();
  await page.getByRole("button", { name: "All screens" }).click();
  await fits();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("studio-all")).toHaveCount(0);
});

test("a screen with a question shows its form: an answer by button, by field and by list, and Back", async ({ page }) => {
  await setup(page);
  const form = drawer(page).getByTestId("studio-ask");
  const asked: string[] = []; // what the screen asks the server for
  page.on("request", (r) => { if (/\/api\/.*cot/i.test(r.url())) asked.push(r.url()); });
  await page.getByTestId("rail-all").click();
  await page.keyboard.type("who holds futures");
  await page.keyboard.press("Enter");
  await expect(form.getByLabel("Futures")).toHaveValue("CL"); // it opens with a common choice, not with a USAGE line
  await expect.poll(() => asked.at(-1)).toMatch(/\bCL\b/);
  await form.getByRole("button", { name: "Gold" }).click();
  await expect(form.getByLabel("Futures")).toHaveValue("GC");
  await expect.poll(() => asked.at(-1)).toMatch(/\bGC\b/);
  await expect(drawer(page).locator(".st-fam").getByRole("tab", { selected: true })).toHaveText("Who holds futures");
  await drawer(page).getByRole("button", { name: "Back" }).click();
  await expect(form.getByLabel("Futures")).toHaveValue("CL");
  // The letters typed in a field are text, not shortcuts of the panel or the chart.
  await form.getByLabel("Futures").fill("");
  await form.getByLabel("Futures").pressSequentially("es");
  await page.keyboard.press("Enter");
  await expect(form.getByLabel("Futures")).toHaveValue("es");
  await expect.poll(() => asked.at(-1)).toMatch(/\bes\b/i);
  await expect(main(page)).toHaveAttribute("data-fn", "GP");

  // One figure, one country: choosing from the list is enough.
  await page.getByTestId("drawer-close").click();
  await page.getByTestId("rail-all").click();
  await page.keyboard.type("one figure, one country");
  await page.keyboard.press("Enter");
  await form.getByLabel("Figure").selectOption("Inflation");
  await expect(form.getByLabel("Figure")).toHaveValue("CPI");
  await expect(form.getByLabel("Country")).toHaveValue("USA");
});

test("a screen without an answer yet shows the form alone and names the empty field", async ({ page }) => {
  await setup(page);
  await page.getByTestId("rail-all").click();
  await page.keyboard.type("strategy builder");
  await page.keyboard.press("Enter");
  const form = drawer(page).getByTestId("studio-ask");
  await expect(drawer(page).locator(".panel")).toBeHidden(); // its USAGE line would only say how to type the command
  await form.getByLabel("Strategy").selectOption("Bull call spread");
  await form.getByRole("button", { name: "Show" }).click();
  await expect(form.getByRole("alert")).toHaveText("Strikes, lowest first is missing.");
  await form.getByLabel("Strikes, lowest first").fill("270 290");
  await page.keyboard.press("Enter");
  await expect(drawer(page).locator(".panel")).toBeVisible();
  await expect(drawer(page).locator(".panel")).toContainText("OSA");
  await expect(form.getByLabel("Strikes, lowest first")).toHaveValue("270, 290");
});
