/**
 * What to offer when a sentence was not understood ("explain options", "stocks at 52 week high"): the functions whose title shares
 * its words, a news search, and the AI panel. Pure (the caller passes the function list), so vitest runs it in Node.
 *
 * These are choices, never run without a second Enter: the reading is a guess, and AI may cost money on the user's own key.
 */
import type { DirEntry } from "../functions/funcDirectory";
import { shortPurpose } from "../functions/funcDirectory";
import { COMMON_WORDS, FILLER } from "./nlWords";

const wordsOf = (s: string): string[] => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
/** "yields" and "yield" are the same word here. */
const stem = (w: string): string => (w.length > 3 ? w.replace(/s$/, "") : w);

const MAX_FUNCTIONS = 3;

export function fallbackChoices(text: string, functions: readonly DirEntry[]): { command: string; label: string }[] {
  const typed = wordsOf(text);
  const subject = new Set(typed.filter((w) => !FILLER.has(w) && w.length > 2).map(stem));
  const scored = functions
    .map((f) => ({ f, score: new Set(wordsOf(shortPurpose(f.title)).map(stem).filter((w) => subject.has(w))).size }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_FUNCTIONS);
  // No English word and no function word: not a sentence, so the usual error is the honest answer.
  if (!scored.length && !typed.some((w) => COMMON_WORDS.has(w))) return [];
  const has = (code: string): boolean => functions.some((f) => f.code === code);
  const said = text.trim().replace(/\s+/g, " ");
  return [
    ...scored.map(({ f }) => ({ command: f.code, label: shortPurpose(f.title) })),
    ...(has("N") && subject.size ? [{ command: `N ${[...typed.filter((w) => !FILLER.has(w))].join(" ").toUpperCase()}`, label: "SEARCH THE NEWS" }] : []),
    ...(has("AI") ? [{ command: `AI ${said}`, label: "ASK THE AI (NEEDS A KEY)" }] : []),
  ];
}

/** The part of `why` after the command: what could not be done, or which company Yahoo's search found. "" when there is none. */
export function noteOf(why: string | undefined): string {
  const notes = (why ?? "").split(" · ").slice(1);
  return notes.length ? ` · ${notes.join(" · ").toUpperCase()}` : "";
}
