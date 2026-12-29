import { describe, expect, it } from "vitest";
import { CHART_TYPES } from "../chart/chartTypes";
import { INTERVAL_CHOICES } from "../functions/gpArgs";
import { DECIMALS, THOUSANDS } from "../settings/schema";
import { calm, canPaperTrade, INTERVAL_ROWS, intervalLabel, NUMBER_STYLES, numberStyle, sentence, splitTip, TYPE_GROUPS, utcOffset } from "./labels";

describe("GUI shell bars", () => {
  it("the chart type menu holds every type once", () => {
    expect(TYPE_GROUPS.flat().sort()).toEqual([...CHART_TYPES].sort());
  });
  it("the candle length menu holds every length once", () => {
    expect(INTERVAL_ROWS.flatMap(([, r]) => r.map(([id]) => id)).sort()).toEqual(INTERVAL_CHOICES.map(([, id]) => id).filter(Boolean).sort());
  });
  it("splits a key from a button's tooltip, and leaves other brackets alone", () => {
    expect(splitTip("Undo (Ctrl+Z)")).toEqual({ text: "Undo", keys: "Ctrl+Z" });
    expect(splitTip("Load the data again (F5)")).toEqual({ text: "Load the data again", keys: "F5" });
    expect(splitTip("Rises (in a day)")).toEqual({ text: "Rises (in a day)", keys: "" });
  });
  it("names every number style by what it writes, with two marks that differ", () => {
    for (const n of NUMBER_STYLES) {
      expect(numberStyle(n.format)).toBe(n.id);
      expect(n.format.thousands).not.toBe(n.format.decimal);
      expect([THOUSANDS.includes(n.format.thousands), DECIMALS.includes(n.format.decimal)]).toEqual([true, true]);
    }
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
