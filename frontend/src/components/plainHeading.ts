/**
 * Column headings of GUI mode: "DAY HIGH" is drawn as "Day high". One rule for every table, so no screen needs a second set of titles.
 * The letters change and never their number (CTRY and SRC, which nobody reads at once, are the exceptions), so column widths, sorting, CSV files and the explanations (which use the real title) do not.
 */
/** Ordinary words that are short enough to look like an abbreviation. */
export const SHORT = new Set("A AGE AN AND AS ASK AT AVG BAR BID BY CAP CHG CUM DAY DUE END FEE FEES FOR FROM HIT IN INT IS IT JOB KEY LAST LOT LOW MAX MIN MKT MY NET NEW NO NOT NOW OF OLD ON OPEN OR OUT OWN PAY PER PUT QTY RUN SET SUM TAX THE TO TOP TWO USE VOL VS WAS WHY WIN YES YOU WHO AGO ADD ADJ DRY FIX MIX BUY UP EST QTR YR TAG RHO EX RS".split(" "));
/** Longer ones that are abbreviations and stay in capitals. */
export const CAPS = new Set("CUSIP EBIT EBITDA EMEA FRED ICAO IMO ISIN MMSI NIFTY NSDL OHLC SEBI SHIBOR SOFR VWAP MIBOR EURIBOR ATRP EWMA GARCH CAGR CAPE NAV NASDAQ NYSE OPEC WACC DCF ROCE ROIC".split(" "));

export function plainHeading(title: string): string {
  if (/[a-z_]/.test(title)) return title; // written in plain words already, or the name of a data field
  let first = true;
  return title.replace(/\b(\d+)H\b/g, "$1h").replace(/\bRS CR\b/g, "Rs cr").replace(/^CTRY$/, "COUNTRY").replace(/^SRC$/, "SOURCE").replace(/ SRC$/, " FROM").replace(/(?<![A-Za-z0-9])[A-Z0-9&.']+(?![a-z])/g, (w) => {
    const word = /^[A-Z']+$/.test(w) && !CAPS.has(w) && (w.length > 3 || SHORT.has(w));
    const out = !word ? w : first ? w[0] + w.slice(1).toLowerCase() : w.toLowerCase();
    first = false;
    return out;
  });
}
