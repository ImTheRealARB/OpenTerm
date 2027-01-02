/**
 * FA's deeper views (ratios, peers, owners, growth, 20 years of history), and the statements of companies that SEC does not have: the shape of
 * `/api/company/accounts`, and how each view becomes rows for FA's table. Pure, so vitest can check it without a screen.
 */
import { grouped } from "../format";
import { STATEMENT_TABS, type FaPeriod, type StatementTab } from "./secTables";

export type Cell = number | null;
export type Kind = "money" | "pct" | "x" | "per" | "n" | "days";
export interface DeepLine { label: string; kind: Kind; level: number; group?: string; v: Cell[] }
export interface DeepTable { id: string; title: string; source: string; currency: string | null; note: string | null; cols: { end: string; label: string; source?: string }[]; rows: DeepLine[] }
export interface DeepRatio { group: string; label: string; kind: Kind; now: Cell; fq: Cell; fy: Cell }
export interface Peer { name: string; title: string; symbol: string | null; self: boolean; [k: string]: unknown }
export interface HolderRow { holder: string; pct_held: Cell; shares: Cell; value: Cell; pct_change: Cell; report_date: string | null }
export interface AccountsPayload {
  symbol: string; source: string; basis: "C" | "S"; bases: string[]; tables: DeepTable[]; ratios: DeepRatio[];
  about: Record<string, unknown>;
  growth: { title: string; rows: [string, Cell][] }[]; growth_source: string;
  peers: { rows: Peer[]; median: Record<string, Cell>; count: number; rank: number | null } | null;
  holders: { breakdown: Record<string, Cell>; institutions: HolderRow[]; funds: HolderRow[] } | null;
  loading: { done: number; total: number } | null;
  nse_off: boolean; failed: string[];
}

export interface Unit { div: number; name: string }

/** One unit for a whole table, so its columns can be compared at a glance: crore for rupees, else millions, or billions when millions would run to eight digits (yen, won). */
export function unitOf(currency: string | null, values: Cell[]): Unit {
  if (currency === "INR") return { div: 1e7, name: "Rs crore" };
  const top = Math.max(0, ...values.map((v) => Math.abs(v ?? 0)));
  return top >= 5e12 ? { div: 1e9, name: `${currency ?? ""} billions`.trim() } : { div: 1e6, name: `${currency ?? ""} millions`.trim() };
}

export const tableUnit = (t: DeepTable): Unit => unitOf(t.currency, t.rows.filter((r) => r.kind === "money").flatMap((r) => r.v));

/** Nobody reported it: the same dash as in FA's own statements, never a zero. */
export const NOTHING = "—";

export function write(v: Cell | undefined, kind: Kind, unit: Unit = { div: 1, name: "" }): string {
  if (v == null || !Number.isFinite(v)) return NOTHING;
  switch (kind) {
    case "pct": return `${grouped(v * 100, 1)}%`;
    case "money": {
      const n = v / unit.div;
      return grouped(n, n !== 0 && Math.abs(n) < 100 ? 1 : 0); // a small company's figures need the decimal, a large one's do not
    }
    case "n": return Number.isInteger(v) ? grouped(v, 0) : grouped(v, 2);
    case "days": return grouped(v, 0);
    default: return grouped(v, 2);
  }
}

/** "nse_site" -> what a reader calls it. */
export const SOURCE: Record<string, string> = { nse_site: "NSE filings", sec: "SEC filings", yahoo_fa: "Yahoo", tradingview: "TradingView", yahoo_own: "Yahoo" };
export const sourceName = (s: string): string => SOURCE[s] ?? s;

export const PEER_COLUMNS: { key: string; title: string; kind: Kind }[] = [
  { key: "price", title: "Price", kind: "per" }, { key: "cap", title: "Market value", kind: "money" }, { key: "pe", title: "P/E", kind: "x" },
  { key: "pb", title: "P/B", kind: "x" }, { key: "ev_ebitda", title: "EV/EBITDA", kind: "x" }, { key: "yield", title: "Dividend yield", kind: "pct" }, { key: "roce", title: "ROCE", kind: "pct" },
  { key: "roe", title: "ROE", kind: "pct" }, { key: "margin", title: "Operating margin", kind: "pct" }, { key: "de", title: "Debt / equity", kind: "x" }, { key: "sales_q", title: "Sales, quarter", kind: "money" },
  { key: "sales_yoy", title: "Sales growth", kind: "pct" }, { key: "net_q", title: "Profit, quarter", kind: "money" }, { key: "net_yoy", title: "Profit growth", kind: "pct" }, { key: "year", title: "Price, 1 year", kind: "pct" },
];

export type FaTab = StatementTab | "RATIOS" | "LIST" | "GROWTH" | "PEERS" | "OWNERS" | "HISTORY";
/** In the order of their number keys. The first three are FA's own. */
export const FA_TABS: [FaTab, string][] = [...STATEMENT_TABS, ["RATIOS", "RATIOS BY YEAR"], ["LIST", "EVERY RATIO"], ["GROWTH", "GROWTH"], ["PEERS", "PEERS"], ["OWNERS", "OWNERS"], ["HISTORY", "20 YEARS"]];
export const isStatement = (t: FaTab): t is StatementTab => t === "IS" || t === "BS" || t === "CF";

/** The view named in `FA PEERS`; undefined = a statement (secTables.faArgs reads those). */
export const deepTab = (args: string[]): FaTab | undefined => FA_TABS.find(([id]) => !isStatement(id) && args.some((a) => a.toUpperCase() === id))?.[0];

