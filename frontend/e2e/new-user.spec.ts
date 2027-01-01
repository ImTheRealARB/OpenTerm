import { expect, test, type Page } from "@playwright/test";

/** Which mode opens when nothing was ever saved. These tests seed no settings, so they do not use `openApp`. */

/** A server that holds nothing yet: no settings, and no answer for data (the pages then say so; that is not what is tested here). */
async function api(page: Page) {
  await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: { error: { type: "not_found", detail: "nothing here" } } }));
  await page.route("**/api/settings", (r) => r.fulfill({ json: { settings: null, updated_at: null, field_times: {} } }));
}

test("a brand-new user starts in GUI mode, and it stays after a reload", async ({ page }) => {
  await api(page);
  await page.goto("/");
  await expect(page.getByTestId("studio-main-menu")).toBeVisible();
  await expect(page.getByTestId("studio-tabs")).toContainText("Home page");
  await page.reload();
  await expect(page.getByTestId("studio-main-menu")).toBeVisible();
});

test("a typed word or the button switches the mode", async ({ page }) => {
  await api(page);
  await page.addInitScript(() => localStorage.setItem("openterm.welcomed", "1")); // starts in Terminal mode, see below
  await page.goto("/");
  const type = async (text: string) => {
    await page.keyboard.press("Control+k");
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  };
  await page.getByTestId("to-gui-mode").click();
  await expect(page.getByTestId("studio-main-menu")).toBeVisible();
  await type("switch to terminal mode");
  await expect(page.getByTestId("gui-sidebar")).toBeVisible();
  await type("GUI");
  await expect(page.getByTestId("studio-main-menu")).toBeVisible();
  await type("keyboard");
  await expect(page.locator("html")).toHaveAttribute("data-shell", "keyboard");
  await type("mode gui");
  await expect(page.getByTestId("studio-main-menu")).toBeVisible();
});

test("someone who used OpenTerm while Terminal mode was the default keeps Terminal mode", async ({ page }) => {
  await api(page);
  // All that Terminal mode's first start leaves behind when no setting was ever changed.
  await page.addInitScript(() => localStorage.setItem("openterm.welcomed", "1"));
  await page.goto("/");
  await expect(page.getByTestId("gui-sidebar")).toBeVisible();
  await expect(page.getByTestId("studio-main-menu")).toHaveCount(0);
});
