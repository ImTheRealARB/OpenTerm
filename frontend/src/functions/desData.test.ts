import { describe, expect, it } from "vitest";
import { accountRows, miniChart } from "./desData";
import type { FaPayload, FaRowData } from "./secTables";

const row = (key: string, unit: string, values: (number | null)[], label = key): FaRowData => ({ key, label, unit, values, flags: values.map(() => ""), tags: values.map(() => null) });
/** Five made-up years, newest first, in the /api/fa shape. */
const fa = (currency: string, is: FaRowData[], cf: FaRowData[] = [], bs: FaRowData[] = []): FaPayload => ({
  symbol: "X", cik: 0, name: "X", currency, period: "A", source: "test",
  periods: [2026, 2025, 2024, 2023, 2022].map((y) => ({ key: String(y), label: `FY${y}`, end: "", start: null, fy: y, fp: "FY", form: null, filed: null, derived: false })),
  statements: { IS: is, BS: bs, CF: cf },
});

describe("accountRows", () => {
  it("shows the newest four years and says what the money is in: rupees in crore", () => {
    const t = accountRows(fa("INR", [row("revenue", "INR", [2e12, 1.5e12, 1e12, 9e11, 8e11])]));
    expect(t.unit).toBe("INR CRORE");
    expect(t.years).toEqual(["FY2026", "FY2025", "FY2024", "FY2023"]);
    expect(t.rows[0].cells).toEqual(["200,000", "150,000", "100,000", "90,000"]);
  });

  it("works out net margin only where both numbers exist, and never from a zero or missing revenue", () => {
    const t = accountRows(fa("USD", [row("revenue", "USD", [200e6, null, 0, 100e6]), row("net_income", "USD", [50e6, 10e6, 5e6, -20e6])]));
    const margin = t.rows.find((r) => r.key === "net_margin")!;
    expect(margin.cells).toEqual(["25.0%", "—", "—", "-20.0%"]);
    expect(margin.negative).toEqual([false, false, false, true]);
  });

  it("keeps a missing year as a dash and leaves out a line with no value in the years shown", () => {
    // Banks have no operating income; the fifth year is not on screen, so its value must not bring the line back.
    const t = accountRows(fa("INR", [row("revenue", "INR", [1e12, null, 1e12, 1e12]), row("operating_income", "INR", [null, null, null, null, 5e11])]));
    expect(t.rows.map((r) => r.key)).toEqual(["revenue"]);
    expect(t.rows[0].cells[1]).toBe("—");
  });

  it("drops the formula note from a computed label (FA explains it)", () => {
    const t = accountRows(fa("USD", [], [row("fcf", "USD", [1e9, 1e9, 1e9, -1e9], "Free cash flow (computed)")]));
    expect(t.rows[0].label).toBe("Free cash flow");
    expect(t.rows[0].negative).toEqual([false, false, false, true]);
  });
});

describe("miniChart", () => {
  const DAY = 86_400;
  const start = Date.UTC(2026, 1, 27) / 1000; // 27 February

  it("puts the high at the top, the low at the bottom, and measures the change from first to last", () => {
    const m = miniChart({ t: [0, 1, 2].map((i) => start + i * DAY), c: [100, 50, 150] })!;
    expect(m.points).toBe("0.0,50.0 500.0,100.0 1000.0,0.0");
    expect([m.high, m.low, m.changePct]).toEqual([150, 50, 50]);
  });

  it("skips days without a close instead of drawing them as zero", () => {
    const m = miniChart({ t: [0, 1, 2].map((i) => start + i * DAY), c: [100, null, 110] })!;
    expect(m.points.split(" ")).toHaveLength(2);
    expect(m.low).toBe(100);
  });

  it("draws a flat price in the middle and refuses a single point", () => {
    expect(miniChart({ t: [start, start + DAY], c: [5, 5] })!.points).toBe("0.0,50.0 1000.0,50.0");
    expect(miniChart({ t: [start], c: [5] })).toBeNull();
    expect(miniChart({ t: [], c: [] })).toBeNull();
  });

  it("labels where each quarter starts", () => {
    const t = Array.from({ length: 200 }, (_, i) => start + i * DAY); // 27 Feb to mid September
    expect(miniChart({ t, c: t.map((_, i) => 100 + i) })!.ticks.map((x) => x.label)).toEqual(["APR", "JUL"]);
  });
});
