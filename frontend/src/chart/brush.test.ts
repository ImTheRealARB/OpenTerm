import { describe, expect, it } from "vitest";
import { hitTest, logicalToTime, parseDrawings, pendingPrims, prims, thin, timeToLogical, TOOLS, type Drawing, type Geo } from "./drawings";

const geo: Geo = { toX: (t) => t, toY: (p) => 1000 - p, width: 800, height: 1000 };

describe("brush", () => {
  it("time and bar number convert there and back, between bars and past both ends", () => {
    const times = [1000, 2000, 4000, 5000];
    for (const l of [-0.5, 0, 0.25, 1.5, 3, 4.5]) expect(timeToLogical(logicalToTime(l, times), times)).toBeCloseTo(l, 6);
    expect(logicalToTime(-99, times)).toBe(0); // the store refuses times below 0
  });

  it("thins a line to its corners, keeps both ends, and never passes the limit", () => {
    const straight = Array.from({ length: 50 }, (_, i) => ({ x: i, y: i }));
    expect(thin(straight, 200)).toEqual([straight[0], straight[49]]);
    const corner = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 30 }];
    expect(thin(corner, 200)).toEqual([corner[0], corner[2], corner[3]]);
    const wild = Array.from({ length: 5000 }, (_, i) => ({ x: i, y: (i % 2) * 50 }));
    const few = thin(wild, TOOLS.BRUSH.max);
    expect(few.length).toBeLessThanOrEqual(TOOLS.BRUSH.max);
    expect([few[0], few[few.length - 1]]).toEqual([wild[0], wild[4999]]);
    expect(few).toHaveLength(TOOLS.BRUSH.max); // it uses the room it has
  });

  it("is one smooth line, also while it is being placed with the keyboard", () => {
    const pts = [{ t: 10, p: 10 }, { t: 20, p: 30 }, { t: 30, p: 10 }];
    expect(prims({ id: "b", kind: "BRUSH", pts }, geo)).toMatchObject([{ k: "poly", smooth: true, closed: false }]);
    expect(pendingPrims("BRUSH", pts, geo)).toHaveLength(1);
  });
});

describe("icon", () => {
  const icon: Drawing = { id: "i", kind: "ICON", pts: [{ t: 100, p: 500 }], label: "🚀", width: 4 };
  it("draws its symbol, a star when it has none, and its size follows the width", () => {
    expect(prims(icon, geo)).toEqual([{ k: "icon", x: 100, y: 500, text: "🚀", size: 60 }]);
    expect(prims({ ...icon, label: undefined, width: undefined }, geo)).toMatchObject([{ text: "★", size: 26 }]);
    expect(parseDrawings([icon])).toEqual([icon]);
  });
  it("is picked anywhere on it", () => {
    expect(hitTest([icon], 125, 480, geo)).toBe("i");
    expect(hitTest([icon], 140, 500, geo)).toBeNull();
  });
});
