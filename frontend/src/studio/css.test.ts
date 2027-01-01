import { describe, expect, it } from "vitest";

/**
 * GUI mode must cost no drawing time. The comment at the top of studio.css states the rules;
 * this test keeps them true, because one copied `transition` or `backdrop-filter` would pass every other check.
 */
// Read through Node directly, as settings/themes.test.ts does (vitest blanks CSS imports, and there is no @types/node).
const nodeFs = (globalThis as unknown as { process: { getBuiltinModule(id: string): { readFileSync(p: URL, enc: string): string } } }).process.getBuiltinModule("node:fs");
const css = ["./studio.css", "./prefs/prefs.css"].map((f) => nodeFs.readFileSync(new URL(f, import.meta.url), "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");

describe("studio.css", () => {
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
