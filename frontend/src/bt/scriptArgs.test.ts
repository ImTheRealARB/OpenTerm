/** Phase 25 part 2: `BT ... SCRIPT=NAME(...)` (a strategy script in the rule position). */
import { describe, expect, it } from "vitest";
import { isBtRun, parseBtArgs, runSource } from "./ruleParse";

describe("BT SCRIPT= (Phase 25 part 2)", () => {
  it("takes a script with its raw inputs in the rule position", () => {
    const a = parseBtArgs(["AAPL,MSFT", "SCRIPT=cross(10,30)", "1D", "10Y", "FEES=2", "STOP=5"]);
    expect(isBtRun(a)).toBe(true);
    if (!isBtRun(a)) return;
    expect(a.script).toEqual({ name: "CROSS", inputs: ["10", "30"] });
    expect(a.symbols).toEqual(["AAPL", "MSFT"]);
    expect([a.fees, a.stop, a.range]).toEqual([2, 5, "10Y"]);
    expect(a.strategy).toBeUndefined();
  });

  it("refuses two scripts, a broken token and SHORT", () => {
    expect(parseBtArgs(["AAPL", "SCRIPT=A,B"])).toMatchObject({ ok: false, error: expect.stringContaining("ONE SCRIPT") });
    expect(parseBtArgs(["AAPL", "SCRIPT=(1)"])).toMatchObject({ ok: false, error: expect.stringContaining("ONE SCRIPT") });
    expect(parseBtArgs(["AAPL", "SCRIPT=X", "SHORT"])).toMatchObject({ ok: false, error: expect.stringContaining("SHORT DOES NOT APPLY") });
  });

  it("names a stored run's source as the user typed it", () => {
    expect(runSource({ rule: null, strategy: null, script: "CROSS", script_args: ["10", "30"] })).toBe("SCRIPT=CROSS(10,30)");
    expect(runSource({ rule: null, strategy: null, script: "CROSS", script_args: [] })).toBe("SCRIPT=CROSS");
    expect(runSource({ rule: "SMA20>SMA50", strategy: null })).toBe("SMA20>SMA50");
    expect(runSource({ rule: null, strategy: "golden" })).toBe("STRATEGY golden");
  });
});