export interface DeepRow { key: string; label: string; cells: string[]; level: number; section?: boolean; self?: boolean; symbol?: string }
export interface DeepView { heads: string[]; /** how many columns there are in all */ total: number; rows: DeepRow[]; unit: string; source: string; note: string }

const line = (key: string, label: string, cells: string[], level = 0): DeepRow => ({ key, label, cells, level });
/** Puts a heading row in front of each run of rows of one group. */
function grouping(rows: (DeepRow & { group?: string })[]): DeepRow[] {
  return rows.flatMap((r, i) => (r.group && r.group !== rows[i - 1]?.group ? [{ ...line(`g:${r.group}`, r.group, []), section: true }, r] : [r]));
}

/** Which table of the answer a view shows. A balance sheet, a cash flow and the yearly ratios have no quarterly version. */
const TABLE: Partial<Record<FaTab, Record<FaPeriod, string>>> = {
  IS: { A: "years", Q: "parts" }, BS: { A: "balance", Q: "balance" }, CF: { A: "cash", Q: "cash" }, RATIOS: { A: "ratios", Q: "ratios" }, OWNERS: { A: "owners", Q: "owners" }, HISTORY: { A: "long", Q: "long_parts" },
};
export const hasQuarters = (t: FaTab): boolean => isStatement(t) || t === "HISTORY";

/** One view as rows of text. `offset` skips columns (H / L): the newest period is on the left, as in the rest of FA. Null = this company has nothing for it. */
export function deepView(d: AccountsPayload, tab: FaTab, period: FaPeriod, offset = 0, max = 12): DeepView | null {
  const cut = <T,>(all: T[]): T[] => { const from = Math.max(0, Math.min(offset, all.length - 1)); return all.slice(from, from + max); };
  const currency = (d.about.fundamental_currency_code as string | null) ?? null;

  const t = d.tables.find((x) => x.id === TABLE[tab]?.[period]);
  if (t) {
    const unit = tableUnit(t);
    const newestFirst = <T,>(all: T[]): T[] => cut([...all].reverse());
    const other = t.cols.find((c) => c.source)?.source;
    return {
      heads: newestFirst(t.cols).map((c) => (c.label === "Last 12 months" ? "12 MONTHS" : c.label.toUpperCase()) + (c.source ? "*" : "")), total: t.cols.length, unit: t.currency ? unit.name : "", source: t.source,
      rows: grouping(t.rows.map((r, i) => ({ ...line(`${i}`, r.label, newestFirst(r.v).map((v) => write(v, r.kind, unit)), r.level), group: r.group }))),
      note: [other && `* From ${sourceName(other)}: older than the first filing.`, t.note].filter(Boolean).join(" "),
    };
  }
  if (tab === "LIST" && d.ratios.length) {
    const plain = { div: 1, name: "" };
    return {
      heads: ["12 MONTHS", "QUARTER", "LAST YEAR"], total: 3, unit: currency ? `per share in ${currency}` : "", source: "tradingview", note: "",
      rows: grouping(d.ratios.map((r) => ({ ...line(`${r.group}:${r.label}`, r.label, [r.now, r.fq, r.fy].map((v) => write(v, r.kind, plain))), group: r.group }))),
    };
  }
  if (tab === "GROWTH" && d.growth.length) {
    const spans = ["Last 12 months", "Last year", "3 years", "5 years", "10 years", "15 years"];
    return {
      heads: ["12 MONTHS", "1 YEAR", "3 YEARS", "5 YEARS", "10 YEARS", "15 YEARS"], total: spans.length, unit: "per year", source: d.growth_source, note: "",
      rows: d.growth.map((g) => line(g.title, g.title, spans.map((s) => write(g.rows.find(([k]) => k === s)?.[1], "pct")))),
    };
  }
  if (tab === "PEERS" && d.peers) {
    const cols = cut(PEER_COLUMNS);
    const unit = unitOf(currency, d.peers.rows.map((r) => r.cap as Cell));
    const cells = (r: Record<string, unknown>) => cols.map((c) => write(r[c.key] as Cell, c.kind, unit));
    return {
      heads: cols.map((c) => c.title.toUpperCase()), total: PEER_COLUMNS.length, unit: unit.name, source: "tradingview",
      rows: [...d.peers.rows.map((r) => ({ ...line(r.name, r.title, cells(r)), self: r.self, symbol: r.symbol ?? undefined })), line("median", `Middle of all ${d.peers.count}`, cells(d.peers.median), 2)],
      note: `${String(d.about.industry)}${d.peers.rank ? `: number ${d.peers.rank} of ${d.peers.count} by size on its exchange.` : "."}`,
    };
  }
  if (tab === "OWNERS" && d.holders) {
    const b = d.holders.breakdown;
    const list = (group: string, all: HolderRow[]) => all.map((h) => ({ ...line(`${group}:${h.holder}`, h.holder, [write(h.pct_held, "pct"), write(h.shares, "n"), write(h.pct_change, "pct"), h.report_date ?? NOTHING]), group }));
    return {
      heads: ["SHARE", "SHARES", "CHANGE", "REPORTED"], total: 4, unit: "", source: "yahoo_own", note: "",
      rows: grouping([line("insiders", "Insiders", [write(b.insiders_pct, "pct")], 2), line("institutions", "All institutions", [write(b.institutions_pct, "pct")], 2), ...list("Largest institutions", d.holders.institutions), ...list("Largest funds", d.holders.funds)]),
    };
  }
  return null;
}
