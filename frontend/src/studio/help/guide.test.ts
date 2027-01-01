import { describe, expect, it } from "vitest";
import { FUNCTION_LIST } from "../../functions/registry";
import { GUIDE } from "./guide";
import { place } from "./place";

describe("the list of functions in the help", () => {
  it("explains every function once, with an example that starts it", () => {
    expect(GUIDE.map((g) => g.code).sort()).toEqual(FUNCTION_LIST.map((f) => f.code).sort());
    expect(GUIDE.filter((g) => !g.group || g.what.length < 12 || !g.eg.split(" ").includes(g.code)).map((g) => g.code)).toEqual([]);
  });
});

describe("the tour's card", () => {
  it("is always whole on the screen", () => {
    const at = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
    for (const [vw, vh] of [[1400, 800], [760, 500]]) for (const b of [null, at(0, 0, vw, 40), at(0, vh - 20, vw, 20), at(vw - 60, 40, 60, vh - 60), at(0, 40, 40, vh - 60), at(40, 40, vw - 100, vh - 60)]) {
      const p = place(b, 200, vw, vh);
      expect(p.left).toBeGreaterThanOrEqual(0);
      expect(p.top).toBeGreaterThanOrEqual(0);
      expect(p.left + 340).toBeLessThanOrEqual(vw);
      expect(p.top + 200).toBeLessThanOrEqual(vh);
    }
  });
});
