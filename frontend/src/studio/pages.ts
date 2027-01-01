/**
 * The symbol page: every screen about one company or fund, grouped into tabs (pure data; families.test.ts checks every code).
 * The groups follow the order a reader asks in: what is it, how does it do, what do others think of it, who owns it.
 */
import { TWINS } from "../functions/aliases";
import { isFormulaToken } from "../command/markets";

export interface PageTab {
  /** Name in the second row, shown when the group has more than one screen. */
  label: string;
  fn: string;
}
export interface PageGroup {
  name: string;
  tabs: PageTab[];
}

export const PAGE: PageGroup[] = [
  { name: "Overview", tabs: [{ label: "Overview", fn: "DES" }, { label: "Live quote", fn: "QR" }, { label: "Management", fn: "MGMT" }, { label: "Related listings", fn: "RELS" }, { label: "Fund holdings", fn: "ETF" }] },
  { name: "Financials", tabs: [{ label: "Statements", fn: "FA" }, { label: "One figure over time", fn: "GF" }, { label: "Scores", fn: "SCORE" }, { label: "Debt due", fn: "DDIS" }, { label: "Customers", fn: "CUST" }] },
  { name: "News", tabs: [{ label: "Headlines", fn: "CN" }, { label: "Events", fn: "EVTS" }] },
  { name: "Forecasts", tabs: [{ label: "Ratings and targets", fn: "ANR" }, { label: "Estimates", fn: "EE" }, { label: "Revisions", fn: "EEO" }, { label: "Revision score", fn: "REVS" }, { label: "Earnings history", fn: "EM" }] },
  { name: "Options", tabs: [{ label: "Chain", fn: "OMON" }, { label: "Strategy builder", fn: "OSA" }, { label: "Price one option", fn: "OV" }, { label: "Volatility surface", fn: "OVDV" }, { label: "Skew", fn: "SKEW" }, { label: "Real or expected moves", fn: "HIVG" }, { label: "Puts against calls", fn: "PCR" }, { label: "Earnings move", fn: "EMOV" }] },
  { name: "Valuation", tabs: [{ label: "Against peers", fn: "RV" }, { label: "Three-year model", fn: "MODEL" }, { label: "Cash flow value", fn: "DCF" }, { label: "Cost of capital", fn: "WACC" }] },
  { name: "Ownership", tabs: [{ label: "Holders", fn: "HDS" }, { label: "Insiders", fn: "OWN" }, { label: "Short interest", fn: "SI" }] },
  { name: "Filings", tabs: [{ label: "Filings", fn: "FIL" }] },
  { name: "Dividends", tabs: [{ label: "Dividends", fn: "DVD" }, { label: "Splits", fn: "SPLT" }, { label: "All actions", fn: "CACS" }] },
  { name: "Peers", tabs: [{ label: "Compare", fn: "COMP" }] },
  { name: "Seasonals", tabs: [{ label: "Seasonals", fn: "SEAS" }] },
  { name: "Price history", tabs: [{ label: "Price history", fn: "HIST" }] },
];

const GROUP_OF = new Map(PAGE.flatMap((g) => g.tabs.map((t) => [t.fn, g] as const)));
export const pageGroup = (fn: string | undefined): PageGroup | undefined => (fn ? GROUP_OF.get(TWINS[fn] ?? fn) : undefined); // SEC is another code for FIL

/** What can be asked about something that is not a company: an index, a currency pair, a future, a coin or a formula has no accounts and no owners. */
const ANY = new Set(["News", "Seasonals", "Price history"]);
const INDEX = new Set([...ANY, "Options"]);
/** The groups that make sense for a symbol, told from its spelling. `now` is the group on show: it always keeps its tab. */
export function partsFor(symbol: string, now?: PageGroup): PageGroup[] {
  const only = symbol.startsWith("^") ? INDEX : /=[XF]$|-(USD|USDT|EUR|INR|BTC)$/.test(symbol) || isFormulaToken(symbol) ? ANY : null;
  return only ? PAGE.filter((g) => only.has(g.name) || g === now) : PAGE;
}

/** A company's page on Screener.in, for shares listed in India. A link only: the site has no API and its terms do not allow copying its data. */
export const screenerIn = (symbol: string): string | null => {
  const m = /^([A-Z0-9&-]+)\.(NS|BO)$/.exec(symbol);
  return m && `https://www.screener.in/company/${encodeURIComponent(m[1])}/`;
};

/** Screens that also belong to the News and Options tabs of the drawer. On their own they stay there; reached from a symbol page they are part of it. */
const SHARED = new Set(["CN", "EVTS", "OMON", "OSA", "OV", "OVDV", "SKEW", "HIVG", "PCR", "EMOV"]);
/** True for a screen that is only ever a part of the symbol page: asked for from the chart, it opens that page. */
export const isPage = (fn: string | undefined): boolean => !!pageGroup(fn) && !SHARED.has(fn!);

/** Does this view belong to a symbol page? `fns` are the panel's functions up to the one on show, oldest first. */
export function onPage(fns: readonly (string | undefined)[]): boolean {
  for (let i = fns.length - 1; i >= 0; i--) if (!fns[i] || !SHARED.has(fns[i]!)) return isPage(fns[i]);
  return false;
}
