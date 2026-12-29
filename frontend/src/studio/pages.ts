/**
 * The symbol page: every screen about one company or fund, grouped into tabs (pure data; families.test.ts checks every code).
 * The groups follow the order a reader asks in: what is it, how does it do, what do others think of it, who owns it.
 */
import { TWINS } from "../functions/aliases";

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
  { name: "Filings", tabs: [{ label: "Filings", fn: "FIL" }] },
  { name: "Forecasts", tabs: [{ label: "Ratings and targets", fn: "ANR" }, { label: "Estimates", fn: "EE" }, { label: "Revisions", fn: "EEO" }, { label: "Revision score", fn: "REVS" }, { label: "Earnings history", fn: "EM" }] },
  { name: "Valuation", tabs: [{ label: "Against peers", fn: "RV" }, { label: "Three-year model", fn: "MODEL" }, { label: "Cash flow value", fn: "DCF" }, { label: "Cost of capital", fn: "WACC" }] },
  { name: "Ownership", tabs: [{ label: "Holders", fn: "HDS" }, { label: "Insiders", fn: "OWN" }, { label: "Short interest", fn: "SI" }] },
  { name: "Dividends", tabs: [{ label: "Dividends", fn: "DVD" }, { label: "Splits", fn: "SPLT" }, { label: "All actions", fn: "CACS" }] },
  { name: "Peers", tabs: [{ label: "Compare", fn: "COMP" }] },
  { name: "Seasonals", tabs: [{ label: "Seasonals", fn: "SEAS" }] },
  { name: "Price history", tabs: [{ label: "Price history", fn: "HIST" }] },
];

const GROUP_OF = new Map(PAGE.flatMap((g) => g.tabs.map((t) => [t.fn, g] as const)));
export const pageGroup = (fn: string | undefined): PageGroup | undefined => (fn ? GROUP_OF.get(TWINS[fn] ?? fn) : undefined); // SEC is another code for FIL

/** Screens that also belong to the News tabs of the drawer. On their own they are news; reached from a symbol page they are part of it. */
const SHARED = new Set(["CN", "EVTS"]);
/** True for a screen that is only ever a part of the symbol page: asked for from the chart, it opens that page. */
export const isPage = (fn: string | undefined): boolean => !!pageGroup(fn) && !SHARED.has(fn!);

/** Does this view belong to a symbol page? `fns` are the panel's functions up to the one on show, oldest first. */
export function onPage(fns: readonly (string | undefined)[]): boolean {
  for (let i = fns.length - 1; i >= 0; i--) if (!fns[i] || !SHARED.has(fns[i]!)) return isPage(fns[i]);
  return false;
}
