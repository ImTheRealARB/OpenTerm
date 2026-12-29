/** Small pure text helpers of the GUI shell's bars (no DOM, so vitest runs them). */
import type { ChartType } from "../chart/chartTypes";

/** Chart types in the menu, grouped by how they look. `TYPE_GROUPS` must hold every type (labels.test.ts checks it). */
export const TYPE_GROUPS: ChartType[][] = [
  ["OHLC", "CANDLE", "HOLLOW", "VOLCANDLE"], ["LINE", "STEP"], ["AREA", "BASELINE"], ["COLUMNS", "HIGHLOW"],
  ["HEIKIN", "RENKO", "LINEBREAK", "KAGI", "PNF", "RANGE"],
];
/** The short interval text on the button: "D", "1h", "5m". */
export const intervalLabel = (id: string): string =>
  ({ "1d": "D", "1wk": "W", "2wk": "2W", "1mo": "M", "3mo": "3M", "12mo": "12M", "60m": "1h", "2d": "2D", "3d": "3D" })[id] ?? id;

/** Sentence case for a constant written in capitals: "DATA DELAYED. NOT ADVICE." -> "Data delayed. Not advice." */
export const sentence = (s: string): string => s.toLowerCase().replace(/(^|\. )([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

/** Words that keep their own spelling when a message in capitals is written in sentence case. */
const NAMES: Record<string, string> = { OPENTERM: "OpenTerm", ALPACA: "Alpaca", YAHOO: "Yahoo", NASDAQ: "Nasdaq", API: "API", APIKEYS: "API keys", US: "US", USD: "USD", SEC: "SEC", AI: "AI", CSV: "CSV" };
/** A message of the server or a panel ("AAPL IS NOT ON THE ALLOWLIST") in sentence case. `keep` are symbols that stay as they are, like names with an underscore. */
export function calm(text: string, ...keep: string[]): string {
  if (/[a-z]{3}/.test(text)) return text; // already written for reading
  const out = text.replace(/[A-Z0-9_.&-]*[A-Z][A-Z0-9_.&-]*/g, (w) => {
    const bare = w.replace(/[.-]+$/, "");
    const as = keep.includes(bare) || bare.includes("_") ? bare : (NAMES[bare] ?? bare.toLowerCase());
    return as + w.slice(bare.length);
  });
  return out.replace(/(^|[.:] )([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
}

/** The paper broker (Alpaca) has US stocks and funds: a plain ticker priced in dollars, with at most a share class ("BRK.B"). */
export const canPaperTrade = (symbol: string, currency: string | null | undefined): boolean => currency === "USD" && /^[A-Z]{1,5}([.-][A-Z])?$/.test(symbol);

/** "UTC+5:30" for this computer's time zone. */
export function utcOffset(minutesWest: number): string {
  const m = -minutesWest;
  const h = Math.floor(Math.abs(m) / 60);
  return m === 0 ? "UTC" : `UTC${m < 0 ? "-" : "+"}${h}${Math.abs(m) % 60 ? ":" + String(Math.abs(m) % 60).padStart(2, "0") : ""}`;
}

export interface WlSort {
  by: "symbol" | "last" | "chg" | "pct";
  dir: 1 | -1;
}
/** The list in the asked order (null = its own). Symbols without a number go last in both directions, and equal ones keep the list's order. */
export function sortSymbols(symbols: readonly string[], sort: WlSort | null, value: (s: string, by: WlSort["by"]) => number | null): string[] {
  if (!sort) return [...symbols];
  if (sort.by === "symbol") return [...symbols].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0) * sort.dir);
  return symbols.map((s) => [s, value(s, sort.by)] as const).sort(([, a], [, b]) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : (a - b) * sort.dir)).map(([s]) => s);
}
