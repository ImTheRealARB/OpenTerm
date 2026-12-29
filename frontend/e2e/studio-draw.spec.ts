import { expect, test, type Page } from "@playwright/test";
import { chartArgs, legend, main, setup } from "./studioUtil";

/** GUI mode: undo and redo, the brush, icons, box zoom, and several charts in one tab. */

const tool = (page: Page, name: string) => page.getByTestId("studio-left").getByRole("button", { name, exact: true });
const top = (page: Page, name: string) => page.getByTestId("studio-top").getByRole("button", { name, exact: true });
const box = async (page: Page, n = 0) => (await main(page).nth(n).locator(".chart").boundingBox())!;
async function stroke(page: Page, pts: [number, number][], n = 0) {
  const b = await box(page, n);
  const at = ([x, y]: [number, number]) => [b.x + b.width * x, b.y + b.height * y] as const;
  await page.mouse.move(...at(pts[0]));
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(...at(p), { steps: 6 });
  await page.mouse.up();
}
const grid = async (page: Page, name: string) => {
  await page.getByTestId("studio-grid").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
};
const kinds = (saved: { drawings: { kind: string }[] }[]) => saved.at(-1)?.drawings.map((d) => d.kind);

test("undo and redo step through drawings, indicators and the range, with the buttons and the keys", async ({ page }) => {
  const { errors, saved } = await setup(page);
  await expect(legend(page)).toContainText("SMA20");
  await expect(top(page, "Undo")).toBeDisabled();
  await tool(page, "Trend line").click();
  const b = await box(page);
  await page.mouse.click(b.x + 200, b.y + 200);
  await page.mouse.click(b.x + 400, b.y + 260);
  await expect.poll(() => kinds(saved)).toEqual(["TREND"]);
  await page.getByTestId("studio-bottom").getByRole("button", { name: "5Y" }).click();
  await expect.poll(() => chartArgs(page)).toBe("5Y SMA20");

  await page.keyboard.press("Control+z");
  await expect.poll(() => chartArgs(page)).toBe("SMA20");
  await page.keyboard.press("Control+z");
  await expect.poll(() => kinds(saved)).toEqual([]);
  await expect(top(page, "Undo")).toBeDisabled();
  await top(page, "Redo").click();
  await expect.poll(() => kinds(saved)).toEqual(["TREND"]);
  await page.keyboard.press("Control+y");
  await expect.poll(() => chartArgs(page)).toBe("5Y SMA20");
  await expect(top(page, "Redo")).toBeDisabled();
  expect(errors).toEqual([]);
});

test("the brush draws while the button is held, stays on for the next line, and Esc ends it", async ({ page }) => {
  const { errors, saved } = await setup(page);
  await expect(legend(page)).toContainText("SMA20");
  await tool(page, "Brush").click();
  await expect(page.getByTestId("gp-draw-mode")).toContainText("hold the mouse button");
  await stroke(page, [[0.2, 0.3], [0.3, 0.5], [0.4, 0.3]]);
  await stroke(page, [[0.5, 0.3], [0.6, 0.5]]);
  await expect.poll(() => kinds(saved)).toEqual(["BRUSH", "BRUSH"]);
  const pts = saved.at(-1)!.drawings[0].pts as { t: number; p: number }[];
  expect(pts.length).toBeGreaterThan(2);
  expect(pts.length).toBeLessThan(20); // two straight runs: thinned out, not one point per mouse move
  expect(pts.every((p, i) => !i || p.t >= pts[i - 1].t)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("grab-brush")).toHaveCount(0);
  // A click on the line selects it.
  const b = await box(page);
  await page.mouse.click(b.x + b.width * 0.55, b.y + b.height * 0.4);
  await expect(page.getByTestId("draw-bar")).toBeVisible();
  expect(errors).toEqual([]);
});

