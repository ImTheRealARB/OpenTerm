import { describe, expect, it } from "vitest";
import { cleanPrice, gripAt, magnetPrice, movedBy } from "./dragDraw";
import { prims, timeToLogical, type Drawing, type Geo } from "./drawings";

// Ten daily bars with a weekend gap after the fifth; 10 px per bar; y = 1000 - price.
const DAY = 86400;
const times = [0, 1, 2, 3, 4, 7, 8, 9, 10, 11].map((d) => d * DAY);
const geo: Geo = { toX: (t) => timeToLogical(t, times) * 10, toY: (p) => 1000 - p, width: 800, height: 1000, logicalOf: (t) => timeToLogical(t, times), xOfLogical: (l) => l * 10 };
const priceAt = (y: number) => 1000 - y;
const line: Drawing = { id: "d1", kind: "SEG", pts: [{ t: times[1], p: 900 }, { t: times[8], p: 800 }] };

describe("the plain line", () => {
  it("ends at its two points", () => {
    expect(prims(line, geo)).toEqual([{ k: "seg", x1: 10, y1: 100, x2: 80, y2: 200 }]);
  });
});

describe("what the mouse takes", () => {
  it("a point near its end, the whole line between, nothing beside it", () => {
    expect(gripAt([line], 13, 103, geo, null)).toEqual({ id: "d1", part: 0 });
    expect(gripAt([line], 45, 150, geo, null)).toEqual({ id: "d1", part: "all" });
    expect(gripAt([line], 45, 300, geo, null)).toBeNull();
  });
  it("the point of the line on show wins over a later line that runs through it", () => {
    const over: Drawing = { id: "d2", kind: "HLINE", pts: [{ t: times[5], p: 900 }] };
    expect(gripAt([line, over], 10, 100, geo, "d1")).toEqual({ id: "d1", part: 0 });
  });
  it("hidden drawings cannot be taken", () => {
    expect(gripAt([{ ...line, hidden: true }], 45, 150, geo, "d1")).toBeNull();
  });
});

describe("moving", () => {
  it("goes sideways by whole bars, so points stay on candles over a weekend too", () => {
    const pts = movedBy(line.pts, 11, 0, geo, times, 10, priceAt)!;
    expect(pts).toEqual([{ t: times[2], p: 900 }, { t: times[9], p: 800 }]);
  });
  it("up and down by pixels; no sideways move leaves the times alone", () => {
    expect(movedBy(line.pts, 2, -50, geo, times, 10, priceAt)).toEqual([{ t: times[1], p: 950 }, { t: times[8], p: 850 }]);
  });
  it("keeps its shape on a logarithmic scale", () => {
    const log: Geo = { ...geo, toY: (p) => 1000 - 100 * Math.log10(p) };
    const back = (y: number) => 10 ** ((1000 - y) / 100);
    const pts = movedBy([{ t: 0, p: 10 }, { t: DAY, p: 100 }], 0, -100, log, times, 10, back)!;
    expect(pts.map((p) => p.p)).toEqual([100, 1000]);
  });
  it("is refused when the chart has no price there", () => {
    expect(movedBy(line.pts, 0, -50, geo, times, 10, () => null)).toBeNull();
  });
});

describe("magnet", () => {
  it("takes the nearest candle price within reach, else none", () => {
    expect(magnetPrice([900, 950, 880, 910], 97, geo.toY)).toBe(900);
    expect(magnetPrice([900, 950, 880, 910], 300, geo.toY)).toBeNull();
    expect(magnetPrice([NaN, NaN, NaN, 900], 97, geo.toY)).toBe(900);
  });
  it("stored prices lose the noise of the data source", () => {
    expect(cleanPrice(1220.699951171875)).toBe(1220.7);
  });
});
