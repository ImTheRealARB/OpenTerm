import { describe, expect, it } from "vitest";

/**
 * GUI mode looks like the rest of OpenTerm and costs no drawing time. The comment at the top of studio.css states the rules;
 * this test keeps them true, because one copied `border-radius: 12px` or `backdrop-filter` would pass every other check.
 */
// Read through Node directly, as settings/themes.test.ts does (vitest blanks CSS imports, and there is no @types/node).
const nodeFs = (globalThis as unknown as { process: { getBuiltinModule(id: string): { readFileSync(p: URL, enc: string): string } } }).process.getBuiltinModule("node:fs");
const css = nodeFs.readFileSync(new URL("./studio.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

describe("studio.css", () => {
  it("has no blur, gradient, transition or animation", () => {
    expect(css.match(/backdrop-filter|filter:|gradient\(|transition|animation|@keyframes/g)).toBeNull();
  });

  it("has no corner above 3px", () => {
    const radii = [...css.matchAll(/border-radius:\s*([^;}]+)/g)].flatMap((m) => m[1].trim().split(/\s+/));
    expect(radii.filter((r) => r.endsWith("%") || parseFloat(r) > 3)).toEqual([]);
  });

  it("draws lines, not shadows: no blurred box-shadow", () => {
    const lines = [...css.matchAll(/(?:box-shadow|--st-shadow):\s*([^;}]+)/g)].map((m) => m[1]);
    // "0 0 0 1px colour" and "inset 0 2px colour" are lines. A third length above 0 is a blur radius.
    const blurred = lines.filter((v) => parseFloat(v.replace("inset", "").trim().split(/\s+/)[2] ?? "0") > 0);
    expect(blurred).toEqual([]);
  });
});
