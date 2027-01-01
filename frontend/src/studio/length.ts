/** Candle lengths typed as on other charting apps ("15", "4h", "1D", "1M"), and the range that goes with a length. Pure: length.test.ts. */
import { INTERVAL_S } from "../chart/intervals";
import { intervalFits, longestRangeWithin, RANGE_DAYS, RANGES, type IntradayLimits } from "../functions/gpArgs";

export type Typed = { kind: "length"; token: string; label: string } | { kind: "range"; range: string; label: string };

const many = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/**
 * What a typed length means. A bare number is minutes. "m" is minutes and "M" is months, the one place where the case counts; a year
 * ("5y") is no candle length here but a range of dates. Null = not a length this chart has.
 */
export function parseLength(text: string): Typed | null {
  const m = /^(\d{1,4})\s*([a-zA-Z]*)$/.exec(text.trim());
  const n = m ? Number(m[1]) : 0;
  if (!m || !n) return null;
  const u = m[2];
  // 5 and 15 seconds exist only inside the app (live candles of test data), not on a chart.
  const length = (token: string, label: string): Typed | null => (token in INTERVAL_S && token !== "5s" && token !== "15s" ? { kind: "length", token, label: `${label} per candle` } : null);
  if (u === "M" || /^mon?(ths?)?$/i.test(u)) return length(n === 1 ? "1mo" : `${n}mo`, many(n, "month"));
  if (u === "" || /^m(in(ute)?s?)?$/i.test(u)) {
    if (n < 60) return length(`${n}m`, many(n, "minute"));
    if (n === 60) return length("60m", "1 hour");
    if (n === 1440) return length("1d", "1 day");
    return n % 60 ? length(`${n}m`, many(n, "minute")) : length(`${n / 60}h`, many(n / 60, "hour"));
  }
  const word = u.toLowerCase();
  if (/^s(ec(ond)?s?)?$/.test(word)) return length(`${n}s`, many(n, "second"));
  if (/^h((ou)?rs?)?$/.test(word)) return length(n === 1 ? "60m" : `${n}h`, many(n, "hour"));
  if (/^d(ays?)?$/.test(word)) return length(`${n}d`, many(n, "day"));
  if (/^w((ee)?ks?)?$/.test(word)) return length(`${n}wk`, many(n, "week"));
  if (/^y((ea)?rs?)?$/.test(word)) return RANGES.includes(`${n}Y`) ? { kind: "range", range: `${n}Y`, label: `The last ${n === 1 ? "year" : many(n, "year")}` } : null;
  return null;
}

/** The candle length that goes with a range the user picked: the present one if it suits that range, else "" (Auto: the range picks). */
export const lengthFor = (range: string, token: string, limits?: IntradayLimits): string => (rangeFor(range, token, limits) === range ? token : "");

/** Fewer candles than this say nothing: weekly candles on a 5-day chart would be one candle. */
const FEW = 20;
/** The range to show for a candle length: the present one if it can be drawn, else the nearest that can. `limits`: how far back each length reaches. */
export function rangeFor(range: string, token: string, limits?: IntradayLimits): string {
  if (!token) return range;
  if (!intervalFits(range, token, limits)) return longestRangeWithin(limits![token]) ?? range;
  const days = (FEW * INTERVAL_S[token]) / 86400;
  if (!(days > RANGE_DAYS[range])) return range;
  return RANGES.find((r) => r !== "YTD" && RANGE_DAYS[r] >= days) ?? "MAX";
}
