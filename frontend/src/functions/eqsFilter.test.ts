import { describe, expect, it } from "vitest";
import { compileFilter, parseFilter, parseNumber, prefixMatch, screen, usesFund, type FundMap, type Universe, type UniverseRow } from "./eqsFilter";

// Small hand-made universe in the /api/screener shape (tables index 0 = blank).
const U: Universe = {
  sectors: ["", "Technology", "Consumer Discretionary", "Consumer Staples", "Health Care"],
  industries: ["", "Computer Manufacturing", "Semiconductors", "Packaged Foods", "Auto Manufacturing"],
  countries: ["", "United States", "Taiwan", "United Kingdom"],
  rows: [
    // symbol, name, last, chg, pct, volume, mcap, country, ipo, sector, industry
    ["AAPL", "Apple Inc. Common Stock", 342, -0.96, -0.28, 39_767_602, 4.99e12, 1, 1980, 1, 1],
    ["NVDA", "NVIDIA Corporation Common Stock", 217.23, -4.07, -1.84, 150_000_000, 5.2e12, 1, 1999, 1, 2],
    ["TSM", "Taiwan Semiconductor ADS", 48.5, 1.2, 2.5, 9_000_000, 9e11, 2, 1997, 1, 2],
    ["TSLA", "Tesla Inc. Common Stock", 430, 12.9, 3.1, 80_000_000, 1.4e12, 1, 2010, 2, 4],
    ["KHC", "Kraft Heinz Company", 25.1, 0.6, 2.4, 12_000_000, 3e10, 1, null, 3, 3],
    ["TINY", "Tiny Fund Units", 10, null, null, null, null, 0, null, 0, 0],
  ] as UniverseRow[],
};
const syms = (args: string) => screen(U, parseFilter(args.split(" "))).rows.map((r) => r[0]);

