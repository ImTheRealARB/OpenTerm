import { describe, expect, it } from "vitest";
import { FUNCTIONS } from "../functions/registry";
import { onPage, PAGE, pageGroup, partsFor, screenerIn } from "./pages";
import { route, type RouteInput } from "./route";

const base: RouteInput = { at: "main", current: "GP", fn: "EQS", main: 1, mainFn: "GP", chartTab: 1 };

describe("where a function opens in the GUI shell", () => {
  it("opens every other screen in the drawer, so the chart stays", () => {
    expect(route(base)).toBe("drawer");
  });
  it("changes the chart itself in place", () => {
    expect(route({ ...base, fn: "GP" })).toBe("stay");
  });
  it("fills a new empty tab with whatever is asked for", () => {
    for (const fn of ["EQS", "DES", "BT"]) expect(route({ ...base, current: undefined, fn })).toBe("stay");
  });
  it("a full-page tab navigates inside itself", () => {
    expect(route({ ...base, current: "EQS", fn: "DES" })).toBe("stay");
  });
  it("from the drawer: a screen replaces the drawer, a chart goes to the main area", () => {
    expect(route({ ...base, at: "drawer", current: "EQS", fn: "DES" })).toBe("stay");
    expect(route({ ...base, at: "drawer", current: "EQS", fn: "GP" })).toBe(1);
  });
  it("from the drawer over a page that is no chart, the chart opens in a tab that has one", () => {
    expect(route({ ...base, at: "drawer", current: "EQS", fn: "GP", main: 2, mainFn: "WEI", chartTab: 3 })).toBe(3);
  });
  it("the backtest and the paper account open in the bottom panel, from anywhere", () => {
    for (const fn of ["BT", "ORD"]) {
      expect(route({ ...base, fn })).toBe("dock");
      expect(route({ ...base, current: "DES", fn })).toBe("dock");
      expect(route({ ...base, at: "drawer", current: "EQS", fn })).toBe("dock");
      expect(route({ ...base, at: "dock", current: "BT", fn })).toBe("stay");
    }
    expect(route({ ...base, at: "dock", current: "BT", fn: "IMPORT" })).toBe("drawer");
  });
  it("a company's page opens in its own tab, and its chart button goes back to the chart's tab", () => {
    expect(route({ ...base, fn: "FA" })).toBe("page");
    expect(route({ ...base, fn: "CN" })).toBe("drawer"); // news on its own is news
    expect(route({ ...base, current: "FA", fn: "GP", main: 2, mainFn: "FA", chartTab: 1 })).toBe(1);
    expect(route({ ...base, current: "FA", fn: "GP", main: 2, mainFn: "FA", chartTab: undefined })).toBe("stay");
  });
});

describe("symbol pages", () => {
  it("every tab is a function of one security, and none is there twice", () => {
    const fns = PAGE.flatMap((g) => g.tabs.map((t) => t.fn));
    for (const fn of fns) expect(FUNCTIONS.get(fn)?.needsSecurity, fn).toBe(true);
    expect(new Set(fns).size).toBe(fns.length);
  });
  it("shows only the groups that make sense for the symbol", () => {
    const names = (s: string, now?: string) => partsFor(s, pageGroup(now)).map((g) => g.name);
    for (const s of ["AAPL", "TCS.NS", "BRK-B", "0700.HK", "M&M.NS"]) expect(names(s), s).toEqual(PAGE.map((g) => g.name));
    expect(names("^NSEI")).toEqual(["News", "Options", "Seasonals", "Price history"]);
    for (const s of ["BTC-USD", "EURUSD=X", "CL=F", "AAPL/MSFT"]) expect(names(s), s).toEqual(["News", "Seasonals", "Price history"]);
    expect(names("CL=F", "FA")).toContain("Financials"); // the group on show keeps its tab
  });
  it("links Indian shares, and only those, to Screener.in", () => {
    expect(screenerIn("TCS.NS")).toBe("https://www.screener.in/company/TCS/");
    expect(screenerIn("M&M.NS")).toBe("https://www.screener.in/company/M%26M/");
    for (const s of ["AAPL", "^NSEI", "TCS.L", "BTC-USD"]) expect(screenerIn(s), s).toBeNull();
  });
  it("company news is part of the page only when reached from it", () => {
    expect(onPage(["DES"])).toBe(true);
    expect(onPage(["EQS", "DES", "CN", "EVTS"])).toBe(true);
    expect(onPage(["N", "CN"])).toBe(false);
    expect(onPage(["CN"])).toBe(false);
    expect(onPage(["DES", "EQS"])).toBe(false);
    expect(onPage(["DES", "OMON"])).toBe(true);
    expect(onPage(["OMON"])).toBe(false);
  });
});
