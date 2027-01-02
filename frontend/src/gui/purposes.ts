/**
 * One plain sentence per function for the GUI help drawer ("what is this panel for?"). Pure data, so vitest can check it.
 * A function without an entry falls back to its registry title (see `purposeOf`), so every panel still gets a sentence.
 */
const PURPOSES: Readonly<Record<string, string>> = {
  DES: "A one-page summary of a company: price, size, valuation numbers and what it does.",
  GP: "A price chart for a stock, index or currency over the time range you pick.",
  Q: "A live table of prices for several securities side by side.",
  WL: "Your saved lists of stocks, with live prices.",
  N: "Recent news headlines, top stories or about one stock.",
  WEI: "How the major stock indices around the world are doing right now.",
  FA: "A company's statements by year or quarter, over 100 ratios, growth, peers, owners and 20 years of history.",
  PORT: "Your positions with their current value and profit or loss.",
  ALRT: "Alerts that tell you when a price or percent move happens.",
  BT: "Tests a trading rule on past prices. A historical simulation, not a forecast.",
  FX: "Prices of the main currency pairs.",
  CMDTY: "Prices of oil, gold and other commodities.",
  EQS: "Filter all US stocks by size, valuation and other numbers.",
  COMP: "A company next to its peers, or next to the companies you name.",
  LIB: "Your own reports and documents: search them, or ask AI about them.",
  MODEL: "What the share could be worth in three years: a low, a middle and a high case.",
  ERN: "Earnings: what companies reported and what is expected next.",
  CAL: "What is coming up for the companies you hold or watch.",
  ECO: "The calendar of economic releases such as jobs and inflation.",
  MOV: "The biggest gainers and losers today, in the US or India.",
  SECT: "Which sectors are rising and falling, today and over the past year.",
  FLOWS: "How much foreign and Indian funds bought and sold today.",
  DEALS: "Very large share trades in India, with the names of buyer and seller.",
  DLV: "How many of the shares traded were kept, not sold again the same day.",
  FIL: "Official company filings: from the SEC, or from NSE for Indian companies.",
  OWN: "Who owns the stock: funds and company insiders.",
  CORR: "How closely a set of stocks move together.",
  APIKEYS: "Where you add optional API keys that unlock more data.",
  SETTINGS: "Look, mode and key bindings for the app.",
  HELP: "The list of every function and how to open it.",
};

/** The one-sentence purpose of a function; `title` (the registry title) is the fallback. */
export function purposeOf(code: string, title: string): string {
  const known = PURPOSES[code];
  if (known) return known;
  const t = title.trim();
  return t.endsWith(".") ? t : `${t}.`;
}

/** The codes with a hand-written sentence (a test checks they are real functions). */
export const PURPOSE_CODES: readonly string[] = Object.keys(PURPOSES);
