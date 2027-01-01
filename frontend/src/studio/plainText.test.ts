import { expect, it } from "vitest";
import { plainText } from "./plainText";

it("writes the small text of a screen as sentences", () => {
  const pairs: [string, string][] = [
    ["CRYPTO · PRICES IN USD · 50 COINS · COINGECKO · STALE 8M", "Crypto · Prices in USD · 50 coins · CoinGecko · Stale 8m"],
    ["UP/DOWN = ANALYSTS WHO RAISED/LOWERED THE CURRENT-PERIOD EPS ESTIMATE IN THE WINDOW", "Up/down = analysts who raised/lowered the current-period EPS estimate in the window"],
    ["LAST TRADE: 3 BUSINESS DAYS BEFORE THE 25TH", "Last trade: 3 business days before the 25th"],
    ["HISTORICAL SIMULATION, NOT A FORECAST · FEES 10 BPS", "HISTORICAL SIMULATION, NOT A FORECAST · Fees 10 BPS"],
    ["ANSWER UNGROUNDED", "Answer UNGROUNDED"],
    ["BANK OF ENGLAND, NEW YORK MERCANTILE EXCHANGE", "Bank of England, New York mercantile exchange"],
    ["KEY REQUIRED: set EIA_API_KEY in APIKEYS", "Key required: set EIA_API_KEY in APIKEYS"],
    ["YAHOO_RESEARCH · NASDAQ_SCREENER DOWN, VIA FALLBACK", "Yahoo research · Nasdaq screener down, via fallback"],
    ["SEC XBRL FRAMES", "SEC XBRL frames"],
    ["R_BASE = FIRST CURRENCY", "R_BASE = first currency"],
  ];
  for (const [from, to] of pairs) expect(plainText(from)).toBe(to);
  expect(plainText("1M +4 · 1D 0 · AGE 2S")).toBe("1M +4 · 1D 0 · Age 2s"); // one month stays 1M, two seconds do not
});

it("leaves commands, tickers and text that is plain already", () => {
  expect(plainText("DCF AAPL ERP=5.5 TV=PERP")).toBe("DCF AAPL ERP=5.5 TV=PERP");
  expect(plainText("EQS RELIANCE RISING", true, new Set(["RELIANCE"]))).toBe("EQS RELIANCE rising");
  for (const t of ["yahoo · price only, dividends not added", "Apple Inc.: three year forecast", "", " "]) expect(plainText(t)).toBe(t);
});

it("does not change a text it has written, and a part in mid-sentence gets no capital", () => {
  const once = plainText("TYPE A NAME, A TICKER OR AN IDENTIFIER. EXAMPLES FOLLOW");
  expect(once).toBe("Type a name, a ticker or an identifier. Examples follow");
  expect(plainText(once)).toBe(once);
  expect(plainText(" SHOWN OF ", false)).toBe(" shown of ");
});
