/**
 * What a screen can be asked, as a small form (pure data and text; asks.test.ts). A typed command says it all in one line ("FXFA EURUSD 1M");
 * in this shell nobody has to know that line, so the drawer and the tabs show these fields above the screen, filled in with what it shows now.
 */
export interface AskField {
  label: string;
  /** Written in front of the value: "K=", "IVR>", "LIST:". Without one the value is a plain word of the command, in the order of the fields. */
  key?: string;
  /** Added to the field before it with this text between them (STRAT=BULLCALL,270,290). */
  glue?: string;
  /** Ready answers: [what one reads, what is typed]. */
  picks?: [string, string][];
  /** Only the ready answers are possible: a drop-down list. Choosing one shows it at once. */
  only?: boolean;
  /** Which of them the screen uses when the command says nothing. */
  def?: string;
  /** Words that name another tab of the same function and are no answer. */
  skip?: string[];
  /** Offers the names of the reader's own portfolios or watchlists. */
  from?: "portfolios" | "watchlists";
  /** Grey example in the empty field; for a drop-down list, what it shows when nothing is chosen. */
  hint?: string;
  needed?: boolean;
  wide?: boolean;
  /** The value goes between quotes (words with spaces in them) unless it is a number. */
  quote?: boolean;
  /** Names typed with spaces or commas, written with commas. */
  commas?: boolean;
}
export interface Ask {
  fields: AskField[];
  /** Words between the function and the fields ("THESIS ADD ..."). */
  verb?: string;
  /** The button; "Show" when left out. */
  go?: string;
  /** Without an answer this screen has nothing to show but how to type the command, so only the form is there. */
  idle?: boolean;
}

const PAIRS: [string, string][] = [["Bitcoin", "BTCUSDT"], ["Ether", "ETHUSDT"], ["Solana", "SOLUSDT"], ["XRP", "XRPUSDT"]];
const COINS: [string, string][] = [["Bitcoin", "BTC"], ["Ether", "ETH"], ["Solana", "SOL"]];
const INDICES: [string, string][] = [["S&P 500", "SPX"], ["Nasdaq-100", "NDX"], ["Dow Jones", "DJI"], ["Russell 2000", "RUT"]];
const INDIA: [string, string][] = [["Nifty 50", "NIFTY50"]];
const FUTURES: [string, string][] = [["Crude oil", "CL"], ["Natural gas", "NG"], ["Gold", "GC"], ["Silver", "SI"], ["Copper", "HG"], ["S&P 500", "ES"], ["10-year note", "ZN"], ["Corn", "ZC"]];
const PAIRS_FX: [string, string][] = [["EUR/USD", "EURUSD"], ["USD/JPY", "USDJPY"], ["GBP/USD", "GBPUSD"], ["USD/INR", "USDINR"]];
const RANGES: [string, string][] = [["1 year", "1Y"], ["2 years", "2Y"], ["5 years", "5Y"], ["10 years", "10Y"], ["20 years", "20Y"], ["All", "MAX"]];
const PAIR: Ask = { fields: [{ label: "Pair", picks: PAIRS, hint: "BTCUSDT" }] };
const PORTFOLIO: AskField = { label: "Portfolio", from: "portfolios", hint: "Name of a portfolio" };
const DATES: AskField[] = [{ label: "From", key: "FROM=", hint: "2024-01-01" }, { label: "To", key: "TO=", hint: "2024-12-31" }];
const need = (f: AskField): AskField => ({ ...f, needed: true });

