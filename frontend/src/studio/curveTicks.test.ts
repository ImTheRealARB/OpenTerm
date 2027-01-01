import { expect, it } from "vitest";
import { ticks } from "./CurveChart";

it("puts a handful of round lines across a curve, and the curve between the first and the last", () => {
  for (const [lo, hi] of [[4.37, 5.62], [0.02, 0.09], [-0.5, 3.1], [2, 2.2]]) {
    const t = ticks(lo, hi);
    expect(t.length).toBeGreaterThanOrEqual(3);
    expect(t.length).toBeLessThanOrEqual(8);
    expect(t[0]).toBeLessThanOrEqual(lo);
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(hi);
  }
});
