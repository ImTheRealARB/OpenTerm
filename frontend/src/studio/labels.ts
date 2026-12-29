/** Small pure text helpers of the GUI shell's bars (no DOM, so vitest runs them). */
import type { ChartType } from "../chart/chartTypes";
import type { Settings } from "../settings/schema";

/** Chart types in the menu, grouped by how they look. `TYPE_GROUPS` must hold every type (labels.test.ts checks it). */
export const TYPE_GROUPS: ChartType[][] = [
  ["OHLC", "CANDLE", "HOLLOW", "VOLCANDLE"], ["LINE", "STEP"], ["AREA", "BASELINE"], ["COLUMNS", "HIGHLOW"],
  ["HEIKIN", "RENKO", "LINEBREAK", "KAGI", "PNF", "RANGE"],
];
/** The short interval text on the button: "D", "1h", "5m". */
export const intervalLabel = (id: string): string =>
  ({ "1d": "D", "1wk": "W", "2wk": "2W", "1mo": "M", "3mo": "3M", "12mo": "12M", "60m": "1h", "2d": "2D", "3d": "3D" })[id] ?? id;

/** The candle lengths by unit: [the token GP knows, the text of its button]. labels.test.ts checks that none of GP's choices is missing. */
export const INTERVAL_ROWS: [string, [string, string][]][] = [
  ["Seconds", [["1s", "1"]]], ["Minutes", [["5m", "5"], ["15m", "15"], ["30m", "30"]]], ["Hours", [["60m", "1"], ["2h", "2"], ["3h", "3"], ["4h", "4"], ["6h", "6"], ["8h", "8"], ["12h", "12"]]],
  ["Days", [["1d", "1"], ["2d", "2"], ["3d", "3"]]], ["Weeks", [["1wk", "1"], ["2wk", "2"]]], ["Months", [["1mo", "1"], ["3mo", "3"], ["12mo", "12"]]],
];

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

/** "Undo (Ctrl+Z)" -> the words and the key apart, for the tooltip. Brackets that hold no key stay in the text. */
export function splitTip(title: string): { text: string; keys: string } {
  const m = /^(.*\S)\s*\(((?:Ctrl|Alt|Shift)\+[^()]+|F\d+|[^\sA-Za-z0-9])\)$/.exec(title);
  return m ? { text: m[1], keys: m[2] } : { text: title, keys: "" };
}

/** The three interface modes in words. */
export const MODES: Record<Settings["shell"], string> = { gui: "GUI", terminal: "Terminal", keyboard: "Keyboard only" };

/** Ways to write a number, named by an example. The two marks are one choice here, so they can never be the same. */
export const NUMBER_STYLES: { id: string; format: Settings["numberFormat"] }[] = [
  { id: "1,234,567.89", format: { thousands: ",", decimal: "." } }, { id: "1.234.567,89", format: { thousands: ".", decimal: "," } }, { id: "1 234 567.89", format: { thousands: " ", decimal: "." } },
  { id: "1 234 567,89", format: { thousands: " ", decimal: "," } }, { id: "1'234'567.89", format: { thousands: "'", decimal: "." } }, { id: "1234567.89", format: { thousands: "", decimal: "." } },
];
export const numberStyle = (f: Settings["numberFormat"]): string => `1${f.thousands}234${f.thousands}567${f.decimal}89`;