test("an icon is chosen, placed with one click, and changed on its toolbar", async ({ page }) => {
  const { errors, saved } = await setup(page);
  await expect(legend(page)).toContainText("SMA20");
  await page.getByTestId("studio-left").getByRole("button", { name: "Icons" }).click();
  await page.getByRole("menuitem", { name: "Rocket" }).click();
  const b = await box(page);
  await page.mouse.click(b.x + 300, b.y + 200);
  await expect.poll(() => saved.at(-1)?.drawings[0]).toMatchObject({ kind: "ICON", label: "🚀" });
  const bar = page.getByTestId("draw-bar");
  await bar.getByRole("button", { name: "Size" }).click();
  await page.getByRole("menuitem", { name: "60px" }).click();
  await bar.getByRole("button", { name: "Change the icon" }).click();
  await page.getByRole("menuitem", { name: "Bull" }).click();
  await expect.poll(() => saved.at(-1)?.drawings[0]).toMatchObject({ label: "🐂", width: 4 });
  await expect(bar.getByRole("button", { name: "Line style" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("box zoom shows what the box held, and Zoom out goes back", async ({ page }) => {
  const { errors } = await setup(page);
  await expect(legend(page)).toContainText("SMA20");
  /** The dates at two points of the chart, as the legend names them: they say which bars are on show. */
  const dates = async () => {
    const b = await box(page);
    const out: string[] = [];
    for (const x of [0.1, 0.8]) {
      await page.mouse.move(b.x + b.width * x, b.y + 200);
      out.push((await legend(page).locator(".st-lg-v").getAttribute("title"))!);
    }
    return out.map((d) => Date.parse(d));
  };
  const before = await dates();
  await tool(page, "Zoom in").click();
  await expect(page.getByTestId("zoom-tip")).toBeVisible();
  await stroke(page, [[0.4, 0.2], [0.6, 0.6]]);
  await expect(page.getByTestId("zoom-tip")).toHaveCount(0);
  const near = await dates();
  expect(near[1] - near[0]).toBeLessThan((before[1] - before[0]) / 2);
  expect(near[0]).toBeGreaterThan(before[0]);
  await tool(page, "Zoom out").click();
  await expect.poll(dates).toEqual(before);
  // Esc takes the tool back without a zoom.
  await tool(page, "Zoom in").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("grab-zoom")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("several charts in one tab: made, synced, resized, kept over a reload, and closed together", async ({ page }) => {
  const { errors } = await setup(page);
  await expect(legend(page)).toContainText("SMA20");
  await grid(page, "4 charts, two by two");
  await expect(main(page)).toHaveCount(4);
  const tabs = page.getByTestId("studio-tabs").getByRole("tab");
  await expect(tabs).toHaveCount(1);
  await expect(tabs).toContainText("4 charts");

  // The toolbars act on the chart that was clicked; the others keep their own security until the switch is on.
  const names = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("openterm.workspace")!).panels as Record<string, { views: { security: { symbol: string } }[]; pos: number }>).map((p) => p.views[p.pos].security.symbol));
  const b = await box(page, 1);
  await page.mouse.click(b.x + 150, b.y + 150);
  await page.getByTestId("studio-watch").getByRole("button", { name: /MSFT/ }).click();
  await expect.poll(names).toEqual(["AAPL", "MSFT", "AAPL", "AAPL"]);
  await page.getByTestId("studio-grid").click();
  await page.getByRole("menuitem", { name: /^Symbol/ }).click();
  await page.getByTestId("studio-watch").getByRole("button", { name: /AAPL/ }).click();
  await expect.poll(names).toEqual(["AAPL", "AAPL", "AAPL", "AAPL"]);

  const cut = page.getByRole("separator", { name: "Size of the charts" }).first();
  await cut.focus();
  await page.keyboard.press("ArrowDown");
  await expect(cut).toHaveAttribute("aria-valuenow", "52");
  await page.reload();
  await expect(main(page)).toHaveCount(4);
  await grid(page, "2 charts side by side");
  await expect(main(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Close tab AAPL" }).click();
  await expect(main(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a drawing shows on every chart of the same security, and neither chart loses the other's", async ({ page }) => {
  const { errors, saved } = await setup(page);
  await expect(legend(page)).toContainText("SMA20");
  await grid(page, "2 charts side by side");
  await expect(legend(page)).toHaveCount(2);
  await expect(legend(page).nth(1)).toContainText("SMA20");
  for (const n of [0, 1]) {
    const b = await box(page, n);
    await page.mouse.click(b.x + 200, b.y + 250);
    await page.getByTestId("studio-left").getByRole("button", { name: "Icons" }).click();
    await page.getByRole("menuitem", { name: n ? "Bear" : "Bull" }).click();
    await page.mouse.click(b.x + 200, b.y + 150 + n * 90);
  }
  await expect.poll(() => (saved.at(-1)?.drawings as { label?: string }[] | undefined)?.map((d) => d.label)).toEqual(["🐂", "🐻"]);
  // Undo in the second chart takes back only what was drawn there.
  await page.keyboard.press("Control+z");
  await expect.poll(() => (saved.at(-1)?.drawings as { label?: string }[]).map((d) => d.label)).toEqual(["🐂"]);
  expect(errors).toEqual([]);
});
