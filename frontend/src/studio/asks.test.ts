import { describe, expect, it } from "vitest";
import { FUNCTIONS } from "../functions/registry";
import { askCommand, ASKS, askValues } from "./asks";
import { SCREENS } from "./families";

const cmd = (fn: string, ...values: string[]) => askCommand(fn, ASKS[fn], values);
const vals = (command: string) => {
  const [fn, ...args] = command.split(" ");
  return askValues(ASKS[fn], args);
};

describe("the form above a screen", () => {
  it("belongs to a function that exists, and never sends a word its own list does not hold", () => {
    for (const [fn, ask] of Object.entries(ASKS)) {
      expect([fn, FUNCTIONS.has(fn)]).toEqual([fn, true]);
      expect(new Set(ask.fields.map((f) => f.label)).size).toBe(ask.fields.length);
      ask.fields.forEach((f, i) => {
        if (f.only) expect([fn, f.label, !!f.picks?.length]).toEqual([fn, f.label, true]);
        if (f.def) expect([fn, f.picks!.some(([, v]) => v === f.def)]).toEqual([fn, true]);
        if (f.glue) expect([fn, !!ask.fields[i - 1]?.needed]).toEqual([fn, true]); // it is added to the word before it
      });
    }
  });
  it("shows for every screen a tab opens with a choice made for the reader, and reads that choice back", () => {
    for (const run of SCREENS.map((s) => s.run)) {
      const [fn, ...args] = run.split(" ");
      if (!args.length || ["N", "WEI", "FORM"].includes(fn)) continue; // tabs of their own, not an answer to a question
      expect([run, !!ASKS[fn]]).toEqual([run, true]);
      expect([run, askCommand(fn, ASKS[fn], vals(run))]).toEqual([run, { run }]);
    }
  });
  it("is there for each screen whose command cannot do without an answer", () => {
    // A schema that starts with <SOMETHING> or KEY= says so. A security is not asked for: the chart has one.
    const must = SCREENS.map((s) => s.run.split(" ")[0]).filter((fn) => /^(<|[A-Z]+=|SYM)/.test(FUNCTIONS.get(fn)!.argsSchema ?? ""));
    // The strategy tester has a form of its own (Tester.tsx).
    expect(must.filter((fn) => !ASKS[fn] && !FUNCTIONS.get(fn)!.needsSecurity)).toEqual(["BT"]);
  });
  it("writes the command one would type", () => {
    expect(cmd("OSA", "BULLCALL", "270, 290", "")).toEqual({ run: "OSA STRAT=BULLCALL,270,290" });
    expect(cmd("FTS", "going  concern", "10-K", "2024-01-01", "")).toEqual({ run: 'FTS "going concern" FORM=10-K FROM=2024-01-01' });
    expect(cmd("BIO", "1214156")).toEqual({ run: "BIO 1214156" }); // a number is not quoted
    expect(cmd("REGIME", "SPY QQQ, GLD")).toEqual({ run: "REGIME LIST:SPY,QQQ,GLD" });
    expect(cmd("THESIS", "AAPL", "services grow")).toEqual({ run: "THESIS ADD AAPL services grow" });
    expect(cmd("YAS", "4.5", "")).toEqual({ missing: "Matures" });
  });
  it("reads a command back into its fields, in any order", () => {
    expect(vals("OSA EXP=2027-01-15 STRAT=CONDOR,1,2,3,4")).toEqual(["CONDOR", "1, 2, 3, 4", "2027-01-15"]);
    expect(vals('FTS FORM=8-K "going concern"')).toEqual(["going concern", "8-K", "", ""]);
    expect(vals("FOOT 5M")).toEqual(["", "5M"]);
    expect(vals("N TRENDS")).toEqual([""]); // a tab, not a search
    expect(vals("CORR SPY QQQ GLD")).toEqual(["SPY QQQ GLD"]);
    expect(vals("THESIS AAPL")).toEqual(["", ""]); // looking at one is not adding one
  });
});
