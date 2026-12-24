/**
 * The numbers behind the company page's chart and accounts tiles (DES). Pure, so it is unit-tested.
 * Nothing is invented: a year the source left out stays a dash, and a line with no value in any year shown is left out (FA has them all).
 */
import type { Bars } from "../net/types";
import { fmtStatement, unitNote, type FaPayload, type StatementTab } from "./secTables";

/** The lines most people look at first: what came in, what was left, the cash, and what is owed. */
const ACCOUNT_LINES: readonly [StatementTab, string][] = [
  ["IS", "revenue"],
  ["IS", "operating_income"],
  ["IS", "net_income"],
  ["IS", "eps_diluted"],
  ["CF", "operating_cf"],
  ["CF", "fcf"],
  ["BS", "long_term_debt"],
  ["BS", "equity"],
];

export interface AccountRow {
  key: string;
  label: string;
  /** One text per year in `years`; `negative[i]` is true for a loss, an outflow or negative equity. */
  cells: string[];
  negative: boolean[];
}

/**
 * The newest `max` years, newest first, as in FA. `unit` says what the money is in ("INR CRORE"). It is the currency the company REPORTS
 * in, which can differ from the share price's (Infosys: price in rupees, accounts in dollars), so the page prints it on the tile.
 */
export function accountRows(p: FaPayload, max = 4): { unit: string; years: string[]; rows: AccountRow[] } {
  const years = p.periods.slice(0, max).map((x) => x.label);
  const line = (tab: StatementTab, key: string) => p.statements[tab]?.find((r) => r.key === key);
  const rows: AccountRow[] = [];
  const add = (key: string, label: string, values: (number | null)[], text: (v: number) => string) => {
    if (values.some((v) => v != null)) rows.push({ key, label, cells: values.map((v) => (v == null ? "—" : text(v))), negative: values.map((v) => (v ?? 0) < 0) });
  };
  for (const [tab, key] of ACCOUNT_LINES) {
    const r = line(tab, key);
    if (!r) continue;
    // FA prints the formula behind a computed line; here "Free cash flow (computed)" would only be cut off.
    add(key, r.label.replace(" (computed)", ""), years.map((_, i) => r.values[i] ?? null), (v) => fmtStatement(v, r.unit));
    if (key !== "net_income") continue;
    // Net margin: both numbers come from the same statement and currency, so the ratio needs no conversion.
    const rev = line("IS", "revenue");
    const margin = years.map((_, i) => {
      const [n, s] = [r.values[i], rev?.values[i]];
      return n != null && s != null && s > 0 ? (n / s) * 100 : null;
    });
    add("net_margin", "Net margin", margin, (v) => `${v.toFixed(1)}%`);
  }
  return { unit: unitNote(p.currency), years, rows };
}

export interface MiniChart {
  /** SVG polyline points in a 1000 x 100 box: x by session (weekends leave no gap), y from the low (100) to the high (0). */
  points: string;
  high: number;
  low: number;
  /** Change from the first close to the last, in percent. */
  changePct: number;
  /** Month labels: x in the same 1000-wide box. */
  ticks: { x: number; label: string }[];
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** The closes as one line, or null when there are fewer than two (nothing to draw). */
export function miniChart(b: Pick<Bars, "t" | "c">): MiniChart | null {
  const pts = b.t.flatMap((t, i) => (b.c[i] == null ? [] : [{ t, c: b.c[i] as number }]));
  if (pts.length < 2) return null;
  const closes = pts.map((p) => p.c);
  const high = Math.max(...closes);
  const low = Math.min(...closes);
  const X = (i: number) => (i / (pts.length - 1)) * 1000;
  // A flat line (high = low) is drawn in the middle instead of dividing by zero.
  const Y = (c: number) => (high === low ? 50 : ((high - c) / (high - low)) * 100);
  const ticks: MiniChart["ticks"] = [];
  let last = -1;
  pts.forEach((p, i) => {
    const m = new Date(p.t * 1000).getUTCMonth();
    // A label where a quarter starts (Jan, Apr, Jul, Oct), except hard against either edge, where it would be cut.
    if (last !== -1 && m !== last && m % 3 === 0 && X(i) > 30 && X(i) < 960) ticks.push({ x: X(i), label: MONTHS[m] });
    last = m;
  });
  return { points: pts.map((p, i) => `${X(i).toFixed(1)},${Y(p.c).toFixed(1)}`).join(" "), high, low, changePct: (closes[closes.length - 1] / closes[0] - 1) * 100, ticks };
}
