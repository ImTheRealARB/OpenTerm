/**
 * Every OpenTerm screen, sorted into apps (pure data). This one list gives the drawer its tabs and the apps window its tiles, so a screen
 * placed here can be found in both. families.test.ts fails when a function of the registry has no place.
 */
import type { IconName } from "./icons";
import { PAGE } from "./pages";

export interface FamilyTab {
  label: string;
  /** The command the tab runs. A screen that must be told what to show starts with a common choice; its form (asks.ts) changes it. */
  run: string;
  /** Works on the chart's security. */
  needsSymbol?: boolean;
  /** Its part of the company page ("Financials"): a search for that word finds it too. */
  part?: string;
}
export interface Family {
  name: string;
  icon: IconName;
  /** The first tab is what the app's tile opens. */
  tabs: FamilyTab[];
  /** Its page has a list of its own, so the drawer shows no tabs over it. */
  onePage?: boolean;
}
export interface AppGroup {
  name: string;
  apps: Family[];
}

/** Short way to write a tab: its name and its command, and `sym` for a screen about one security. */
const t = (label: string, run: string): FamilyTab => ({ label, run });
const sym = (label: string, run: string): FamilyTab => ({ label, run, needsSymbol: true });

/** Apps with a place of their own in the shell. The drawer shows no tabs for these: the chart, the symbol page and the bottom panel have their own. */
const CHART: Family = { name: "Chart", icon: "candles", tabs: [sym("Price chart", "GP"), sym("Live ticks", "GIP")] };
const COMPANY: Family = { name: "Company", icon: "company", tabs: PAGE.flatMap((g) => g.tabs.map((p) => ({ ...sym(p.label, p.fn), part: g.name }))) };
const TESTER: Family = { name: "Strategy tester", icon: "flask", tabs: [t("Strategy tester", "BT")] };
const PAPER: Family = { name: "Paper trading", icon: "ticket", tabs: [t("Paper trading", "ORD")] };