describe("EQS filter grammar", () => {
  it("parses numbers with suffixes", () => {
    expect(parseNumber("10B")).toBe(1e10);
    expect(parseNumber("1.5m")).toBe(1.5e6);
    expect(parseNumber("250K")).toBe(250_000);
    expect(parseNumber("2T")).toBe(2e12);
    expect(parseNumber("2%")).toBe(2);
    expect(parseNumber("$50")).toBe(50);
    expect(parseNumber("-3")).toBe(-3);
    expect(parseNumber("ten")).toBeNull();
    expect(parseNumber("10X")).toBeNull();
  });

  it("parses the example command", () => {
    const f = parseFilter("SECTOR=TECH MCAP>10B PCT>2 PRICE<50 VOL>1M COUNTRY=US".split(" "));
    expect(f.errors).toEqual([]);
    expect(f.clauses.map((c) => c.text)).toEqual(["SECTOR=TECH", "MCAP>10B", "PCT>2", "PRICE<50", "VOL>1M", "COUNTRY=US"]);
    expect(f.clauses[1]).toMatchObject({ kind: "num", field: "MCAP", op: ">", value: 1e10 });
  });

  it("is case-insensitive, takes aliases and spaces around operators", () => {
    const f = parseFilter(["sector", "=", "tech", "cap", ">=", "1t", "last<=400", "%chg!=0"]);
    expect(f.errors).toEqual([]);
    expect(f.clauses.map((c) => c.text)).toEqual(["SECTOR=TECH", "MCAP>=1T", "PRICE<=400", "PCT!=0"]);
  });

  it("reports what it cannot read instead of guessing", () => {
    const f = parseFilter(["FOO>1", "MCAP>lots", "SECTOR>TECH", "SORT=BOGUS", "12"]);
    expect(f.errors).toEqual([
      "UNKNOWN FIELD FOO", "MCAP: LOTS IS NOT A NUMBER", "SECTOR TAKES = OR !=", "CANNOT SORT BY BOGUS", "CANNOT READ 12",
    ]);
    expect(f.clauses).toEqual([]);
  });

  it("matches sectors by prefix of the name or a word", () => {
    expect(prefixMatch("Technology", "tech")).toBe(true);
    expect(prefixMatch("Consumer Staples", "staples")).toBe(true);
    expect(prefixMatch("Health Care", "health c")).toBe(true);
    expect(prefixMatch("Technology", "ology")).toBe(false);
  });

  it("filters rows (all terms ANDed), default sort = market cap desc", () => {
    expect(syms("SECTOR=TECH")).toEqual(["NVDA", "AAPL", "TSM"]);
    expect(syms("SECTOR=TECH COUNTRY=US")).toEqual(["NVDA", "AAPL"]);
    expect(syms("SECTOR=TECH PRICE<50")).toEqual(["TSM"]);
    expect(syms("PCT>2 VOL>10M")).toEqual(["TSLA", "KHC"]);
    expect(syms("MCAP>1T SECTOR!=TECH")).toEqual(["TSLA"]);
    expect(syms("SECTOR=CONSUMER")).toEqual(["TSLA", "KHC"]); // both consumer sectors
    expect(syms("SECTOR=CONSUMER_S")).toEqual(["KHC"]);
    expect(syms("SECTOR=TECH,HEALTH")).toEqual(["NVDA", "AAPL", "TSM"]);
    expect(syms("COUNTRY=TW")).toEqual(["TSM"]);
    expect(syms("COUNTRY=UNITED")).toEqual(["NVDA", "AAPL", "TSLA", "KHC"]); // prefix: United States + Kingdom
    expect(syms("NAME=semi")).toEqual(["TSM"]);
    expect(syms("SEMI")).toEqual(["NVDA", "TSM"]); // bare word -> industry (no sector starts with SEMI)
  });

  it("never lets unknown values pass numeric filters", () => {
    expect(syms("PCT<100")).not.toContain("TINY");
    expect(syms("")).toContain("TINY");
  });

  it("sorts by any key, nulls last", () => {
    expect(syms("SORT=PCT")).toEqual(["TSLA", "TSM", "KHC", "AAPL", "NVDA", "TINY"]);
    expect(syms("SORT=+PCT")).toEqual(["NVDA", "AAPL", "KHC", "TSM", "TSLA", "TINY"]);
    expect(syms("SORT=SYMBOL").slice(0, 3)).toEqual(["AAPL", "KHC", "NVDA"]);
    expect(syms("SECTOR=TECH SORT=-PRICE")).toEqual(["AAPL", "NVDA", "TSM"]);
  });

  it("explains unmatched text values and resolved names", () => {
    const c = compileFilter(parseFilter(["SECTOR=ZZZ", "INDUSTRY=AUTO"]), U);
    expect(c.errors).toEqual(["NO SECTOR MATCHES ZZZ"]);
    expect(c.terms).toEqual(["INDUSTRY=AUTO MANUFACTURING"]);
    expect(syms("SECTOR=ZZZ")).toEqual([]);
  });

  it("filters 10k rows well inside a frame", () => {
    const big: Universe = { ...U, rows: Array.from({ length: 10_000 }, (_, i) => [...U.rows[i % 6]] as UniverseRow) };
    const f = parseFilter("SECTOR=TECH MCAP>10B PCT>-5 VOL>1M COUNTRY=US".split(" "));
    const t0 = performance.now();
    const n = screen(big, f).rows.length;
    const ms = performance.now() - t0;
    expect(n).toBeGreaterThan(0);
    expect(ms).toBeLessThan(16);
  });
});

