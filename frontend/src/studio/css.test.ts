import { describe, expect, it } from "vitest";

/**
 * GUI mode must cost no drawing time. The comment at the top of studio.css states the rules;
 * this test keeps them true, because one copied `transition` or `backdrop-filter` would pass every other check.
 */
// Read through Node directly, as settings/themes.test.ts does (vitest blanks CSS imports, and there is no @types/node).
const nodeFs = (globalThis as unknown as { process: { getBuiltinModule(id: string): { readFileSync(p: URL, enc: string): string } } }).process.getBuiltinModule("node:fs");
const css = ["./studio.css", "./prefs/prefs.css"].map((f) => nodeFs.readFileSync(new URL(f, import.meta.url), "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");

/** WCAG contrast of two #rrggbb colours: 4.5 is the least for small text. */
const contrast = (a: string, b: string) => {
  const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("studio.css", () => {
  // The dark block is the one that leaves out the three other themes; the light block names itself.
  it.each([["dark", ':not([data-theme="light"]) {'], ["light", '[data-theme="light"] {']])("has readable text on every ground, %s theme", (_name, selector) => {
    const at = css.indexOf(`html:root[data-shell="gui"]${selector === '[data-theme="light"] {' ? selector : ':not([data-theme="green"])'}`);
    const block = css.slice(css.indexOf("{", at), css.indexOf("}", at));
    const t = Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/g)].map((m) => [m[1], m[2]]));
    const pairs = [
      ...["--bg", "--st-frame", "--bar", "--st-float"].flatMap((ground) => ["--st-text", "--fg-dim"].map((text) => [text, ground])),
      ...["--st-fill", "--st-pill", "--st-hover", "--row-sel", "--st-field"].map((ground) => ["--val", ground]),
      ...["--up", "--down", "--warn", "--err", "--accent", "--st-key"].map((text) => [text, "--bg"]),
    ];
    expect(pairs.filter(([text, ground]) => !(contrast(t[text], t[ground]) >= 4.5))).toEqual([]);
  });

  it("has no blur, gradient, transition or animation", () => {
    expect(css.match(/backdrop-filter|filter:|gradient\(|transition|animation|@keyframes/g)).toBeNull();
  });

  it("has no corner above 10px, but for round ends of half the height", () => {
    const radii = [...css.matchAll(/(?:border-radius|--st-rl?):\s*([^;}]+)/g)].flatMap((m) => m[1].trim().split(/\s+/));
    const round = ["15px", "16px", "19px", "25px"]; // pills and the round button
    expect(radii.filter((r) => !r.startsWith("var(") && !round.includes(r) && (r.endsWith("%") || parseFloat(r) > 10))).toEqual([]);
  });

  it("has one soft shadow, and only what floats uses it", () => {
    const lines = [...css.matchAll(/box-shadow:\s*([^;}]+)/g)].map((m) => m[1]);
    // "0 1px 0 colour" is a line. A third length above 0 is a blur radius: that belongs in --st-shadow alone.
    const blurred = lines.filter((v) => parseFloat(v.replace("inset", "").trim().split(/\s+/)[2] ?? "0") > 0);
    expect(blurred).toEqual([]);
    const users = [...css.matchAll(/([^{}]+)\{[^{}]*box-shadow:\s*var\(--st-shadow\)/g)].map((m) => m[1].trim());
    expect(users.filter((u) => /\.st-(wl|main|side|tab|r|row|mi|cell)\b/.test(u))).toEqual([]);
  });
});
