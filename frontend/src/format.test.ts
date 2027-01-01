import { describe, expect, it } from "vitest";
import { fmtChg, fmtChgShort, fmtPrice, fmtRate, priceOf } from "./format";

describe("price and change formats", () => {
  it("zero prints with two decimals, not six", () => {
    expect(fmtPrice(0)).toBe("0.00");
    expect(fmtChg(0)).toBe("0.00");
    expect(fmtRate(0)).toBe("0.0000");
  });
  it("small prices keep their extra decimals", () => {
    expect(fmtPrice(0.1234)).toBe("0.1234");
    expect(fmtPrice(0.001234)).toBe("0.001234");
  });
  it("a change is printed with the decimals of the price it belongs to", () => {
    expect(fmtChg(0.33, 187.2)).toBe("+0.33");
    expect(fmtChg(-0.004, 187.2)).toBe("-0.00");
    expect(fmtChg(0.0012, 0.1234)).toBe("+0.0012");
    expect(fmtChg(null, 10)).toBe("—");
  });
  it("a currency pair shows the decimals in which it moves", () => {
    expect(priceOf("EURUSD=X")(1.07421)).toBe("1.0742");
    expect(priceOf("AAPL")(107.421)).toBe("107.42");
    expect(fmtChg(0.0031, 1.0742, "EURUSD=X")).toBe("+0.0031");
  });
  it("without a price the change picks its own decimals", () => {
    expect(fmtChg(0.33)).toBe("+0.3300");
  });
});

describe("fmtChgShort", () => {
  it("drops the decimals only from a thousand up, so a narrow column never cuts the number", () => {
    expect(fmtChgShort(-1597.89, 49336.52)).toBe("-1,598");
    expect(fmtChgShort(1200.4, 49336.52)).toBe("+1,200");
    expect(fmtChgShort(-2.65, 337.33)).toBe(fmtChg(-2.65, 337.33));
    expect(fmtChgShort(null)).toBe(fmtChg(null));
  });
});
