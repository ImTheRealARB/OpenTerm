/** The time ranges under a symbol page's chart, and how much the price changed over each (pure; ranges.test.ts). */
export const RANGES = [
  { id: "1D", label: "1 day" }, { id: "5D", label: "5 days" }, { id: "1M", label: "1 month", months: 1 }, { id: "6M", label: "6 months", months: 6 },
  { id: "YTD", label: "Year to date" }, { id: "1Y", label: "1 year", months: 12 }, { id: "5Y", label: "5 years", months: 60 }, { id: "MAX", label: "All time" },
] as const;
export type RangeId = (typeof RANGES)[number]["id"];

const WEEK = 7 * 86400;

/**
 * Change in percent from the last close before the range began to the newest close. Plain closes, the same prices the chart draws, so
 * dividends are not in it. Null when the prices do not reach back that far, and for ranges daily prices cannot answer (one day, all time).
 */
export function rangeChange(t: ArrayLike<number>, c: ArrayLike<number>, id: RangeId): number | null {
  const n = t.length;
  if (n < 2) return null;
  const last = new Date(t[n - 1] * 1000);
  let from = -1;
  if (id === "5D") from = n - 6;
  else {
    const months = (RANGES.find((r) => r.id === id) as { months?: number }).months;
    if (id !== "YTD" && !months) return null;
    const start = id === "YTD" ? Date.UTC(last.getUTCFullYear(), 0, 1) / 1000 - 1 : Date.UTC(last.getUTCFullYear(), last.getUTCMonth() - months!, last.getUTCDate() + 1) / 1000 - 1;
    for (let i = 0; i < n && t[i] <= start; i++) from = i;
    // Five years of prices begin on the first trading day AFTER that date, a few days late at most.
    if (from < 0 && id !== "YTD" && t[0] - start < WEEK) from = 0;
  }
  return from < 0 || !(c[from] > 0) ? null : (c[n - 1] / c[from] - 1) * 100;
}
