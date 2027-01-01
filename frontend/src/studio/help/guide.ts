/** The list of functions for the help page, read from docs/GUIDE.md: the same text as the manual, so the two can never say different things. */
import text from "../../../../docs/GUIDE.md?raw";

export interface FnHelp {
  code: string;
  /** "Markets", "India" from the heading "Markets: India". */
  area: string;
  group: string;
  what: string;
  /** A command to try. */
  eg: string;
}
/** The rows of the tables under "Every function". */
export function readGuide(md: string): FnHelp[] {
  const out: FnHelp[] = [];
  let [area, group] = ["", ""];
  for (const line of md.slice(md.indexOf("\n## Every function"), md.indexOf("\n## Troubleshooting")).split(/\r?\n/)) {
    const head = /^### (?:([^:]+): )?(.+)$/.exec(line);
    if (head) [area, group] = [head[1] ?? head[2], head[2]];
    const row = /^\| `([A-Z0-9]+)` \| (.+?) \| (.+) \|$/.exec(line);
    // A "|" inside a cell is written "\|" in Markdown; links keep only their words.
    if (row) out.push({ code: row[1], area, group, what: row[2].replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\\\|/g, "|"), eg: /`([^`]+)`/.exec(row[3])?.[1].replace(/\\\|/g, "|") ?? "" });
  }
  return out;
}
export const GUIDE: FnHelp[] = readGuide(text);
