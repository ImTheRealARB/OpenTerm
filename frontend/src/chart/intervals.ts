/** Seconds of each candle length, by the id the server uses. In a file of its own so that code without a chart can read it without loading the chart library. */
export const INTERVAL_S: Record<string, number> = {
  "1s": 1, "5s": 5, "15s": 15, "1m": 60, "2m": 120, "5m": 300, "15m": 900, "30m": 1800, "60m": 3600, "90m": 5400,
  "1d": 86400, "1wk": 7 * 86400, "1mo": 31 * 86400,
  // Phase 21 lengths the server builds from a smaller candle (backend resample.py). Nominal sizes: hour buckets restart each
  // trading day and a quarter / year is a calendar span, so these are the usual length, which is all the readout and live ticks need.
  "2h": 2 * 3600, "3h": 3 * 3600, "4h": 4 * 3600, "6h": 6 * 3600, "8h": 8 * 3600, "12h": 12 * 3600,
  "2d": 2 * 86400, "3d": 3 * 86400, "2wk": 14 * 86400, "3mo": 92 * 86400, "12mo": 366 * 86400,
};
