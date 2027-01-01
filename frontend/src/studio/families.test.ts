import { describe, expect, it } from "vitest";
import { TWINS } from "../functions/aliases";
import { FUNCTION_LIST, FUNCTIONS } from "../functions/registry";
import { APP_GROUPS, COMMANDS, FAMILIES, familyOf, findScreens, fnOf, SCREENS, tabOf } from "./families";
import { sortSymbols } from "./labels";
import { isPage, PAGE } from "./pages";
import { isChart, isDock } from "./route";

describe("a place for every screen", () => {
  const apps = APP_GROUPS.flatMap((g) => g.apps);
  it("holds each function of the registry once (a new one fails here until it gets a tab)", () => {
    const placed = [...apps.flatMap((a) => [...new Set(a.tabs.map(fnOf))]), ...COMMANDS.map(fnOf)];
    // Company news, events and options are a part of the symbol page and of an app of their own: the only ones with two places.
    const twice = placed.filter((fn, i) => placed.indexOf(fn) !== i);
    expect(twice.sort()).toEqual(["CN", "EMOV", "EVTS", "HIVG", "OMON", "OSA", "OV", "OVDV", "PCR", "SKEW"]);
    expect([...new Set(placed)].sort()).toEqual(FUNCTION_LIST.map((f) => f.code).filter((c) => !TWINS[c]).sort());
  });
  it("opens where its app says: tabs in the drawer, the company's on its page", () => {
    for (const fn of FAMILIES.flatMap((f) => f.tabs.map(fnOf))) expect([fn, isChart(fn), isDock(fn), isPage(fn)]).toEqual([fn, false, false, false]);
    const page = apps.find((a) => a.name === "Company")!;
    expect(page.tabs.map(fnOf)).toEqual(PAGE.flatMap((g) => g.tabs.map((x) => x.fn)));
    expect(isPage("SEC")).toBe(true); // the other code of FIL
  });
  it("asks for a security exactly where the function does, and no tab name is used twice in an app", () => {
    for (const s of SCREENS) expect([s.run, !!s.needsSymbol]).toEqual([s.run, FUNCTIONS.get(fnOf(s))!.needsSecurity]);
    for (const a of FAMILIES) expect(new Set(a.tabs.map((x) => x.label)).size).toBe(a.tabs.length);
    expect(new Set(apps.map((a) => a.name)).size).toBe(apps.length);
    expect(new Set(apps.map((a) => a.icon)).size).toBe(apps.length);
  });
  it("finds a screen by code, name, app or a word of its long title", () => {
    const find = (q: string) => findScreens(q, (fn) => FUNCTIONS.get(fn)?.title ?? "").map((s) => s.run);
    expect(find("cot")[0]).toBe("COT CL");
    expect(find("weather")[0]).toBe("WETR");
    expect(find("Order flow")).toContain("DOM");
    expect(find("13F")).toEqual(["MGR BERKSHIRE"]);
    expect(find("cn").filter((x) => x === "CN")).toHaveLength(1);
    expect(find("zzzz")).toEqual([]);
    expect(find("financials").slice(0, 2)).toEqual(["FA", "GF"]); // a section of the company page finds its screens
    expect(findScreens("app", () => "One mapped and bootstrapped curve")).toEqual([]); // only the start of a word counts
    expect(find("  ")).toEqual([]);
  });
});

describe("drawer tabs", () => {
  it("finds the tab of a view, and none for a news search", () => {
    const news = familyOf("N")!;
    expect(tabOf(news, "N", ["TOP"])?.label).toBe("Top stories");
    expect(tabOf(news, "N", ["TRENDS"])?.label).toBe("Trends");
    expect(tabOf(news, "N", ["OIL"])).toBeUndefined();
    expect(tabOf(news, "N", [], "AAPL")?.label).toBe("This company"); // `AAPL N` is the news of the company
    expect(tabOf(familyOf("ECO")!, "ECO", ["7", "MAJOR"])?.label).toBe("Economic");
    expect(tabOf(familyOf("WEI")!, "WEI", ["FUT"])?.label).toBe("Index futures");
    // A function with one tab keeps it lit whatever it shows.
    expect(tabOf(familyOf("COT")!, "COT", ["GC"])?.run).toBe("COT CL");
    expect(familyOf("GP")).toBeUndefined();
  });
});

describe("watchlist order", () => {
  const v: Record<string, number | null> = { A: 1, B: null, C: 3, D: 1 };
  const value = (s: string) => v[s];
  it("puts symbols without a number last both ways and keeps equal ones in the list's order", () => {
    expect(sortSymbols(["B", "D", "C", "A"], { by: "pct", dir: -1 }, value)).toEqual(["C", "D", "A", "B"]);
    expect(sortSymbols(["B", "D", "C", "A"], { by: "pct", dir: 1 }, value)).toEqual(["D", "A", "C", "B"]);
    expect(sortSymbols(["B", "A"], null, value)).toEqual(["B", "A"]);
  });
});
