/**
 * `ALRT ... SCRIPT=NAME [COND="title"]` argument parsing (Phase 25). Pure, unit-tested directly.
 *
 *   ALRT AAPL SCRIPT=RSI-CROSS                    fire on the script's own alert(...) calls
 *   ALRT AAPL SCRIPT=RSI-CROSS COND="RSI down"    fire when the script's alertcondition titled "RSI down" is true
 *   ALRT AAPL SCRIPT=RSI-CROSS ON=BROWSER         run it in this tab on live ticks (default: the server, on daily bars)
 *   AAPL ALRT SCRIPT=RSI-CROSS                    the typed security is used
 *   ALRT DEL SC3                                  delete script alert 3 (ids are written SC<n>)
 *
 * Returns null when the arguments are not a script-alert form, so the caller falls through to the price / news parser.
 */
import { isSymbolToken, type SecurityRef } from "./markets";

export type ScriptAlertCmd =
  /** side null = let the server pick (Phase 25 part 2: server, or browser for a script that uses lib.*). */
  | { kind: "createScript"; symbol: string; script: string; cond: string | null; side: "server" | "browser" | null }
  | { kind: "deleteScript"; id: number }
  | { kind: "error"; message: string };

/** The same rule as a stored script name on the server (`idents.STORED_NAME_RE`; the name is upper-cased first). */
export const SCRIPT_NAME = /^[A-Z0-9][A-Z0-9_.-]{0,31}$/;
/** The longest condition title the server stores (`script_routes.MAX_COND`). */
export const MAX_COND = 80;

const USAGE = 'ALRT SYM SCRIPT=NAME [COND="TITLE"] [ON=SERVER|BROWSER]';

/**
 * Takes `COND="title"` (or 'title', or one bare word) out of a command's joined text. Shared by ALRT and SCAN (Phase 25 part 2).
 * Returns the condition (null = none given) and the text without it, or an error message (`usage` is added to it).
 * The title may hold spaces and even the word SCRIPT=, so it is read before anything else.
 */
export function takeCond(text: string, usage: string): { cond: string | null; rest: string } | { error: string } {
  const padded = ` ${text} `;
  const c = /\sCOND=(?:"([^"]*)"|'([^']*)'|(\S*))/i.exec(padded);
  if (!c) return { cond: null, rest: text };
  const bare = c[3];
  if (bare !== undefined && /^["']/.test(bare)) return { error: `COND NEEDS A CLOSING QUOTE: ${usage}` };
  const cond = (c[1] ?? c[2] ?? bare ?? "").trim();
  if (!cond) return { error: `COND NEEDS A CONDITION TITLE: ${usage}` };
  if (cond.length > MAX_COND) return { error: `COND TITLE: AT MOST ${MAX_COND} CHARACTERS` };
  return { cond, rest: (padded.slice(0, c.index) + " " + padded.slice(c.index + c[0].length)).trim() };
}

export function parseScriptAlertCmd(args: string[], explicit?: SecurityRef): ScriptAlertCmd | null {
  if (!args.length || args[0].toUpperCase() === "NEWS") return null; // a news phrase may contain the words SCRIPT= / COND=

  // delete: ALRT DEL SC3
  const verb = args[0].toUpperCase();
  if ((verb === "DEL" || verb === "DELETE" || verb === "RM") && args.length === 2 && /^SC\d+$/i.test(args[1])) {
    return { kind: "deleteScript", id: Number(args[1].slice(2)) };
  }

  if (!args.some((t) => /^(SCRIPT|COND)=/i.test(t))) return null; // ON= alone is not a script alert
  // COND first: its quoted title may hold spaces (and even the word SCRIPT=)
  const taken = takeCond(args.join(" "), USAGE);
  if ("error" in taken) return { kind: "error", message: taken.error };
  const cond = taken.cond;
  let text = ` ${taken.rest} `;

  const s = /\sSCRIPT=(\S*)/i.exec(text);
  if (!s) return { kind: "error", message: `COND= NEEDS SCRIPT=NAME: ${USAGE}` };
  const script = s[1].toUpperCase();
  if (!script) return { kind: "error", message: `SCRIPT= NEEDS A SCRIPT NAME: ${USAGE}` };
  if (!SCRIPT_NAME.test(script)) return { kind: "error", message: "SCRIPT NAME: 1-32 OF A-Z 0-9 _ . -" };
  text = text.slice(0, s.index) + " " + text.slice(s.index + s[0].length);

  let rest = text.trim().split(/\s+/).filter(Boolean);
  // ON=SERVER | ON=BROWSER (Phase 25 part 2): who runs the alert. Left out = the server picks.
  let side: "server" | "browser" | null = null;
  const on = rest.filter((t) => /^ON=/i.test(t));
  if (on.length > 1) return { kind: "error", message: `ONE ON= ONLY: ${USAGE}` };
  if (on.length) {
    const v = on[0].slice(3).toUpperCase();
    if (v !== "SERVER" && v !== "BROWSER") return { kind: "error", message: `ON= MUST BE SERVER OR BROWSER: ${USAGE}` };
    side = v === "SERVER" ? "server" : "browser";
    rest = rest.filter((t) => !/^ON=/i.test(t));
  }
  if (rest.some((t) => t.toUpperCase() === "VIA")) {
    return { kind: "error", message: "SCRIPT ALERTS HAVE NO VIA: SERVER ALERTS SEND THROUGH YOUR DLVR CHANNELS, BROWSER ALERTS SHOW HERE" };
  }
  if (rest.length > 1) return { kind: "error", message: `${USAGE} (QUOTE A TITLE WITH SPACES; EXTRA: ${rest.slice(1).join(" ").toUpperCase()})` };
  const symbol = (rest[0] ?? explicit?.symbol ?? "").toUpperCase();
  if (!symbol) return { kind: "error", message: `ALRT NEEDS A SECURITY: ${USAGE}` };
  if (!isSymbolToken(symbol)) return { kind: "error", message: `BAD SYMBOL: ${symbol}` };
  return { kind: "createScript", symbol, script, cond, side };
}
