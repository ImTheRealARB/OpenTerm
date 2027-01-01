import { describe, expect, it } from "vitest";
import { parseGpArgs, withInterval } from "../functions/gpArgs";
import { lengthFor, parseLength, rangeFor } from "./length";

const token = (s: string) => {
  const t = parseLength(s);
  return t && (t.kind === "length" ? t.token : t.range);
};

describe("typed candle lengths", () => {
  it("a bare number is minutes, and the units read as people write them", () => {
    expect(["5", "15", "60", "240", "1h", "4H", "1d", "1D", "2w", "1 week", "90", "1440"].map(token)).toEqual(["5m", "15m", "60m", "4h", "60m", "4h", "1d", "1d", "2wk", "1wk", "90m", "1d"]);
  });
  it("m is minutes and M is months", () => {
    expect([token("1m"), token("1M"), token("3M"), token("5min"), token("12 months")]).toEqual(["1m", "1mo", "3mo", "5m", "12mo"]);
  });
  it("years are a range of dates", () => {
    expect(parseLength("5y")).toEqual({ kind: "range", range: "5Y", label: "The last 5 years" });
  });
  it("what the chart does not have is refused, not rounded", () => {
    expect(["", "0", "7", "5h", "15s", "4d", "3y", "abc", "1x", "-5", "1.5h"].map(token)).toEqual(Array(11).fill(null));
  });
  it("every length it gives is one the chart's own arguments know", () => {
    for (const s of ["1s", "1", "2", "5", "15", "30", "60", "90", "2h", "3h", "4h", "6h", "8h", "12h", "1d", "2d", "3d", "1w", "2w", "1M", "3M", "12M"]) {
      const t = token(s)!;
      expect(parseGpArgs(withInterval(["6M"], t, { range: "1Y", type: "CANDLE" })), s).toMatchObject({ range: "6M", interval: t });
    }
  });
});

describe("the range that goes with a length", () => {
  const limits = { "5m": 60, "60m": 730 };
  it("stays when the length can draw it", () => {
    expect(rangeFor("1M", "5m", limits)).toBe("1M");
    expect(rangeFor("1Y", "1d", limits)).toBe("1Y");
    expect(rangeFor("1Y", "", limits)).toBe("1Y");
  });
  it("shrinks to what the source keeps, and grows when only a few candles would be left", () => {
    expect(rangeFor("1Y", "5m", limits)).toBe("1M");
    expect(rangeFor("5Y", "60m", limits)).toBe("1Y");
    expect(rangeFor("1D", "1d", limits)).toBe("1M");
    expect(rangeFor("5D", "1wk", limits)).toBe("6M");
    expect(rangeFor("1M", "12mo", limits)).toBe("MAX");
  });
  it("the other way round: a length that does not suit the picked range goes back to Auto", () => {
    expect(lengthFor("1Y", "15m", { "15m": 60 })).toBe("");
    expect(lengthFor("1D", "1wk", limits)).toBe("");
    expect(lengthFor("5D", "5m", limits)).toBe("5m");
    expect(lengthFor("5Y", "1d", limits)).toBe("1d");
  });
  it("without the limits nothing is guessed", () => {
    expect(rangeFor("1Y", "5m")).toBe("1Y");
  });
});
