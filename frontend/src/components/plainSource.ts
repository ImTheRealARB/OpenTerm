/**
 * GUI mode: where data comes from, by its real name. The server sends the short ids it uses itself ("yahoo_rss", "ecb"), and the terminal
 * modes print them in capitals. plainSource.test.ts checks that every provider of the server has a name here.
 */
const SOURCES: Record<string, string> = {
  agency_ics: "BLS and BEA calendars", aisstream: "AISStream", alpaca: "Alpaca", alphavantage: "Alpha Vantage", amfi: "AMFI", atlfed: "Atlanta Fed", bea: "BEA",
  binance: "Binance", binance_deriv: "Binance futures", binance_klines: "Binance", bing_news: "Bing News", bls: "BLS", boc: "Bank of Canada", boe: "Bank of England", boe_sonia: "Bank of England",
  census: "US Census", cftc: "CFTC", coinbase: "Coinbase", coingecko: "CoinGecko", companies_house: "Companies House", comtrade: "UN Comtrade", congressgov: "Congress.gov",
  courtlistener: "CourtListener", dbnomics: "DBnomics", defillama: "DefiLlama", deribit: "Deribit", ecb: "ECB", ecb_estr: "ECB", eia: "EIA", eonet: "NASA EONET", epa_ghgrp: "EPA",
  etherscan: "Etherscan", eu_ets: "EU ETS", fed_web: "Federal Reserve", federalregister: "Federal Register", finnhub: "Finnhub", finra: "FINRA", fmp: "FMP", fomc: "Federal Reserve",
  frankfurter: "Frankfurter", fred: "FRED", fred_csv: "FRED", fred_oas: "FRED", gdelt: "GDELT", imf_dm: "IMF", kalshi: "Kalshi", kenfrench: "Ken French library", kite: "Kite", kite_cli: "Kite",
  kraken: "Kraken", marketaux: "MarketAux", mfapi: "mfapi.in", mof: "Japan MOF", nager: "Nager.Date", nasdaq: "Nasdaq", nasdaq_earnings: "Nasdaq", nasdaq_research: "Nasdaq",
  nasdaq_screener: "Nasdaq", nasdaq_trader: "Nasdaq Trader", nass: "USDA NASS", nse_archive: "NSE", nse_site: "NSE", nseindices: "NSE Indices", nws: "US Weather Service", nyfed: "New York Fed",
  oecd_eo: "OECD", okx: "OKX", openfec: "OpenFEC", openfigi: "OpenFIGI", openmeteo: "Open-Meteo", opensky: "OpenSky", philfed: "Philadelphia Fed", policy_rates: "Central banks",
  polygon: "Polygon", polymarket: "Polymarket", portwatch: "IMF PortWatch", research_feeds: "Research feeds", rss: "RSS", sec: "SEC", sec_13f: "SEC 13F", sec_filings: "SEC", sec_nport: "SEC N-PORT",
  synthetic: "SYNTHETIC", td_secs: "TreasuryDirect", tradier: "Tradier", tradingview: "TradingView", treasury: "US Treasury", treasurydirect: "TreasuryDirect", twelvedata: "Twelve Data",
  usaspending: "USAspending", usgs: "USGS", wasde: "USDA WASDE", worldbank: "World Bank", yahoo: "Yahoo", yahoo_fa: "Yahoo", yahoo_funds: "Yahoo", yahoo_futures: "Yahoo", yahoo_movers: "Yahoo",
  yahoo_options: "Yahoo", yahoo_own: "Yahoo", yahoo_peers: "Yahoo", yahoo_research: "Yahoo", yahoo_rss: "Yahoo", yahoo_screener: "Yahoo", oecd: "OECD", ibkr: "IBKR",
};

/** The name of a source id, or null when it is none. Also for "fred_csv" in capitals. */
export const sourceOf = (id: string): string | null => SOURCES[id.toLowerCase()] ?? null;

/** News publishers that are not written word by word. */
const PAPERS: Record<string, string> = {
  MARKETWATCH: "MarketWatch", TECHCRUNCH: "TechCrunch", FXSTREET: "FXStreet", BUSINESSLINE: "BusinessLine", CRYPTOSLATE: "CryptoSlate", COINTELEGRAPH: "Cointelegraph", OILPRICE: "OilPrice", OF: "of", FED: "Fed", AL: "Al",
  "INVESTING.COM": "Investing.com", "MINING.COM": "Mining.com", RIGZONE: "Rigzone", THE: "The", ARS: "Ars",
};
const LETTERS = new Set("BBC CNBC WSJ NYT FT ET MIT CNA SCMP NDTV RBI SEBI ECB SEC CNBC-TV18 TV18 BIS IMF PIB UN BEA BLS EIA FRED CSV NSE BSE OECD USGS AMFI CFTC FINRA".split(" "));

/** A publisher in normal letters: "BBC BUSINESS" becomes "BBC Business". One that is written normally already ("Simply Wall St.") stays. */
export function plainPublisher(name: string): string {
  const id = sourceOf(name);
  if (id) return id;
  if (/[a-z]/.test(name)) return name;
  return name.split(" ").map((w, i) => (i === 0 && w === "OF" ? "Of" : PAPERS[w] ?? (LETTERS.has(w) ? w : w[0] + w.slice(1).toLowerCase()))).join(" ");
}

/** "yahoo" → "Yahoo", "fred_csv+ecb" → "FRED, ECB"; an unknown id stays as it is. Nothing is said twice. */
export function plainSource(source: string | null | undefined): string {
  if (!source) return "";
  return [...new Set(source.split(/\s*[+,]\s*/).map(plainPublisher))].join(", ");
}
