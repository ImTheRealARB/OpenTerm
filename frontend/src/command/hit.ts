/**
 * Where a suggestion matches what was typed, so the list can print those letters in bold ("ear" in "EARNings").
 * Only the start of a word counts, the same rule a reader uses to scan the list; no match returns null.
 */
export function splitHit(text: string, typed: string): [before: string, hit: string, after: string] | null {
  const q = typed.trim().split(/\s+/).pop()?.toLowerCase() ?? "";
  if (!q) return null;
  const low = text.toLowerCase();
  for (let at = low.indexOf(q); at >= 0; at = low.indexOf(q, at + 1)) {
    if (at === 0 || !/[a-z0-9]/.test(low[at - 1])) return [text.slice(0, at), text.slice(at, at + q.length), text.slice(at + q.length)];
  }
  return null;
}