export const ASKS: Readonly<Record<string, Ask>> = {
  // Screeners
  SCAN: { fields: [{ label: "List", needed: true, from: "watchlists", picks: [...INDICES, ...INDIA], hint: "SPX" }, { label: "Rule", needed: true, wide: true, hint: "RSI14<30", picks: [["Oversold", "RSI14<30"], ["Above the 200-day average", "PX>SMA200"]] }] },
  OSCAN: { idle: true, fields: [{ label: "List", needed: true, from: "watchlists", picks: INDICES, hint: "WL:MAIN" }, { label: "IV rank over", key: "IVR>", hint: "50" }, { label: "Expected move over, %", key: "EM>", hint: "5" }] },
  SECF: { idle: true, go: "Search", fields: [{ label: "Name, ticker or identifier", needed: true, wide: true, hint: "Reliance, AAPL, US0378331005" }] },
  // Options
  OSA: { idle: true, fields: [{ label: "Strategy", key: "STRAT=", only: true, needed: true, picks: [["Bull call spread", "BULLCALL"], ["Bear put spread", "BEARPUT"], ["Straddle", "STRADDLE"], ["Strangle", "STRANGLE"], ["Iron condor", "CONDOR"]] }, { label: "Strikes, lowest first", glue: ",", needed: true, commas: true, hint: "340, 360" }, { label: "Expiry", key: "EXP=", hint: "Nearest" }] },
  OV: { fields: [{ label: "Type", key: "TYPE=", only: true, needed: true, picks: [["Call", "C"], ["Put", "P"]] }, need({ label: "Strike", key: "K=", hint: "350" }), need({ label: "Expiry", key: "EXP=", hint: "2027-01-15" }), { label: "Volatility, %", key: "IV=", hint: "25" }, { label: "Interest rate, %", key: "R=", hint: "4" }, { label: "Dividend yield, %", key: "Q=", hint: "0" }] },
  OREC: { go: "Record", fields: [{ label: "Watchlist to record", needed: true, from: "watchlists", picks: [["Stop recording", "OFF"]] }] },
  PGRK: { idle: true, fields: [need(PORTFOLIO)] },
  // Portfolio
  RISK: { fields: [PORTFOLIO, { label: "Compare with", key: "BENCH=", hint: "SPY" }] },
  OPT: { fields: [PORTFOLIO, { label: "Method", key: "METHOD=", only: true, def: "RP", picks: [["Equal risk", "RP"], ["Equal volatility", "EQVOL"], ["Best return for the risk", "MV"], ["Most spread out", "MAXDIV"], ["By groups", "HRP"]] }, { label: "Most in one holding", key: "CAP=", hint: "0.25" }] },
  ATTR: { fields: [PORTFOLIO, { label: "Compare with", key: "BENCH=", hint: "SPY" }] },
  // Markets
  MRR: { idle: true, fields: [{ label: "Index or list", needed: true, from: "watchlists", picks: [...INDICES, ...INDIA], hint: "SPX" }, { label: "Period", only: true, def: "1D", picks: [["1 day", "1D"], ["1 week", "1W"], ["1 month", "1M"], ["3 months", "3M"], ["This year", "YTD"], ["1 year", "1Y"]] }] },
  MEMB: { idle: true, fields: [{ label: "Index or fund", needed: true, picks: INDICES, hint: "SPX or an ETF" }] },
  IMAP: { fields: [{ label: "Grouped by", only: true, hint: "Sector", picks: [["Industry", "INDUSTRY"], ["Country", "COUNTRY"], ["Crypto", "CRYPTO"], ["Funds", "ETF"]] }] },
  Q: { fields: [{ label: "Tickers", needed: true, wide: true, hint: "AAPL MSFT RELIANCE.NS" }] },
  MF: { fields: [{ label: "Fund name", needed: true, wide: true, hint: "Parag Parikh" }] },
  // Crypto and order flow
  FUND: { fields: [{ label: "Coin", picks: COINS, hint: "All" }] },
  LIQ: { fields: [{ label: "Coin", picks: COINS, hint: "BTC" }] },
  STBL: { fields: [{ label: "Chain", hint: "All", picks: [["Ethereum", "ETHEREUM"], ["Tron", "TRON"], ["Solana", "SOLANA"]] }] },
  DEFI: { fields: [{ label: "Chain or project", hint: "All", picks: [["Ethereum", "ETHEREUM"], ["Solana", "SOLANA"], ["Base", "BASE"]] }] },
  ADDR: { fields: [{ label: "Address", needed: true, wide: true, hint: "0x…" }, { label: "Network", only: true, def: "ETH", picks: [["Ethereum", "ETH"], ["Arbitrum", "ARB"], ["Optimism", "OP"], ["Base", "BASE"], ["Polygon", "POLY"], ["BNB Chain", "BSC"]] }] },
  CDEP: PAIR,
  DOM: PAIR,
  LIQH: PAIR,
  TAS: PAIR,
  BIGT: { fields: [...PAIR.fields, { label: "Smallest trade, US$", key: "USD=", hint: "100000" }] },
  FOOT: { fields: [...PAIR.fields, { label: "Candle", only: true, def: "1M", picks: [["1 minute", "1M"], ["5 minutes", "5M"], ["15 minutes", "15M"], ["1 hour", "1H"]] }] },
  TPO: { idle: true, fields: [{ label: "Symbol", needed: true, picks: PAIRS, hint: "AAPL" }, { label: "Days", hint: "5" }] },
  REC: { go: "Record", fields: [{ label: "Pair or Indian stock", needed: true, picks: PAIRS, hint: "BTCUSDT" }, { label: "Recording", only: true, needed: true, picks: [["On", "ON"], ["Off", "OFF"]] }] },
  // Currencies, commodities
  FXFA: { idle: true, fields: [{ label: "Pair", needed: true, picks: PAIRS_FX, hint: "EURUSD" }] },
  CT: { idle: true, fields: [{ label: "Futures", needed: true, picks: FUTURES, hint: "CL" }] },
  CTM: { fields: [{ label: "Futures", picks: FUTURES, hint: "CL" }] },
  COT: { idle: true, fields: [{ label: "Futures", needed: true, wide: true, picks: FUTURES, hint: "CL, or a part of the market's name" }] },
  WETR: { fields: [{ label: "Place", hint: "Demand cities" }] },
  // Bonds
  RATES: { fields: [{ label: "Country", only: true, hint: "United States", picks: [["Euro area", "EUR"], ["United Kingdom", "GBP"], ["Canada", "CAD"], ["Japan", "JPY"], ["Spreads", "SPRD"], ["US auctions", "AUCT"]] }] },
  TSYS: { fields: [{ label: "Kind", only: true, hint: "All", picks: [["Bills", "BILL"], ["Notes", "NOTE"], ["Bonds", "BOND"], ["Inflation-linked", "TIPS"], ["Floating rate", "FRN"]] }] },
  YAS: { go: "Calculate", fields: [need({ label: "Coupon, %", key: "CPN=", hint: "4.5" }), need({ label: "Matures", key: "MAT=", hint: "2035-05-15" }), { label: "Price", key: "PX=", hint: "98.5" }, { label: "or yield, %", key: "YLD=", hint: "4.7" }] },
  SWPM: { go: "Calculate", fields: [need({ label: "Amount", key: "N=", hint: "1000000" }), need({ label: "Fixed rate, %", key: "FIXED=", hint: "4" }), need({ label: "Years", key: "TENOR=", hint: "5" }), { label: "Side", key: "DIR=", only: true, needed: true, picks: [["I pay fixed", "PAY"], ["I receive fixed", "REC"]] }] },
  CDSW: { go: "Calculate", fields: [need({ label: "Spread, bp", key: "SPREAD=", hint: "120" }), need({ label: "Recovery, %", key: "REC=", hint: "40" }), need({ label: "Years", key: "TENOR=", hint: "5" }), need({ label: "Risk-free rate, %", key: "RF=", hint: "4" }), need({ label: "Coupon, bp", key: "COUPON=", hint: "100" }), need({ label: "Amount", key: "N=", hint: "1000000" })] },
  // Economy
  USMAC: { fields: [{ label: "Figures of", only: true, hint: "Jobs and prices", picks: [["Economy (BEA)", "BEA"], ["Shops and trade (Census)", "CENSUS"]] }] },
  BTMM: { fields: [{ label: "Country", only: true, hint: "United States", picks: [["India", "IN"], ["United Kingdom", "UK"], ["Euro area", "EA"], ["Japan", "JP"]] }] },
  ECST: { idle: true, fields: [{ label: "Country", needed: true, picks: [["United States", "USA"], ["India", "IND"], ["China", "CHN"], ["Germany", "DEU"], ["Japan", "JPN"], ["United Kingdom", "GBR"]], hint: "IND" }, { label: "Figure", only: true, needed: true, picks: [["Economic growth", "GDPG"], ["Size of the economy", "GDP"], ["GDP per person", "GDPPC"], ["Inflation", "CPI"], ["Unemployment", "UNEMP"], ["Population", "POP"], ["Government debt", "DEBT"], ["Current account", "CA"], ["Trade", "TRADE"]] }] },
  TRADE: { idle: true, fields: [{ label: "Country", needed: true, hint: "IND" }, { label: "Trades with", needed: true, picks: [["The whole world", "WORLD"]], hint: "USA" }, { label: "Product (HS code)", hint: "TOTAL" }] },
  FRED: { idle: true, fields: [{ label: "Series", needed: true, hint: "UNRATE", picks: [["US unemployment", "UNRATE"], ["US consumer prices", "CPIAUCSL"], ["US 10-year yield", "DGS10"], ["Fed funds rate", "FEDFUNDS"], ["US GDP", "GDP"]] }, { label: "Range", only: true, def: "5Y", picks: RANGES }] },
  DBSRCH: { idle: true, go: "Search", fields: [{ label: "Words", needed: true, wide: true, hint: "France inflation" }] },
  PRED: { go: "Search", fields: [{ label: "Words", wide: true, hint: "Fed, election, oil" }] },
  // Maps
  PORTS: { fields: [{ label: "Port or country", hint: "All" }] },
  AIS: { fields: [{ label: "Sea route", only: true, hint: "Suez", picks: [["Panama", "PANAMA"], ["Hormuz", "HORMUZ"], ["Malacca", "MALACCA"], ["Bab el-Mandeb", "BABEL"], ["Bosphorus", "BOSPHORUS"], ["Gibraltar", "GIBRALTAR"], ["Dover", "DOVER"]] }] },
  FLT: { fields: [{ label: "City", only: true, hint: "London", picks: [["New York", "NYC"], ["Dubai", "DUBAI"], ["Singapore", "SINGAPORE"], ["Mumbai", "MUMBAI"], ["Bengaluru", "BENGALURU"], ["Frankfurt", "FRANKFURT"]] }] },
  // News, AI
  N: { go: "Search", fields: [{ label: "Search the news", needed: true, wide: true, skip: ["TOP", "TRENDS"], hint: "oil, TCS, interest rates" }] },
  AI: { go: "Ask", fields: [{ label: "Your question", needed: true, wide: true, hint: "How did Apple's margins change over five years?", picks: [["What moved the market today?", "What moved the market today?"], ["Is Apple expensive against its past?", "Is Apple expensive against its own past?"], ["What are the risks in Tesla's last annual report?", "What are the risks in Tesla's last annual report?"]] }] },
  THESIS: { verb: "ADD", go: "Add", fields: [{ label: "Ticker", needed: true, hint: "AAPL" }, { label: "Why I own it, or would", needed: true, wide: true }] },
  RES: { go: "Search", fields: [{ label: "Words", wide: true, hint: "inflation" }] },
  // Filings and public records
  FTS: { idle: true, go: "Search", fields: [{ label: "Words", needed: true, wide: true, quote: true, hint: "going concern" }, { label: "Form", key: "FORM=", hint: "10-K" }, ...DATES] },
  MA: { fields: [{ label: "Company", hint: "All" }, ...DATES] },
  MGR: { idle: true, fields: [{ label: "Fund manager", needed: true, hint: "Name or CIK number", picks: [["Berkshire", "BERKSHIRE"], ["Bridgewater", "BRIDGEWATER"], ["Renaissance", "RENAISSANCE"], ["Citadel", "CITADEL"], ["Scion", "SCION"], ["Pershing", "PERSHING"]] }] },
  BIO: { idle: true, go: "Search", fields: [{ label: "Insider's name or CIK number", needed: true, wide: true, quote: true, hint: "Cook Timothy D" }, ...DATES] },
  FRM: { idle: true, fields: [{ label: "Figure", needed: true, hint: "NetIncomeLoss", picks: [["Net income", "NetIncomeLoss"], ["Total assets", "Assets"], ["Shareholders' equity", "StockholdersEquity"], ["Operating income", "OperatingIncomeLoss"]] }, { label: "Period", hint: "CY2024" }] },
  FEDREG: { go: "Search", fields: [{ label: "Words", wide: true, hint: "tariff" }] },
  CONGRESS: { go: "Search", fields: [{ label: "Words", wide: true, hint: "crypto" }] },
  USASP: { go: "Search", fields: [{ label: "Company or words", wide: true, hint: "Lockheed" }] },
  FEC: { idle: true, go: "Search", fields: [{ label: "Candidate or committee", needed: true, wide: true }] },
  UKCO: { idle: true, go: "Search", fields: [{ label: "Company name or number", needed: true, wide: true, hint: "Tesco" }] },
  ESG: { idle: true, fields: [{ label: "Company", needed: true, hint: "XOM" }, { label: "Year", key: "YEAR=", hint: "2023" }] },
  ETS: { idle: true, fields: [{ label: "Company", needed: true, hint: "SHEL" }, { label: "Year", key: "YEAR=", hint: "2024" }] },
  // Statistics, data
  CORR: { idle: true, fields: [{ label: "Tickers, two or more", needed: true, wide: true, hint: "SPY QQQ GLD TLT" }] },
  REGIME: { idle: true, fields: [{ label: "Tickers, two or more", key: "LIST:", needed: true, wide: true, commas: true, hint: "SPY QQQ GLD TLT" }] },
  TRA: { idle: true, fields: [{ label: "Tickers", needed: true, wide: true, commas: true, hint: "AAPL MSFT" }] },
  BETA: { idle: true, fields: [{ label: "Ticker", needed: true, hint: "AAPL" }] },
  FACT: { idle: true, fields: [{ label: "Ticker or portfolio", needed: true, hint: "AAPL", from: "portfolios" }] },
  QL: { idle: true, go: "Calculate", fields: [{ label: "Calculator", only: true, needed: true, picks: [["Volatility forecast (GARCH)", "GARCH"], ["Pull back to the average (OU)", "OU"], ["Do two prices move together (cointegration)", "COINT"], ["Hedge ratio", "HEDGE"], ["Tail dependence (copula)", "COPULA"], ["Spread from prices (Roll)", "ROLL"], ["Price impact (Amihud)", "AMIHUD"], ["Price impact (Kyle)", "KYLE"], ["Informed trading (VPIN)", "VPIN"], ["Event study", "EVENT"], ["Is a Sharpe ratio luck (DSR)", "DSR"], ["Trend or not (ADF)", "ADF"], ["Value at risk", "HVAR"]] }, { label: "Tickers and options", needed: true, wide: true, hint: "AAPL, or AAPL MSFT for a pair" }] },
  QRY: { idle: true, fields: [{ label: "Query", needed: true, wide: true, hint: "last, pe FOR SPX WHERE pe<15 SORT pe ASC", picks: [["Cheap S&P 500 stocks", "last, pe FOR SPX WHERE pe<15 SORT pe ASC"], ["Apple against the 10-year yield", "close FOR AAPL,FRED:DGS10 DATES -1Y..0 FREQ M"]] }] },
  IMPORT: { go: "Import", fields: [{ label: "Name for the prices", needed: true, hint: "MYFUND" }] },
  // Symbol page
  SEAS: { fields: [{ label: "Average return by", only: true, hint: "Month", picks: [["Day of the week", "WEEKDAY"], ["Day of the month", "DOM"], ["Week of the year", "WOY"]] }] },
  HIST: { fields: [{ label: "Range", only: true, hint: "1 year", picks: [["1 month", "1M"], ["6 months", "6M"], ["5 years", "5Y"], ["All", "MAX"]] }, { label: "One row for each", only: true, hint: "Day", picks: [["Week", "W"], ["Month", "MO"]] }] },
  DCF: { go: "Calculate", fields: [need({ label: "Equity risk premium, %", key: "ERP=", hint: "5.5" }), need({ label: "Growth for good, %", key: "G=", hint: "2.5" }), need({ label: "Exit multiple", key: "EXITX=", hint: "14" }), need({ label: "Growth, %", key: "GROWTH=", hint: "5" }), need({ label: "Other claims", key: "OTHER=", hint: "0" }), { label: "Debt share", key: "BASIS=", only: true, needed: true, picks: [["As today", "CURRENT"], ["Target", "TARGET"]] }, { label: "Cash arrives", key: "CONV=", only: true, needed: true, picks: [["Mid-year", "MID"], ["Year end", "END"]] }, { label: "Final value from", key: "TV=", only: true, needed: true, picks: [["Growth", "PERP"], ["Multiple", "EXIT"]] }] },
  WACC: { go: "Calculate", fields: [need({ label: "Equity risk premium, %", key: "ERP=", hint: "5.5" }), { label: "Debt share", key: "BASIS=", only: true, needed: true, picks: [["As today", "CURRENT"], ["Target", "TARGET"]] }] },
};

