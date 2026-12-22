/**
 * Opening one screen of a company usually leads to the next (DES, then GP, FA, CN ...). While the user reads the first one, the
 * data behind the others is fetched quietly, ONE request at a time, so the next command answers from the server's cache (~2 ms)
 * instead of waiting for the internet (0.2-2 s).
 *
 * Kept small on purpose: once per symbol per page load, only for the symbol opened last, never in a hidden tab, and only
 * sources with a cache lifetime that makes it worth it. About eight small requests per new company.
 */
import { get, TTL } from "./core";

/** Long enough for the panel's own requests to go out first; someone flipping through tickers never triggers it. */
const DELAY_MS = 1_200;

type Req = [path: string, params: Record<string, string>];

/** The requests for one symbol, most used screens first. SEC data exists for US tickers only (no suffix, index or currency sign).
 * Path and parameter order match the panels' own calls, so an answer a panel already loaded is reused, not fetched again. */
export function warmRequests(symbol: string): Req[] {
  if (!/^[A-Z0-9^][A-Z0-9.=^-]*$/.test(symbol) || /^SYN\d{4}$/.test(symbol)) return []; // a formula (AAPL/MSFT) or test data
  const everywhere: Req[] = [
    ["/api/profile", { symbol }], // DES
    ["/api/history", { symbol, range: "1Y" }], // GP
    ["/api/news", { symbol }], // CN
  ];
  const plainUs = /^[A-Z]{1,5}(-[A-Z])?$/.test(symbol);
  if (!plainUs) return everywhere;
  return [
    ...everywhere,
    ["/api/fa", { symbol, period: "A" }], // FA
    ["/api/filings", { symbol }], // FIL
    ["/api/holders", { symbol }], // HDS
    ["/api/peers", { symbol }], // COMP
  ];
}

const done = new Set<string>();
let latest = "";
let timer: ReturnType<typeof setTimeout> | undefined;

export function warmSymbol(symbol: string): void {
  latest = symbol;
  if (done.has(symbol)) return;
  clearTimeout(timer);
  timer = setTimeout(() => void run(symbol), DELAY_MS);
}

async function run(symbol: string): Promise<void> {
  if (document.hidden) return;
  done.add(symbol);
  for (const [path, params] of warmRequests(symbol)) {
    if (latest !== symbol) {
      done.delete(symbol); // the user moved on: finish this one if they come back
      return;
    }
    // Ignored on purpose: this only fills the caches. The panel's own request repeats the call and shows any failure.
    await get(path, params, TTL.m1).catch(() => {});
  }
}
