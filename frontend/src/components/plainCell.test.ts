import { expect, it } from "vitest";
import { cellWords, plainName, setCellWords } from "./plainCell";

it("writes names in normal letters and keeps abbreviations", () => {
  const want: Record<string, string> = {
    "DOW JONES INDU": "Dow Jones Industrial", "S&P 500": "S&P 500", "S&P/TSX COMPOSITE": "S&P/TSX Composite", "HANG SENG": "Hang Seng", "FTSE 100": "FTSE 100",
    "US 10Y YIELD": "US 10Y yield", "NAT GAS": "Nat gas", "USD/INR": "USD/INR", "EURO STOXX 50": "Euro STOXX 50", "ASIA-PACIFIC": "Asia-Pacific", "BANK NIFTY": "Bank Nifty", "CAC 40": "CAC 40",
  };
  for (const [from, to] of Object.entries(want)) expect(plainName(from)).toBe(to);
});

it("changes only columns that hold words", () => {
  expect(cellWords("NOTE", "NOT LOADED")).toBe("NOT LOADED"); // the terminal modes never set the rule
  setCellWords((t) => t.toLowerCase());
  expect(cellWords("NOTE", "NOT LOADED")).toBe("not loaded");
  expect(cellWords("SYMBOL", "ALL")).toBe("ALL");
});