/** The command for the values typed, or the label of the first field that still needs one. */
export function askCommand(fn: string, ask: Ask, values: readonly string[]): { run: string } | { missing: string } {
  const words = [fn, ...(ask.verb ? [ask.verb] : [])];
  for (const [i, f] of ask.fields.entries()) {
    let v = (values[i] ?? "").trim().replace(/\s+/g, " ");
    if (!v) {
      if (f.needed) return { missing: f.label };
      continue;
    }
    if (f.commas) v = v.split(/[\s,]+/).filter(Boolean).join(",");
    if (f.quote && !/^\d+$/.test(v)) v = `"${v.replaceAll('"', "")}"`;
    if (f.glue) words[words.length - 1] += f.glue + v;
    else words.push((f.key ?? "") + v);
  }
  return { run: words.join(" ") };
}

/** The other way round: the field values that a view's arguments stand for, so the form shows what is on screen. */
export function askValues(ask: Ask, args: readonly string[]): string[] {
  const rest = [...args];
  if (ask.verb && rest[0]?.toUpperCase() !== ask.verb) return ask.fields.map(() => "");
  if (ask.verb) rest.shift();
  const out = ask.fields.map(() => "");
  // First the fields with a key, wherever they stand; what is left are the plain words in order.
  ask.fields.forEach((f, i) => {
    const at = f.key ? rest.findIndex((a) => a.toUpperCase().startsWith(f.key!)) : -1;
    if (at < 0) return;
    const [first, ...more] = rest.splice(at, 1)[0].slice(f.key!.length).split(",");
    const glued = !!ask.fields[i + 1]?.glue;
    out[i] = glued ? first : [first, ...more].join(f.commas ? " " : ",");
    if (glued) out[i + 1] = more.join(", ");
  });
  // Then the lists, which know their own words; the plain words left go to the open fields in order, and the last of those takes them all.
  ask.fields.forEach((f, i) => {
    const at = f.only && !f.key ? rest.findIndex((a) => f.picks!.some(([, v]) => v === a.toUpperCase())) : -1;
    if (at >= 0) out[i] = rest.splice(at, 1)[0].toUpperCase();
  });
  const open = ask.fields.map((f, i) => (f.key || f.glue || f.only ? -1 : i)).filter((i) => i >= 0);
  open.forEach((i, n) => {
    const text = (n === open.length - 1 ? rest.splice(0) : rest.splice(0, 1)).join(" ").replaceAll('"', "");
    if (!ask.fields[i].skip?.includes(text.toUpperCase())) out[i] = ask.fields[i].commas ? text.replaceAll(",", " ") : text;
  });
  return out;
}