/** Screens that belong together, shown as tabs on top of the drawer. */
const DRAWER = {
  screeners: { name: "Screeners", icon: "radar", tabs: [t("Stocks", "EQS"), t("Funds", "FSRC"), t("Rules on a list", "SCAN"), t("Options", "OSCAN"), t("Movers", "MOV"), t("Find a symbol", "SECF")] },
  options: { name: "Options", icon: "options", tabs: [sym("Chain", "OMON"), sym("Strategy builder", "OSA"), sym("Price one option", "OV"), sym("Volatility surface", "OVDV"), sym("Skew", "SKEW"), sym("Real or expected moves", "HIVG"), sym("Puts against calls", "PCR"), sym("Earnings move", "EMOV"), sym("Record the chain", "OREC"), t("Portfolio risk", "PGRK")] },
  portfolio: { name: "Portfolio", icon: "portfolio", tabs: [t("Holdings", "PORT"), t("Risk", "RISK"), t("Better mix", "OPT"), t("Where returns came from", "ATTR"), t("Trading journal", "JRNL"), t("Broker sync", "SYNC")] },
  alerts: { name: "Alerts", icon: "alert", tabs: [t("Alerts", "ALRT"), t("Where alerts are sent", "DLVR")] },

  markets: { name: "Markets", icon: "globe", tabs: [t("Overview", "HOME"), t("World indices", "WEI"), t("Index futures", "WEI FUT"), t("Heat map", "IMAP"), t("Sectors", "SECT"), t("What moved an index", "MRR SPX"), t("Index members", "MEMB SPX"), t("Value by country", "WPE"), t("Watchlists", "WL"), t("Quote board", "Q")] },
  india: { name: "India", icon: "rupee", tabs: [t("Who is buying", "FLOWS"), t("Large trades", "DEALS"), t("Mutual funds", "MF"), sym("Shares delivered", "DLV"), sym("Open interest", "OIB")] },
  crypto: { name: "Crypto", icon: "coin", tabs: [t("Coins", "CRYP"), t("Funding rates", "FUND"), t("Liquidations", "LIQ"), t("Stablecoins", "STBL"), t("DeFi yields", "DEFI"), t("Look up an address", "ADDR")] },
  flow: { name: "Order flow", icon: "depth", tabs: [t("Depth", "CDEP"), t("Depth ladder", "DOM"), t("Depth over time", "LIQH"), t("Trades", "TAS BTCUSDT"), t("Big trades", "BIGT BTCUSDT"), t("Footprint", "FOOT BTCUSDT"), t("Market profile", "TPO"), t("Recorder", "REC")] },
  currencies: { name: "Currencies", icon: "exchange", tabs: [t("Rates", "FX"), t("Strongest and weakest", "WCRS"), t("Cross rates", "FXC"), t("Forward rates", "FXFA EURUSD")] },
  commodities: { name: "Commodities", icon: "drop", tabs: [t("Prices", "CMDTY"), t("Energy", "NRG"), t("Oil and gas in storage", "NRGF"), t("Crops", "AGRI"), t("Weather", "WETR"), t("Futures curve", "CT CL"), t("Futures contracts", "CTM"), t("Who holds futures", "COT CL")] },
  bonds: { name: "Yield curves", icon: "curve", tabs: [t("Yield curve", "RATES"), t("World yields", "WB"), t("Treasuries", "TSYS"), t("Money market", "MMR"), t("Fed rate path", "WIRP"), t("Fed meetings", "FOMC"), t("Credit spreads", "CRPR"), t("Forward curve", "FWCV"), t("Bond calculator", "YAS"), t("Swap calculator", "SWPM"), t("Default swap calculator", "CDSW")] },
  economy: { name: "Economy", icon: "bank", tabs: [t("US economy", "USMAC"), t("One country", "BTMM"), t("World", "WECO"), t("One figure, one country", "ECST USA GDPG"), t("GDP now", "NOWC"), t("Forecasts", "ECFC"), t("US housing", "RE"), t("Trade between countries", "TRADE"), t("Prediction markets", "PRED"), t("Browse series", "MACRO"), t("Plot a series", "FRED UNRATE"), t("Search world data", "DBSRCH")] },
  maps: { name: "World map", icon: "map", tabs: [t("Map", "MAP"), t("Sea routes", "SHIP"), t("Ports", "PORTS"), t("Live ships", "AIS"), t("Live aircraft", "FLT")] },

  news: { name: "News", icon: "news", tabs: [t("Top stories", "N TOP"), sym("This company", "CN"), t("Trends", "N TRENDS"), sym("Company filings", "EVTS"), t("Daily brief", "BRIEF"), t("Research papers", "RES")] },
  calendars: { name: "Calendars", icon: "calendar", tabs: [t("Economic", "ECO"), t("Earnings", "ERN"), t("IPOs", "IPO"), t("Central banks", "CENB"), t("My companies", "CAL"), t("Market holidays", "CDR")] },
  ai: { name: "AI", icon: "spark", tabs: [t("Ask", "AI"), t("My files", "LIB"), t("Analyst desks", "SWARM"), t("Theses", "THESIS"), t("Audit", "AUDIT"), t("Tool servers", "MCP")] },
  filings: { name: "Filings", icon: "filing", tabs: [t("Search all filings", "FTS"), t("Deals", "MA"), t("Fund managers", "MGR BERKSHIRE"), t("Insider profile", "BIO"), t("One figure, all companies", "FRM NetIncomeLoss CY2024"), t("Industry averages", "IBQ")] },
  records: { name: "Public records", icon: "records", tabs: [t("US rules", "FEDREG"), t("US Congress", "CONGRESS"), t("Campaign money", "FEC"), t("US contracts", "USASP"), sym("Court cases", "LEGAL"), t("UK companies", "UKCO"), t("US emissions", "ESG"), t("EU emissions", "ETS")] },
  statistics: { name: "Statistics", icon: "sigma", tabs: [t("Correlation", "CORR SPY QQQ GLD TLT"), t("Market stress", "REGIME LIST:SPY,QQQ,GLD,TLT,HYG"), t("Total return", "TRA"), t("Beta", "BETA"), t("Factors", "FACT"), t("Factor library", "ALPHA"), t("Calculators", "QL")] },
  data: { name: "Data", icon: "database", tabs: [t("Query", "QRY"), t("Fields", "FLD"), t("Notebooks", "NB"), t("Import prices", "IMPORT")] },
  scripts: { name: "Scripts", icon: "code", tabs: [t("Scripts", "SCRIPT"), t("Indicator library", "IND"), t("Extensions", "EXT")] },

  help: { name: "Help", icon: "help", tabs: [t("Help", "HELP"), t("All functions", "FUNC"), t("Shortcuts", "SHORTCUTS")], onePage: true },
  settings: { name: "Settings", icon: "gear", tabs: [t("Settings", "SETTINGS"), t("Saved layouts", "LAYOUT"), t("Ready-made layouts", "TMPL")] },
  connections: { name: "Connections", icon: "plug", tabs: [t("API keys", "APIKEYS"), t("Data sources", "SOURCES"), t("Kite", "KITE")] },
  system: { name: "System", icon: "monitor", tabs: [t("Jobs", "JOBS"), t("Speed", "PERF"), t("Log", "LOG")] },
} satisfies Record<string, Family>;
const D = DRAWER;

