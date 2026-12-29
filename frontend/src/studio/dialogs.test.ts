import { describe, expect, it } from "vitest";
import type { Suggestion } from "../command/cmdExtras";
import { INDICATORS } from "../chart/indicators";
import { GROUPS, OWN, ROWS } from "./indicatorList";
import { kindOf, shows } from "./searchKinds";

describe("indicators dialog", () => {
  it("lists every indicator of the chart's own list exactly once, and every row has a group", () => {
    expect(OWN.map((r) => r.id).sort()).toEqual([...INDICATORS].sort());
    for (const r of ROWS) expect(GROUPS).toContain(r.group);
  });
});

describe("search kinds", () => {
  it("reads the words the data source uses", () => {
    expect(["Equity", "ETF", "MUTUALFUND", "Futures", "Currency", "CRYPTOCURRENCY", "Index", "Option", null].map(kindOf)).toEqual(["Stocks", "Funds", "Funds", "Futures", "Forex", "Crypto", "Indices", undefined, undefined]);
  });
  it("lists a suggestion only under its own kind", () => {
    const sec: Suggestion = { value: "SPY", label: "", kind: "SEC", hit: { symbol: "SPY", name: null, exchange: null, type: "ETF", source: "x" } };
    expect([shows("All", sec), shows("Funds", sec), shows("Stocks", sec), shows("Screens", sec)]).toEqual([true, true, false, false]);
    expect(shows("Screens", { value: "DES", label: "", kind: "FUNC" })).toBe(true);
  });
});
