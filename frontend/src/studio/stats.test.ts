import { describe, expect, it } from "vitest";
import { marketStatus, performance } from "./stats";

const day = (s: string) => Date.parse(`${s}T14:30:00Z`) / 1000;
describe("performance", () => {
  const t = ["2026-06-30", "2026-12-01", "2026-12-24", "2026-12-31"].map(day);
  it("compares with the last close on or before the start, and leaves out spans the history does not reach", () => {
    const got = Object.fromEntries(performance(t, [50, 80, 90, 100], 110, day("2027-01-01")).map((x) => [x.label, Math.round(x.pct * 100) / 100]));
    expect(got).toEqual({ "1 week": 22.22, "1 month": 37.5, "3 months": 120, "6 months": 120, "Year to date": 10 });
  });
  it("skips a day without a close and answers nothing without a price", () => {
    expect(performance(t, [50, 80, null, 100], 110, day("2027-01-01"))[0]).toEqual({ label: "1 week", pct: expect.closeTo(37.5) });
    expect(performance(t, [50, 80, 90, 100], null, day("2027-01-01"))).toEqual([]);
  });
});
describe("marketStatus", () => {
  const s: [number, number] = [Date.parse("2026-12-31T14:30:00Z") / 1000, Date.parse("2026-12-31T21:00:00Z") / 1000];
  const at = (iso: string) => marketStatus(s, "America/New_York", Date.parse(iso) / 1000);
  it("is open only inside the session, in the exchange's time", () => {
    expect(at("2026-12-31T18:00:00Z")).toEqual({ open: true, text: "Market open, closes 16:00" });
    expect(at("2026-12-31T12:00:00Z")).toEqual({ open: false, text: "Market closed, opens 31 Dec 09:30" });
    expect(at("2027-01-01T15:00:00Z")).toEqual({ open: false, text: "Market closed since 31 Dec 16:00" }); // New Year's Day, a holiday
  });
  it("says nothing when the source gives no hours", () => expect(marketStatus(null, "UTC", 0)).toBeNull());
  it("knows a market that never closes", () => expect(marketStatus([0, 86340], "UTC", 100)?.text).toBe("Trades all day"));
});
