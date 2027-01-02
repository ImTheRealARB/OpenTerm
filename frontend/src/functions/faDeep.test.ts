import { describe, expect, it } from "vitest";
import { FA_TABS, deepTab, deepView, unitOf, write, type AccountsPayload } from "./faDeep";

const table = (id: string, over = {}) => ({
  id, title: id, source: "nse_site", currency: "INR", note: null,
  cols: [{ end: "2025-03-31", label: "Mar 2025", source: "yahoo_fa" }, { end: "2026-03-31", label: "Mar 2026" }],
  rows: [{ label: "Sales", kind: "money" as const, level: 0, v: [1e9, 2e9] }, { label: "Margin", kind: "pct" as const, level: 1, v: [null, 0.25] }], ...over,
});
const peer = (name: string, self: boolean) => ({ name, title: name, symbol: `${name}.NS`, self, price: 10, cap: 5e9 });
const data = (over: Partial<AccountsPayload> = {}): AccountsPayload => ({
  symbol: "X.NS", source: "nse_site", basis: "C", bases: ["C", "S"], tables: [table("years"), table("parts"), table("ratios", { currency: null, rows: [{ label: "ROE", kind: "pct", level: 0, group: "Returns", v: [0.1, 0.2] }] })],
  ratios: [{ group: "Price", label: "P/E", kind: "x", now: 12.5, fq: null, fy: 11 }], about: { fundamental_currency_code: "INR", industry: "Shipping" },
  growth: [{ title: "Sales growth", rows: [["3 years", 0.12]] }], growth_source: "tradingview",
  peers: { rows: [peer("A", false), peer("X", true)], median: { cap: 4e9 }, count: 9, rank: 2 }, holders: null, loading: null, nse_off: false, failed: [], ...over,
});

describe("FA's deeper views", () => {
  it("puts the newest period on the left, in crore, and marks a column that came from another source", () => {
    const v = deepView(data(), "IS", "A")!;
    expect(v.heads).toEqual(["MAR 2026", "MAR 2025*"]);
    expect(v.rows[0]).toMatchObject({ label: "Sales", cells: ["200", "100"] });
    expect(v.rows[1].cells).toEqual(["25.0%", "—"]); // not reported is a dash, never a zero
    expect(v.unit).toBe("Rs crore");
    expect(v.note).toContain("Yahoo");
  });

  it("puts a heading in front of each group and skips columns with the offset", () => {
    const v = deepView(data(), "RATIOS", "A", 1)!;
    expect(v.heads).toEqual(["MAR 2025*"]);
    expect(v.rows.map((r) => [r.label, !!r.section])).toEqual([["Returns", true], ["ROE", false]]);
  });

  it("gives every peer its symbol to open, and ends with the middle of them all", () => {
    const rows = deepView(data(), "PEERS", "A")!.rows;
    expect(rows.map((r) => r.symbol)).toEqual(["A.NS", "X.NS", undefined]);
    expect(rows[1].self).toBe(true);
    expect(rows[2].label).toBe("Middle of all 9");
  });

  it("has nothing to show where the source has nothing", () => {
    expect(deepView(data({ peers: null }), "PEERS", "A")).toBeNull();
    expect(deepView(data(), "OWNERS", "A")).toBeNull();
    expect(deepView(data(), "CF", "A")).toBeNull();
  });

  it("uses one unit for a whole table: crore, millions, or billions for yen-sized figures", () => {
    expect(unitOf("INR", [1]).name).toBe("Rs crore");
    expect(unitOf("USD", [4e11]).name).toBe("USD millions");
    expect(unitOf("JPY", [5e13]).name).toBe("JPY billions");
    expect(write(-0.125, "pct")).toBe("-12.5%");
  });

  it("opens a view named in the command, and every view has its own number key", () => {
    expect(deepTab(["peers"])).toBe("PEERS");
    expect(deepTab(["Q", "BS"])).toBeUndefined(); // FA's own statements keep their own reader
    expect(FA_TABS).toHaveLength(9);
  });
});
