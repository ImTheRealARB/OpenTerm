import { SHELLS, type Shell } from "../settings/schema";

/**
 * Switching the interface mode in the words people really type: "GUI", "gui mode", "MODE GUI", "switch to terminal mode".
 * `SETTINGS MODE GUI` was the only command that worked. "GUI" opened a page for a company called GUI, and "MODE GUI" was an unknown function.
 *
 * Pure (no store), so vitest can run it. Both readers of the command line use it: `needsNatural` (so that a mode is never looked up as a
 * company name) and `execute` (which switches). The whole text must match: "terminal value" or "GUI US" keep their old meaning.
 */
const NAME = "(gui|terminal|keyboard)(?:[ -]only)?";
const SENTENCE = new RegExp(`^(?:(?:switch|change|go|set|open|use|show)(?: me)?(?: back)?(?: to)?(?: the)? )?${NAME}(?: mode)?$`);
const COMMAND = new RegExp(`^mode(?: to)? ${NAME}(?: mode)?$`);

/** The mode this text asks for, "?" for a bare `MODE` (the caller lists the choices), or null when it is about something else. */
export function modeWords(input: string): Shell | "?" | null {
  const text = input.trim().toLowerCase().replace(/\s+/g, " ");
  if (text === "mode") return "?";
  const name = (SENTENCE.exec(text) ?? COMMAND.exec(text))?.[1];
  return SHELLS.find((s) => s === name) ?? null;
}
