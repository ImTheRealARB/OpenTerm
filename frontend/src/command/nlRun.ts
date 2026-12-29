/**
 * Glue between the command line and the plain-English parser (command/natural.ts). This file is tiny and sits in the startup
 * bundle; natural.ts and the company list (a 1 MB screener payload) are fetched with `import()` the first time something
 * that is not a valid command is typed. See natural.ts for the rules on when natural language is consulted.
 */
import { FUNCTIONS, isFunction } from "../functions/registry";
import { modeWords } from "./modeWords";
import { parseCommand } from "./parser";
import type { RouteResult } from "./nlRoute";

export type NlOutcome = RouteResult | { kind: "asis" };

/** Tickers of the company list once it has been loaded (set by nlResolve.ts); null before that. */
export const known: { symbols: Set<string> | null } = { symbols: null };

export const PANEL_PREFIX = /^\s*([1-9])\s*:\s*/;

/** Names of five letters or fewer that people type in capitals and that are not US tickers ("NIFTY", "APPLE"). Longer ones need no list. */
const SHORT_NAMES = new Set("APPLE TESLA INTEL NIKE VISA NIFTY TCS ITC SBI HDFC WIPRO CIPLA TITAN NTPC ONGC PAYTM TRENT LIC SP500 NIFTY50".split(" "));
/** Codes that are also everyday words, so "trade apple" or "foot locker" may not mean the function. */
const WORD_CODES = new Set("TRADE FOOT MAP FUND RISK LINK SCAN BIO IPO MOST SCORE SEC MACRO TAPE".split(" "));

/**
 * Could this word, standing where a ticker goes, be a company name instead ("apple" in "apple dcf")? US tickers have at most five
 * letters. A capitalised word counts as a ticker up to five letters, a lower-case one up to four, unless it is a known short name.
 */
function nameLike(word: string): boolean {
  const up = word.toUpperCase();
  if (known.symbols?.has(up)) return false;
  if (SHORT_NAMES.has(up)) return true;
  return /^[A-Za-z]{3,}$/.test(word) && word.length >= (word === up ? 6 : 5);
}

/** Valid grammar that is probably a sentence. The async side then replaces it only when it is certain (NlContext.strict). */
function suspicious(body: string, fn: string, hasSecurity: boolean, args: string[]): boolean {
  const def = FUNCTIONS.get(fn);
  const words = body.split(/\s+/);
  if (hasSecurity) {
    // "open settings", "interest rates": a security in front of a function that has no use for one.
    const odd = !def?.needsSecurity && words[0] !== words[0].toUpperCase() && /^[a-z]{3,}$/i.test(words[0]) && !USES_STICKY.has(fn);
    return odd || nameLike(words[0]);
  }
  if (!args.length) return false;
  if (!def?.argsSchema) return !def?.needsSecurity || nameOrTicker(args[0]); // "home depot": HOME takes no arguments at all
  if (WORD_CODES.has(fn)) return /^[a-z]{2,}$/i.test(args[0]) && body !== body.toUpperCase();
  // "gp tesla", "dcf of apple": a word that is not one of the function's own arguments.
  return def.needsSecurity && nameOrTicker(args[0]) && !new RegExp(`\\b${args[0].toUpperCase()}\\b`).test(def.argsSchema);
}
const nameOrTicker = (w: string): boolean => /^[A-Za-z]{2,}$/.test(w);
/** Same list as nlRoute.TAKES_SECURITY (that file is lazy; nlTopics.test.ts keeps the two equal). */
export const USES_STICKY = new Set(["BETA", "ESG", "MA", "TAS", "BIGT", "FOOT", "TPO"]);

/** True when the typed text should be tried as plain English before (or instead of) running it as a command. */
export function needsNatural(input: string): boolean {
  const body = input.replace(PANEL_PREFIX, "").trim();
  if (body.length < 3 || !/[a-zA-Z]/.test(body)) return false;
  if (modeWords(body)) return false; // "gui mode" is a command, not a company (execute.ts)
  const p = parseCommand(input, isFunction);
  if (!p.ok) return true; // BAD SYMBOL / UNKNOWN FUNCTION: the error is shown only if natural language finds nothing
  // Valid grammar wins, unless it only looks valid: "apple dcf" (APPLE is no ticker), "home depot" (HOME takes no arguments).
  if (p.fn) return suspicious(body, p.fn, !!p.security, p.args);
  // A lone word: lower case ("apple") is a name first; capitals ("MSFT") are a ticker unless no ticker looks like that ("RELIANCE").
  if (/\s/.test(body) || !/^[A-Za-z][A-Za-z0-9]{2,}$/.test(body)) return false; // digits too: "sp500"
  if (body === body.toUpperCase()) return nameLike(body);
  return !known.symbols?.has(body.toUpperCase());
}

/** Interprets typed text (see nlResolve.ts). `asis`: run it exactly as typed. */
export const resolveNatural = (input: string): Promise<NlOutcome> => import("./nlResolve").then((m) => m.resolveNatural(input));
