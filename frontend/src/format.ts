/** Number/time formatting shared by grids and panels. Pure, allocation-light, monospace-friendly. */

const DASH = "—";

/**
 * "1,234.50" with a fixed number of decimals. `toLocaleString` with options builds a new formatter on every call, which was the largest single
 * cost of a live table. One formatter per number of decimals gives the same text in a small part of the time.
 */
const fixed: Intl.NumberFormat[] = [];
export function grouped(v: number, digits: number): string {
  return (fixed[digits] ??= new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })).format(v);
}

/** Decimals a price is shown with: 2, or more for a price under 1. Zero has nothing small to show, so it gets 2. */
function priceDigits(v: number): number {
  const a = Math.abs(v);
  return a >= 1 || a === 0 ? 2 : a >= 0.01 ? 4 : 6;
}

export function fmtPrice(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return DASH;
  const d = priceDigits(v);
  return loc(grouped(v, d));
}

/** Decimals a currency rate is shown with. */
export function rateDigits(v: number): number {
  const a = Math.abs(v);
  return a >= 100 ? 2 : a >= 10 ? 3 : a >= 1 || a === 0 ? 4 : a >= 0.1 ? 5 : a >= 0.001 ? 6 : 8;
}

/** FX rates and crosses: more decimals for smaller numbers (1.0852, 150.51, 0.011364). */
export function fmtRate(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return DASH;
  const d = rateDigits(v);
  return loc(grouped(v, d));
}

/** A currency pair ("EURUSD=X"). Its whole day's move is in the third and fourth decimal, so two decimals would hide it. */
export const isFx = (symbol: string): boolean => symbol.endsWith("=X");
/** The price format of a security: `priceOf(symbol)(value)`. */
export const priceOf = (symbol: string): typeof fmtPrice => (isFx(symbol) ? fmtRate : fmtPrice);

/**
 * A change with its sign. Pass the `price` it belongs to and it gets that price's decimals: 187.20 moves by +0.33, not +0.3300.
 * With the `symbol` too, a currency pair gets its extra decimals.
 * Without a price (a P&L amount) it picks decimals by its own size.
 */
export function fmtChg(v: number | null | undefined, price?: number | null, symbol = ""): string {
  if (v == null || !Number.isFinite(v)) return DASH;
  const s = v > 0 ? "+" : "";
  if (price == null || !Number.isFinite(price)) return s + fmtPrice(v);
  const d = isFx(symbol) ? rateDigits(price) : priceDigits(price);
  return s + loc(grouped(v, d));
}

/** `fmtChg` for a narrow column: a change of a thousand or more is written without its decimals ("-1,598"), so it is never cut off. */
export function fmtChgShort(v: number | null | undefined, price?: number | null, symbol = ""): string {
  if (v == null || !Number.isFinite(v) || Math.abs(v) < 1000) return fmtChg(v, price, symbol);
  return (v > 0 ? "+" : "") + loc(Math.round(v).toLocaleString("en-US"));
}

export function fmtPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return DASH;
  return loc((v > 0 ? "+" : "") + v.toFixed(2) + "%");
}

export function fmtBig(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return DASH;
  const a = Math.abs(v);
  if (a >= 1e12) return loc((v / 1e12).toFixed(2) + "T");
  if (a >= 1e9) return loc((v / 1e9).toFixed(2) + "B");
  if (a >= 1e6) return loc((v / 1e6).toFixed(2) + "M");
  if (a >= 1e3) return loc((v / 1e3).toFixed(1) + "K");
  return loc(v.toFixed(0));
}

export function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return DASH;
  return loc(v.toFixed(digits));
}

const timeFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short" });

/** Today's times as HH:MM:SS, older ones as DD MMM (local display zone). */
export function fmtTime(epochMs: number | null | undefined): string {
  if (!epochMs) return DASH;
  const d = new Date(epochMs);
  return Date.now() - epochMs < 18 * 3600_000 ? timeFmt.format(d) : dateFmt.format(d);
}

/** GUI mode writes "8m", so eight minutes never look like eight months ("8M"). The terminal modes keep their capitals. */
let SMALL_AGES = false;
export const setSmallAges = (on: boolean): void => void (SMALL_AGES = on);

/** An age in the letters of the mode: "5M" is "5m" in GUI mode, where 5M would be five million. */
export const ageCase = (age: string): string => (SMALL_AGES ? age.toLowerCase() : age);

/** The same for a date: "01 JAN 2027" is "01 Jan 2027" in GUI mode. */
export const dateCase = (date: string): string => (SMALL_AGES ? date : date.toUpperCase());

export function fmtAge(seconds: number): string {
  return ageCase(ageText(seconds));
}

function ageText(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}S`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}M`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}H`;
  return `${Math.round(seconds / 86400)}D`;
}

export const sign = (v: number | null | undefined): -1 | 0 | 1 => (v == null || v === 0 ? 0 : v > 0 ? 1 : -1);

// --- Phase 10: number format (SETTINGS) ---
// Formatters build en-US strings ("1,234.56"); `loc` swaps the separators only when the user chose others,
// so the default path costs one comparison.
let THOUSANDS_SEP = ",";
let DECIMAL_MARK = ".";

export function setNumberFormat(thousands: string, decimal: string): void {
  THOUSANDS_SEP = thousands;
  DECIMAL_MARK = decimal;
}

function loc(s: string): string {
  if (THOUSANDS_SEP === "," && DECIMAL_MARK === ".") return s;
  return s.replace(/[,.]/g, (c) => (c === "," ? THOUSANDS_SEP : DECIMAL_MARK));
}
