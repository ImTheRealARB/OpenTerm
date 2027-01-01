/**
 * Phase 13: the table payload every research function answers (backend research/table.py), and how a cell prints.
 * Pure (no window), so it is unit-tested. Cells never invent a value: null prints as a dash.
 */
import { grouped } from "../format";
import type { CellColor, Column } from "../components/Grid";
import { isSymbolToken } from "../command/markets";
import type { ChartPayload, HeatPayload } from "./chartMath";

export type Kind = "text" | "int" | "num" | "num4" | "pct" | "bp" | "money" | "crore" | "price" | "date";

export interface TableColumn {
  key: string;
  title: string;
  kind: Kind;
  align: "left" | "right";
  width?: number;
}

/**
 * One row. `_kind` prints the whole row in that kind instead of each column's own (a comparison has one figure per row and one company per
 * column); `_level` marks its percentages as levels, which print without a plus sign.
 */
export type TableRow = Record<string, string | number | boolean | null> & { url?: string | null; _kind?: Kind; _level?: boolean };

export interface TableSection {
  id: string;
  title: string;
  columns: TableColumn[];
  rows: TableRow[];
  note: string | null;
}

export interface Headline {
  label: string;
  value: string;
  raw?: number | string;
}

export interface TablePayload {
  symbol: string | null;
  title: string;
  headline: Headline[];
  sections: TableSection[];
  notes: string[];
  key_required: { key: string; what: string }[];
  source: string | null;
  /** Valuation and calculator functions: `RUNNABLE` or `NOT RUNNABLE: ...` (a missing input stops the model). */
  status?: string;
  /** Phase 14: numeric-axis charts and a heat map drawn under the table (C cycles them). */
  charts?: ChartPayload[];
  heat?: HeatPayload;
}

const DASH = "—";

function big(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e12) return (v / 1e12).toFixed(2) + "T";
  if (a >= 1e9) return (v / 1e9).toFixed(2) + "B";
  if (a >= 1e6) return (v / 1e6).toFixed(2) + "M";
  if (a >= 1e3) return (v / 1e3).toFixed(1) + "K";
  return v.toFixed(0);
}

/**
 * Percent columns that hold a level, not a change: a weight, a volatility, a probability, a coverage. A plus sign there would read
 * as "went up", so they print bare. Every other percent column keeps its sign.
 */
const LEVEL_KEY = /^(p_\w+|w_target|w_now|wp|wb|iv|\w*_iv|iv_\w+|vol|cc_vol|parkinson|weight|allocation|share|margin|long_share|owns|after|q\d+|move_share|coverage|pctl|wacc|short_pct|yield|es_pct|hvar|pvar|cvar|var_pct|mode_p|big_move|pos_ratio|selection|screen|abs|rmse)$/;
export const isLevel = (key: string): boolean => LEVEL_KEY.test(key);

/** One cell as text. `pct` cells hold ratios (0.0452 prints +4.52%, or 4.52% for a level, see `isLevel`). */
export function cellText(kind: Kind, v: unknown, level = false): string {
  if (v == null || v === "") return DASH;
  if (kind === "text" || kind === "date") return String(v);
  if (typeof v !== "number" || !Number.isFinite(v)) return DASH;
  switch (kind) {
    case "int":
      return grouped(v, 0);
    case "num":
      return grouped(v, 2);
    case "num4":
      return grouped(v, 4);
    case "bp":
      return (v > 0 ? "+" : "") + v.toFixed(1);
    case "price":
      return grouped(v, Math.abs(v) >= 1 ? 2 : 4);
    case "money":
      return big(v);
    case "crore": // rupees, shown in crore (1 crore = 10 million) because that is how Indian amounts are read
      return grouped(v / 1e7, Math.abs(v) >= 1e9 ? 0 : 2);
    case "pct":
      return (v > 0 && !level ? "+" : "") + (v * 100).toFixed(2) + "%";
  }
}

const SIGNED_KEY = /growth|change|surprise|upside|diff|chg|^d\d|^rr|roll|points|vrp/i;

/** Colour carries meaning: only change-like percentage and number columns are signed. */
export function cellColor(col: TableColumn, v: unknown): CellColor {
  if (typeof v === "number" && (col.kind === "pct" || col.kind === "num" || col.kind === "bp") && SIGNED_KEY.test(col.key)) {
    return v > 0 ? "up" : v < 0 ? "down" : "val";
  }
  if (col.kind === "date") return "dim";
  return "val"; // data is white; amber is for labels and codes (DESIGN.md)
}

/** Columns that name a company. The row says which one in `symbol` (or `peer`), spelled the way the command line takes it; without it the name stays plain text. */
const COMPANY_KEY = new Set(["symbol", "ticker", "name", "company", "peer"]);
const company = (r: TableRow): string | undefined => {
  const s = r.symbol ?? r.peer;
  return typeof s === "string" && isSymbolToken(s) ? s : undefined;
};

const MIN_W = 4;
const MAX_W = 44;

/** Grid columns for a section; width = widest of the title, a backend hint and the first 200 cells. */
export function gridColumns(s: TableSection): Column<TableRow>[] {
  return s.columns.map((c, i) => {
    const level = isLevel(c.key);
    // A text column (a name, an explanation) stays text in a row with its own kind.
    const print = (r: TableRow) => cellText(r._kind && c.kind !== "text" ? r._kind : c.kind, r[c.key], r._level ?? level);
    let w = Math.max(c.title.length, c.width ?? 0, MIN_W);
    for (const r of s.rows.slice(0, 200)) w = Math.max(w, print(r).length);
    return {
      title: c.title,
      width: Math.min(w, MAX_W),
      align: c.align,
      text: print,
      link: COMPANY_KEY.has(c.key) ? (r: TableRow) => company(r) : undefined,
      color: (r: TableRow) => (i === 0 && c.kind === "text" ? "acc" : cellColor(c, r[c.key])),
    };
  });
}

/** `USE KEY=VALUE` arguments for the valuation functions: `ERP=5.5 G=2.5` -> {erp: "5.5", g: "2.5"}. */
export function keyValueArgs(args: string[]): { params: Record<string, string>; bad: string[] } {
  const params: Record<string, string> = {};
  const bad: string[] = [];
  for (const a of args) {
    const i = a.indexOf("=");
    if (i <= 0 || i === a.length - 1) bad.push(a);
    else params[a.slice(0, i).toLowerCase()] = a.slice(i + 1);
  }
  return { params, bad };
}
