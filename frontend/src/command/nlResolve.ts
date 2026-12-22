/**
 * Lazy half of nlRun.ts: loads natural.ts and the company list on first use and interprets typed text.
 */
import { FUNCTIONS, isFunction } from "../functions/registry";
import type { UniverseEntry } from "../gui/companySearch";
import { fallbackChoices } from "./nlFallback";
import { PANEL_PREFIX, known, type NlOutcome } from "./nlRun";
import { parseCommand } from "./parser";

function split(input: string): { prefix: string; body: string } {
  const t = input.trim();
  const m = PANEL_PREFIX.exec(t);
  return { prefix: m ? `${m[1]}: ` : "", body: m ? t.slice(m[0].length) : t };
}

let universe: UniverseEntry[] | null = null;

async function load(): Promise<UniverseEntry[]> {
  if (universe) return universe;
  const m = await import("../gui/suggestData");
  const uni = await m.loadUniverse();
  if (!uni.length) return uni; // a failed load is not remembered (suggestData retries next time)
  known.symbols = new Set(uni.map((e) => e.symbol));
  return (universe = uni);
}

/** Interprets typed text. `asis`: run it exactly as typed (a real ticker, or nothing understood for a single word). */
export async function resolveNatural(input: string): Promise<NlOutcome> {
  const { prefix, body } = split(input);
  const [uni, nat] = await Promise.all([load(), import("./nlRoute")]);
  const single = !/\s/.test(body);
  if (single && known.symbols?.has(body.toUpperCase())) return { kind: "asis" };
  // The text is also a valid command ("home depot", "RELIANCE"): replace it only by something certain. A lone lower-case word is the
  // exception, because nobody types a ticker they are sure of that way ("mircosoft" should still ask "did you mean").
  const strict = parseCommand(body, isFunction).ok && !(single && body !== body.toUpperCase());
  const r = nat.routeNatural(body, { isFunction, needsSecurity: (c) => FUNCTIONS.get(c)?.needsSecurity === true, companies: uni.length ? uni : null, strict });
  const prefixed = (choices: { command: string; label: string }[]): NlOutcome => ({ kind: "choices", choices: choices.map((c) => ({ ...c, command: prefix + c.command })) });

  // "AAPL GPP": two words in capitals look like a ticker and a mistyped code. Unless every word is understood, the grammar's own
  // error ("UNKNOWN FUNCTION: GPP") is the honest answer, not the company with the second word dropped.
  const codeLike = /^[A-Z][A-Z0-9.=^-]* [A-Z0-9]+$/.test(body);

  if ((r.kind === "command" || r.kind === "choices") && r.verify) {
    // Part of the name was not used, or there are only near misses: a listed company that matches every word wins.
    const [sd, remote] = await Promise.all([import("../gui/suggestData"), import("./nlRemote")]);
    const hits = await sd.remoteSearch(r.verify.phrase).catch(() => null);
    const found = hits && remote.pickRemote(r.verify.phrase, hits, r.verify.template);
    if (found?.kind === "command") return { ...found, command: prefix + found.command };
    if (codeLike) return { kind: "asis" };
    // The check could not be made, so the local answer is a guess: ask instead of opening what may be another company.
    if (!hits && r.kind === "command") return prefixed([{ command: r.command, label: "CLOSEST MATCH (NAME SEARCH IS DOWN)" }]);
  }
  if (r.kind === "command") return { ...r, command: prefix + r.command };
  if (r.kind === "choices") return prefixed(r.choices);
  if (r.kind === "error") return r;
  if (strict) return { kind: "asis" };

  if (r.lookup) {
    // Nothing local knew the name: ONE Yahoo name search (equities, ETFs, indexes).
    const { phrase, template } = r.lookup;
    const [sd, remote] = await Promise.all([import("../gui/suggestData"), import("./nlRemote")]);
    let hits;
    try {
      hits = await sd.remoteSearch(phrase);
    } catch {
      // Say what really failed: "UNKNOWN FUNCTION" here would blame the user's words for a search that was down.
      return single || codeLike ? { kind: "asis" } : { kind: "error", message: `NAME SEARCH IS DOWN, COULD NOT LOOK UP "${phrase.toUpperCase()}": TRY AGAIN OR TYPE THE TICKER` };
    }
    const found = remote.pickRemote(phrase, hits, template);
    if (found) return found.kind === "command" ? { ...found, command: prefix + found.command } : prefixed(found.choices);
  }
  if (single || codeLike) return { kind: "asis" };
  // Still nothing. A real sentence gets places to go; anything else ("xyzzy blorp") keeps the normal error.
  const choices = fallbackChoices(body, [...FUNCTIONS.values()]);
  return choices.length ? prefixed(choices) : r;
}
