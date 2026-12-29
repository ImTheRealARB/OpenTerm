import { describe, expect, it } from "vitest";
import { rangeChange } from "./ranges";

/** One close per day (weekends too) from `from` on: day number + 100. */
const days = (from: string, n: number) => {
  const t0 = Date.parse(from + "T14:30:00Z") / 1000;
  return { t: Array.from({ length: n }, (_, i) => t0 + i * 86400), c: Array.from({ length: n }, (_, i) => 100 + i) };
};
const at = (d: { t: number[]; c: number[] }, iso: string) => d.c[d.t.findIndex((t) => new Date(t * 1000).toISOString().startsWith(iso))];

describe("change over a range", () => {
  const d = days("2025-06-01", 500); // to 2026-10-13
  const last = d.c[499];
  const pct = (from: number) => (last / from - 1) * 100;
  it("counts from the same day of an earlier month, and from the last close of last year", () => {
    expect(rangeChange(d.t, d.c, "1M")).toBeCloseTo(pct(at(d, "2026-09-13")), 9);
    expect(rangeChange(d.t, d.c, "1Y")).toBeCloseTo(pct(at(d, "2025-10-13")), 9);
    expect(rangeChange(d.t, d.c, "YTD")).toBeCloseTo(pct(at(d, "2025-12-31")), 9);
    expect(rangeChange(d.t, d.c, "5D")).toBeCloseTo(pct(d.c[494]), 9);
  });
  it("gives no number when the prices do not reach back that far", () => {
    expect(rangeChange(d.t, d.c, "5Y")).toBeNull();
    expect(rangeChange(d.t, d.c, "1D")).toBeNull();
    const young = days("2026-03-01", 100);
    expect(rangeChange(young.t, young.c, "YTD")).toBeNull();
    expect(rangeChange([], [], "1M")).toBeNull();
  });
  it("accepts a history that begins a few days late", () => {
    const y = days("2025-10-16", 363); // to 2026-10-13
    expect(rangeChange(y.t, y.c, "1Y")).toBeCloseTo((462 / 100 - 1) * 100, 9);
  });
});
