import { describe, expect, it } from "vitest";
import { CHART_TYPES } from "../chart/chartTypes";
import { INTERVAL_CHOICES } from "../functions/gpArgs";
import { calm, canPaperTrade, intervalLabel, sentence, TYPE_GROUPS, utcOffset } from "./labels";

describe("GUI shell bars", () => {
  it("the chart type menu holds every type once", () => {
    expect(TYPE_GROUPS.flat().sort()).toEqual([...CHART_TYPES].sort());
  });
  it("shows a different short label for every candle length", () => {
    const labels = INTERVAL_CHOICES.filter(([, id]) => id).map(([, id]) => intervalLabel(id));
    expect(new Set(labels).size).toBe(labels.length);
  });
  it("writes the time zone the way people read it", () => {
    expect([utcOffset(-330), utcOffset(0), utcOffset(300), utcOffset(210)]).toEqual(["UTC+5:30", "UTC", "UTC-5", "UTC-3:30"]);
  });
  it("turns a capitals constant into sentences", () => {
    expect(sentence("DATA DELAYED. NOT ADVICE.")).toBe("Data delayed. Not advice.");
  });
  it("writes a server's capitals in sentence case, and keeps names and symbols", () => {
    expect(calm("AAPL IS NOT ON THE ALLOWLIST", "AAPL")).toBe("AAPL is not on the allowlist");
    expect(calm("KEY REQUIRED: SET ALPACA_KEY_ID IN APIKEYS")).toBe("Key required: Set ALPACA_KEY_ID in API keys");
    expect(calm("Already written for reading: AAPL")).toBe("Already written for reading: AAPL");
  });
  it("offers paper orders only for what the paper account can trade", () => {
    expect(["AAPL", "BRK.B", "BF-B"].map((s) => canPaperTrade(s, "USD"))).toEqual([true, true, true]);
    expect([canPaperTrade("RELIANCE.NS", "INR"), canPaperTrade("BTC-USD", "USD"), canPaperTrade("^GSPC", "USD"), canPaperTrade("AAPL", null)]).toEqual([false, false, false, false]);
  });
});
