/**
 * The `SCRIPT=NAME[(inputs)][,NAME2]` token (Phase 25), shared by GP, BT, SCAN and ALRT. Pure and dependency-free, so BT and
 * SCAN can parse it without loading the chart code that `functions/gpArgs.ts` imports (gpArgs re-exports everything here).
 */

/**
 * OpenTerm Script on a chart (Phase 25): `SCRIPT=NAME`, several as `SCRIPT=A,B`. Per-chart input overrides follow a name in
 * parentheses, in the order of the script's `input.*` calls, empty = the script's default: `SCRIPT=RSI_BANDS(14,70)`,
 * `SCRIPT=A(,70),B`. Text values are percent-encoded (`SCRIPT=X(%28a%29)`), so one chart's whole script state is ONE token with
 * no spaces: the command line, layouts (`replaceView` args) and history keep it as they keep `ATR(14)`.
 * The values stay RAW TEXT here ("14", "true", "close"); `script/inputArgs.ts` turns them into typed values using the
 * script's own input definitions, so this file never imports the script engine (startup bundle).
 */
export interface ScriptRef {
  /** Stored name, upper case (backend `STORED_NAME_RE`). */
  name: string;
  /** Raw positional input values; "" = use the default. Trailing empties are never kept. */
  inputs: string[];
}
/** The five-studies budget of spec section 2 (a tick runs every script on the chart). */
export const MAX_SCRIPTS = 5;
const SCRIPT_ENTRY = /^([A-Z0-9][A-Z0-9_.-]{0,31})(?:\((.*)\))?$/i;

/** Encodes one input value so it cannot clash with the token's own `( ) ,` (encodeURIComponent keeps `( )`). */
function encodeInput(v: string): string {
  return encodeURIComponent(v).replace(/[()!'*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** Splits at commas that are not inside parentheses. */
function splitTop(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of text) {
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** One `SCRIPT=...` arg as its script list, or null when it is not a well-formed SCRIPT arg (the whole token is then ignored). */
export function parseScriptToken(raw: string): ScriptRef[] | null {
  const m = /^SCRIPT=(.+)$/i.exec(raw);
  if (!m) return null;
  const out: ScriptRef[] = [];
  for (const part of splitTop(m[1])) {
    const e = SCRIPT_ENTRY.exec(part);
    if (!e) return null;
    let inputs: string[] = [];
    if (e[2] !== undefined && e[2] !== "") {
      try {
        inputs = e[2].split(",").map((x) => decodeURIComponent(x));
      } catch {
        return null;
      }
      while (inputs.length && inputs[inputs.length - 1] === "") inputs.pop();
    }
    out.push({ name: e[1].toUpperCase(), inputs });
  }
  return out;
}

/** The single `SCRIPT=...` arg for a list of scripts ("" for none). */
export function serializeScripts(list: ScriptRef[]): string {
  if (!list.length) return "";
  return "SCRIPT=" + list.map((s) => (s.inputs.length ? `${s.name}(${s.inputs.map(encodeInput).join(",")})` : s.name)).join(",");
}