/** The apps window, top to bottom. */
export const APP_GROUPS: AppGroup[] = [
  { name: "Charts and trading", apps: [CHART, COMPANY, D.screeners, D.options, TESTER, PAPER, D.portfolio, D.alerts] },
  { name: "Markets", apps: [D.markets, D.india, D.crypto, D.flow, D.currencies, D.commodities, D.bonds, D.economy, D.maps] },
  { name: "Research", apps: [D.news, D.calendars, D.ai, D.filings, D.records, D.statistics, D.data, D.scripts] },
  { name: "OpenTerm", apps: [D.help, D.settings, D.connections, D.system] },
];

/** Commands without a screen of their own (execute.ts; THEME opens the settings). They are found in the apps window's list, but are nobody's tab. */
export const COMMANDS: FamilyTab[] = [t("Colour theme", "THEME"), t("Ticker tape symbols", "TAPE"), t("Link charts by colour", "LINK"), t("Picture of the chart", "GRAB")];

export const FAMILIES: Family[] = Object.values(DRAWER);

export const fnOf = (x: FamilyTab): string => x.run.split(" ")[0];
export const familyOf = (fn: string | undefined): Family | undefined => (fn ? FAMILIES.find((f) => f.tabs.some((x) => fnOf(x) === fn)) : undefined);

/** The tab a view belongs to. When a function has more than one, the first word after it decides, and the tab without one is the rest (a search in N lights none). */
export function tabOf(family: Family, fn: string | undefined, args: readonly string[], symbol?: string): FamilyTab | undefined {
  if (fn === "N" && !args.length && symbol) return family.tabs.find((x) => fnOf(x) === "CN"); // the news of the company itself: `N` with only a symbol
  const mine = family.tabs.filter((x) => fnOf(x) === fn);
  if (mine.length === 1) return mine[0];
  return mine.find((x) => x.run.split(" ")[1] === args[0]?.toUpperCase()) ?? mine.find((x) => !x.run.includes(" "));
}

/** One line of the apps window's list. */
export interface Found extends FamilyTab {
  app: string;
  icon: IconName;
}
/** Every screen with its app, in the window's order. */
export const SCREENS: Found[] = [
  ...APP_GROUPS.flatMap((g) => g.apps.flatMap((a) => a.tabs.map((x) => ({ ...x, app: a.name, icon: a.icon })))),
  ...COMMANDS.map((x) => ({ ...x, app: "Commands", icon: "panel" as const })),
];

/** Does `q` stand at the start of a word? "app" should find "Apple", not "bootstrapped" or "mapped". */
const startsWord = (text: string, q: string): boolean => (" " + text.replace(/[^a-z0-9&%]/g, " ")).includes(" " + q);

/**
 * Screens that fit the words typed, best first: the code itself, then names that start with the words, names that hold them, the app's name,
 * and last the registry's long title (`about`), which knows words the short names leave out ("carry", "13F").
 */
export function findScreens(text: string, about: (fn: string) => string): Found[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  const score = (s: Found): number => {
    const label = s.label.toLowerCase();
    if (fnOf(s).toLowerCase() === q) return 0;
    if (label.startsWith(q)) return 1;
    if (startsWord(label, q)) return 2;
    if (startsWord((s.part ?? s.app).toLowerCase(), q) || startsWord(s.app.toLowerCase(), q)) return 3;
    if (fnOf(s).toLowerCase().startsWith(q)) return 4;
    return startsWord(about(fnOf(s)).toLowerCase(), q) ? 5 : 9;
  };
  const once = new Set<string>(); // company news is in two apps
  return SCREENS.map((s) => [s, score(s)] as const).filter(([, n]) => n < 9).sort((a, b) => a[1] - b[1]).map(([s]) => s).filter((s) => !once.has(s.run) && once.add(s.run));
}
