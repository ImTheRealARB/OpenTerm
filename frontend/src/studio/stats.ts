/** The details panel's sums (pure, unit-tested): how a price did over time, and whether its market is open. */
const DAY = 86400;
/** Label and how far back. "YTD" counts from the last close of the year before. */
const SPANS: [string, number | "YTD"][] = [["1 week", 7], ["1 month", 30], ["3 months", 91], ["6 months", 182], ["Year to date", "YTD"], ["1 year", 365]];

/**
 * Change in percent from the last close on or before each start day to `now`. A span the closes do not reach back to is left out:
 * a share listed two months ago has no 6 month figure. `t` is the epoch seconds of each daily bar, `price` the price now.
 */
export function performance(t: number[], c: (number | null)[], price: number | null, now: number): { label: string; pct: number }[] {
  if (price === null || !t.length) return [];
  const year = Date.UTC(new Date(now * 1000).getUTCFullYear(), 0, 1) / 1000;
  return SPANS.flatMap(([label, back]) => {
    const from = back === "YTD" ? year - 1 : now - back * DAY;
    // A one year history starts on the first trading day inside the year: up to five days late (a weekend and holidays) still counts.
    let i = t.findLastIndex((x, k) => x <= from && c[k] !== null);
    if (i < 0 && t[0] - from <= 5 * DAY && c[0] !== null) i = 0;
    const base = i < 0 ? null : c[i];
    return base ? [{ label, pct: (price / base - 1) * 100 }] : [];
  });
}

/** "Market open, closes 15:30" or "Market closed since 31 Dec 16:00", in the exchange's own time. Null when the source gives no hours. */
export function marketStatus(session: [number, number] | null | undefined, tz: string | null, now: number): { open: boolean; text: string } | null {
  if (!session || !tz) return null;
  const [start, end] = session;
  const at = (s: number, day: boolean) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", ...(day ? { day: "numeric", month: "short" } : {}) }).format(s * 1000).replace(",", "");
  if (end - start >= DAY - 120) return { open: now < end, text: now < end ? "Trades all day" : `Market closed since ${at(end, true)}` };
  if (now < start) return { open: false, text: `Market closed, opens ${at(start, true)}` };
  if (now < end) return { open: true, text: `Market open, closes ${at(end, false)}` };
  return { open: false, text: `Market closed since ${at(end, true)}` };
}