describe("EQS SEC formula fields", () => {
  // [margin %, opmargin %, roe %, growth %, de]; KHC has no SEC numbers loaded, NVDA has a null ROE.
  const FUND: FundMap = {
    AAPL: [25, 30, 150, 2, 4.5],
    NVDA: [55, 62, null, 120, 0.4],
    TSLA: [8, 9, 20, 1, 1.5],
  };
  const run = (args: string) => screen(U, parseFilter(args.split(" ")), FUND).rows.map((r) => r[0]);

  it("filters and sorts on SEC fields; a name without a value never passes", () => {
    expect(run("ROE>15")).toEqual(["AAPL", "TSLA"]);
    expect(run("MARGIN>10 DE<1")).toEqual(["NVDA"]);
    expect(run("GROWTH>0 SORT=MARGIN")).toEqual(["NVDA", "AAPL", "TSLA"]);
    expect(run("ROE>15% SECTOR=TECH")).toEqual(["AAPL"]);
    expect(run("ROE<1000")).not.toContain("KHC");
  });

  it("knows when the SEC figures are needed, and says so when they are not loaded", () => {
    expect(usesFund(parseFilter(["ROE>10"]))).toBe(true);
    expect(usesFund(parseFilter(["SORT=ROE"]))).toBe(true);
    expect(usesFund(parseFilter(["MCAP>1B"]))).toBe(false);
    const c = compileFilter(parseFilter(["ROE>10"]), U, null);
    expect(c.errors.join(" ")).toContain("NOT LOADED");
    expect(screen(U, parseFilter(["ROE>10"]), null).rows).toEqual([]);
    expect(parseFilter(["NETMARGIN>5"]).clauses[0]).toMatchObject({ kind: "fund", field: "MARGIN" });
  });
});

describe("MARKET=IN", () => {
  // fields: MARGIN OPMARGIN ROE GROWTH DE PE PB YIELD
  const IN: Universe = {
    market: "IN", sectors: ["", "Finance"], industries: [""], countries: ["", "India"],
    rows: [
      ["BIG.NS", "Big Bank", 100, 1, 1, 10, 3e12, 1, null, 1, 0],
      ["MID.NS", "Mid Bank", 100, 1, 1, 10, 2e12, 1, null, 1, 0],
      ["SMALL.NS", "Small Bank", 100, 1, 1, 10, 1e12, 1, null, 1, 0],
      ["NOCAP.NS", "No Cap", 100, 1, 1, 10, null, 1, null, 1, 0],
    ] as UniverseRow[],
  };
  const F: FundMap = {
    "BIG.NS": [10, 12, 25, 5, 0.1, 12, 2, 3], "MID.NS": [10, 12, 25, 5, 0.1, 30, 4, 1], "SMALL.NS": [10, 12, 5, 5, 0.1, null, 1, 0],
  };
  const run = (a: string) => screen(IN, parseFilter(a.split(" ")), F).rows.map((r) => r[0]);

  it("reads the market in every spelling and refuses others", () => {
    for (const t of ["MARKET=IN", "market=india", "MARKET=NSE", "INDIA", "nse"]) expect(parseFilter([t])).toMatchObject({ market: "IN", errors: [], clauses: [] });
    expect(parseFilter(["PRICE<5"]).market).toBe("US");
    expect(parseFilter(["MARKET=JP"]).errors).toEqual(["MARKET TAKES =US OR =IN"]);
  });

  it("filters on ratios; a company without the figure never matches", () => {
    expect(run("MARKET=IN PE<15 ROE>20")).toEqual(["BIG.NS"]);
    expect(run("MARKET=IN P/E<100")).toEqual(["BIG.NS", "MID.NS"]);
    expect(run("MARKET=IN PE>0 SORT=+PB")).toEqual(["BIG.NS", "MID.NS"]);
  });

  it("RANK counts in the whole list, not among the matches", () => {
    expect(run("MARKET=IN RANK<=2")).toEqual(["BIG.NS", "MID.NS"]);
    expect(run("MARKET=IN ROE<20 RANK=3")).toEqual(["SMALL.NS"]);
    expect(run("MARKET=IN RANK>0")).not.toContain("NOCAP.NS");
  });

  it("the US list says it has no P/E instead of answering no matches", () => {
    for (const a of [["PE<15"], ["SORT=PE"]]) expect(compileFilter(parseFilter(a), U, {}).errors).toEqual(["PE IS ONLY IN THE INDIA LIST (ADD MARKET=IN)"]);
  });

  it("a screen that only has the US list (IMAP) refuses MARKET=IN", () => {
    const r = screen(U, parseFilter(["MARKET=IN", "MCAP>1B"]));
    expect(r.rows).toEqual([]);
    expect(r.compiled.errors[0]).toContain("THIS SCREEN HAS THE US LIST");
  });

  it("understands crore", () => {
    expect(parseNumber("500CR")).toBe(5e9);
  });
});
