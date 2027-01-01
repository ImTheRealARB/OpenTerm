import { describe, expect, it } from "vitest";
import { fallbackText, plainFallback, rowsFallbackText } from "./fallbackText";

describe("fallbackText", () => {
  it("says the reason when the backend gave one", () => {
    expect(fallbackText(["kite"], { kite: "KITE LOGIN EXPIRED: run KITE LOGIN" })).toBe("KITE LOGIN EXPIRED: RUN KITE LOGIN, VIA FALLBACK");
  });
  it("keeps the generic text for sources without a reason", () => {
    expect(fallbackText(["yahoo", "nasdaq"])).toBe("YAHOO,NASDAQ DOWN, VIA FALLBACK");
  });
  it("mixes both", () => {
    expect(fallbackText(["kite", "yahoo"], { kite: "KITE LOGIN EXPIRED" })).toBe("KITE LOGIN EXPIRED, VIA FALLBACK · YAHOO DOWN, VIA FALLBACK");
  });
  it("is empty for no fallback", () => {
    expect(fallbackText([])).toBe("");
  });
  it("is a sentence in GUI mode, and says when a login helps", () => {
    expect(plainFallback(["kite"], { kite: "KITE LOGIN EXPIRED: run KITE LOGIN" }, "yahoo")).toEqual({ text: "Kite login expired. Prices are from Yahoo.", login: true });
    expect(plainFallback(["kite"], { kite: "KITE LOGGED OUT: run KITE LOGIN" }, "yahoo")).toEqual({ text: "Kite logged out. Prices are from Yahoo.", login: true });
    expect(plainFallback(["kite_cli"], { kite_cli: "KITE CLI NOT SIGNED IN: run kite auth login in a terminal" }, "yahoo")).toEqual({ text: "You are not signed in to Kite. Prices are from Yahoo.", login: true });
    expect(plainFallback(["kite_cli"], { kite_cli: "KITE CLI LOGIN EXPIRED: run kite auth login in a terminal" }, "yahoo")).toEqual({ text: "Kite login expired. Prices are from Yahoo.", login: true });
    expect(plainFallback(["yahoo"], undefined, "nasdaq")).toEqual({ text: "Yahoo did not answer. Prices are from Nasdaq.", login: false });
    expect(plainFallback([], undefined, "yahoo")).toBeNull();
  });
  it("merges the rows of a quote table into one line", () => {
    const rows = [
      { fallbackFrom: ["kite"], fallbackNotes: { kite: "KITE LOGIN EXPIRED: run KITE LOGIN" } },
      { fallbackFrom: ["kite"], fallbackNotes: { kite: "KITE LOGIN EXPIRED: run KITE LOGIN" } },
      {},
    ];
    expect(rowsFallbackText(rows)).toBe("KITE LOGIN EXPIRED: RUN KITE LOGIN, VIA FALLBACK");
    expect(rowsFallbackText([{}, {}])).toBe("");
  });
});
