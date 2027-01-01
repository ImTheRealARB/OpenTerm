import { expect, test, type Page } from "@playwright/test";
import { main, setup } from "./studioUtil";

/** GUI mode: measuring a price change, the second key for the mode, the AI model picker and the page of the keys. */

const chart = async (page: Page) => (await main(page).first().locator(".chart").boundingBox())!;
const pull = async (page: Page, from: number, to: number) => {
  const b = await chart(page);
  await page.mouse.move(b.x + b.width * from, b.y + 250);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * to, b.y + 220, { steps: 5 });
  await page.mouse.up();
};

test("Shift and a pull, or the ruler, measure the change between two dates", async ({ page }) => {
  const { errors, saved } = await setup(page);
  const out = page.getByTestId("measure");
  await expect(main(page).getByTestId("chart-legend")).toContainText("SMA20");
  await page.keyboard.down("Shift");
  await pull(page, 0.3, 0.6);
  await page.keyboard.up("Shift");
  await expect(out).toBeVisible();
  await expect(out).toContainText(/[+-]?[\d.,]+ \([+-]?[\d.]+%\)/);
  await expect(out).toContainText(/\d+ bars, \d+ days/);
  const there = await out.innerText();
  await page.keyboard.press("Escape");
  await expect(out).toBeHidden();
  // The ruler does the same, and backwards gives the same answer: it reads from the earlier date to the later one.
  const ruler = page.getByTestId("studio-left").getByRole("button", { name: "Measure", exact: true });
  await ruler.click();
  await expect(page.getByTestId("measure-tip")).toBeVisible();
  await pull(page, 0.6, 0.3);
  await expect(page.getByTestId("measure-tip")).toHaveCount(0);
  expect(await out.innerText()).toBe(there);
  // A plain click takes it away, and nothing of it was saved.
  const b = await chart(page);
  await page.mouse.click(b.x + 200, b.y + 300);
  await expect(out).toBeHidden();
  expect(saved).toEqual([]);
  expect(errors).toEqual([]);
});

test("Alt+T switches the mode too, for a computer where another program holds Alt+G", async ({ page }) => {
  await setup(page);
  await page.keyboard.press("Alt+t");
  await expect(page.getByTestId("studio")).toHaveCount(0);
});

const row = (name: string, field: string, state: string, source: string | null) =>
  ({ name, present: source !== null, source, state, checked_at: source && state !== "UNTESTED" ? 1_790_000_000 : null, detail: null, fields: [field], purpose: "", phase: 16, signup: "https://example.com/keys" });
async function keys(page: Page) {
  const tested: string[] = [];
  const list = [row("openrouter", "OPENROUTER_API_KEY", "INVALID", "env"), row("opencodego", "OPENCODE_API_KEY", "UNTESTED", "keyring"), row("openai", "OPENAI_API_KEY", "MISSING", null), row("fred", "FRED_API_KEY", "MISSING", null)];
  await page.route("**/api/keys**", (r) => r.fulfill({ json: { keys: list, spend: { today: 0, cap: 1 } } }));
  await page.route("**/api/keys/*/test", (r) => {
    const name = r.request().url().split("/").at(-2)!;
    tested.push(name);
    return r.fulfill({ json: { ...list.find((k) => k.name === name)!, state: "OK", checked_at: 1_790_000_000 } });
  });
  const m = (id: string, name: string, more = {}) => ({ id, name, free: false, input: null, output: null, sees: null, ...more });
  await page.route("**/api/llm/models?**", (r) => {
    const p = new URL(r.request().url()).searchParams.get("provider");
    if (p === "openrouter") return r.fulfill({ json: { plan: "key", models: [m("deepseek/deepseek-v4-pro", "DeepSeek V4 Pro", { input: 1.3, output: 2.6 }), m("x/free:free", "Tiny", { free: true })] } });
    if (p === "opencodego") return r.fulfill({ json: { plan: "subscription", models: [m("kimi-k3", "Kimi K3")] } });
    return r.fulfill({ status: 503, json: { error: { kind: "unavailable", message: "NO" } } });
  });
  return tested;
}
const open = async (page: Page, part: string) => {
  await page.keyboard.press("Control+k");
  await page.keyboard.type("SETTINGS");
  await page.keyboard.press("Enter");
  await page.getByTestId("studio-settings").getByRole("button", { name: part, exact: true }).click();
};

test("the model picker shows the service, the plan and the key each model comes from", async ({ page }) => {
  const { errors } = await setup(page);
  await keys(page);
  await open(page, "AI");
  await page.getByRole("button", { name: "Choose the model", exact: true }).click();
  const box = page.getByTestId("model-picker");
  await expect(box.locator("[data-service=openrouter] h3")).toContainText(/OpenRouter.*Pay per use.*OPENROUTER_API_KEY, set on this computer.*Refused/);
  await expect(box.locator("[data-service=opencodego] h3")).toContainText(/Subscription.*OPENCODE_API_KEY, saved in OpenTerm.*Works/);
  await expect(box.locator("[data-service=opencodego] .st-mo")).toContainText("Included");
  await expect(box.locator(".st-mo.on")).toContainText("DeepSeek V4 Pro");
  // By the keyboard: type, arrow, Enter. It sets the service and the model together.
  await box.getByLabel("Search models").fill("kimi");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(box).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Choose the model", exact: true })).toContainText(/Kimi K3.*OpenCode Go · Included/);
  expect(errors).toEqual([]);
});

test("the page of the keys says which are there, where they are kept and whether they work", async ({ page }) => {
  const { errors } = await setup(page);
  const tested = await keys(page);
  await open(page, "Keys");
  await expect(page.getByTestId("key-summary")).toContainText("2 of 4 services have a key");
  await expect(page.getByTestId("key-summary")).toContainText("1 works, 1 refused");
  expect(tested).toEqual(["opencodego"]); // only the one nobody had tested, once
  const mine = page.getByTestId("keys-mine");
  await expect(mine.locator("[data-key=openrouter]")).toContainText(/OPENROUTER_API_KEY · set on this computer · checked .*Refused.*outside OpenTerm/);
  await expect(mine.locator("[data-key=opencodego]")).toContainText("Works");
  await expect(mine.locator("[data-key=fred]")).toHaveCount(0);
  await expect(page.locator("[data-key=fred]")).toContainText("No key");
  await page.getByRole("button", { name: "Check all now" }).click();
  await expect.poll(() => tested.length).toBe(3);
  expect(errors).toEqual([]);
});
