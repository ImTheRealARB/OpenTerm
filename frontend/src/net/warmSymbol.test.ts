import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { warmRequests, warmSymbol } from "./warmSymbol";

const asked = vi.hoisted(() => [] as string[]);
// core.ts needs a browser (perf/metrics), so the request layer is replaced by a recorder.
vi.mock("./core", () => ({
  TTL: { m1: 60_000 },
  get: async (path: string, params: { symbol: string }) => void asked.push(`${path} ${params.symbol}`),
}));

describe("warmRequests", () => {
  it("asks SEC screens for a plain US ticker only", () => {
    expect(warmRequests("AAPL").some(([p]) => p === "/api/fa")).toBe(true);
    expect(warmRequests("RELIANCE.NS").some(([p]) => /\/(fa|filings|holders)/.test(p))).toBe(false);
    expect(warmRequests("RELIANCE.NS").length).toBe(3);
  });
  it("asks nothing for a formula or test data", () => {
    expect(warmRequests("AAPL/MSFT")).toEqual([]);
    expect(warmRequests("SYN0001")).toEqual([]);
  });
});

describe("warmSymbol", () => {
  beforeEach(() => {
    asked.length = 0;
    vi.useFakeTimers();
    vi.stubGlobal("document", { hidden: false });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("warms only the symbol the user stopped at, once", async () => {
    warmSymbol("IBM");
    await vi.advanceTimersByTimeAsync(300);
    warmSymbol("ORCL"); // flipped past IBM
    await vi.advanceTimersByTimeAsync(5_000);
    expect(asked.length).toBe(warmRequests("ORCL").length);
    expect(asked.every((p) => p.endsWith(" ORCL"))).toBe(true);
    warmSymbol("ORCL");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(asked.length).toBe(warmRequests("ORCL").length);
  });
});
