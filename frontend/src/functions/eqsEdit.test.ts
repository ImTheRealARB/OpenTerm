import { describe, expect, it } from "vitest";
import { chipForm, chipText, FIELD, fieldsOf, PRESETS, presetOf, sortBy, sortedBy, termValue, toArgs, toMarket, withTerm, without } from "./eqsEdit";
import { compileFilter, parseFilter } from "./eqsFilter";

const f = (s: string) => parseFilter(s.split(" ").filter(Boolean));
const US = { rows: [], sectors: ["Technology"], industries: ["Oil & Gas Production"], countries: ["United States"], market: "US" };

describe("screener buttons edit the filter's text", () => {
  it("writes the filter back as the same filter", () => {
    for (const s of ["SECTOR=TECH MCAP>10B PCT>-2 SORT=-PCT", "MARKET=IN PE<15 RANK<=100 SORT=+NAME", "ENERGY NAME!=TRUST"]) expect(toArgs(f(s)).join(" ")).toBe(s);
  });
  it("adds, changes and removes one condition", () => {
    expect(withTerm(f("MCAP>10B"), "SECTOR=TECH")).toEqual(["MCAP>10B", "SECTOR=TECH"]);
    expect(withTerm(f("MCAP>10B PCT>2"), "MCAP>1B", 0)).toEqual(["MCAP>1B", "PCT>2"]);
    expect(without(f("MCAP>10B PCT>2 SORT=PCT"), 0)).toEqual(["PCT>2", "SORT=-PCT"]);
  });
  it("a market switch drops what the other list has no figures for", () => {
    expect(toMarket(f("MARKET=IN PE<15 ROE>10 SORT=YIELD"), "US")).toEqual(["ROE>10"]);
    expect(toMarket(f("COUNTRY=US MCAP>1B"), "IN")).toEqual(["MARKET=IN", "MCAP>1B"]);
  });
  it("names chips in plain words and opens them in the form", () => {
    expect(f("MCAP>10B SECTOR!=TECH,ENERGY RANK<=100 NAME=APPLE").clauses.map(chipText)).toEqual(["Market cap > 10B", "Sector is not Tech, Energy", "Size rank <= 100", "Name contains apple"]);
    expect(chipForm(f("PCT<-3").clauses[0])).toEqual({ field: "PCT", op: "<", value: "-3" });
  });
  it("an entry of the list, picked in the form, finds itself", () => {
    const c = compileFilter(f(`INDUSTRY=${termValue("Oil & Gas Production")}`), US);
    expect(c.errors).toEqual([]);
    expect(c.terms).toEqual(["INDUSTRY=OIL & GAS PRODUCTION"]);
  });
  it("sorts by a title: biggest first, then turned round; names A to Z first", () => {
    expect(sortedBy(f(""))).toEqual({ title: "MKT CAP", dir: -1 });
    expect(sortBy(f(""), "%CHG")).toEqual(["SORT=-PCT"]);
    expect(sortBy(f("SORT=PCT"), "%CHG")).toEqual(["SORT=+PCT"]);
    expect(sortBy(f(""), "NAME")).toEqual(["SORT=+NAME"]);
    expect(sortBy(f(""), "SECTOR")).toBeNull();
  });
  it("offers only fields the reader knows, and every ready-made screen is read without an error", () => {
    for (const m of ["US", "IN"] as const) for (const x of fieldsOf(m)) expect(f(`${x}=1`).errors, x).toEqual([]);
    expect(Object.keys(FIELD)).toContain("PE");
    for (const p of PRESETS) {
      expect(f(p.args).errors, p.name).toEqual([]);
      expect(presetOf(f(p.args))).toBe(p.name);
    }
    expect(presetOf(f("PRICE<5"))).toBeUndefined();
  });
});
