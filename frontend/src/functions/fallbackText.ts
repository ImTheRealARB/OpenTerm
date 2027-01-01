/**
 * The warning shown beside data that came from a fallback source. A source that was skipped for a reason worth saying (the backend's
 * `fallback_notes`, e.g. "KITE LOGIN EXPIRED: run KITE LOGIN") shows that reason; any other failed source shows the generic text.
 * Pure, so it is unit-tested without a browser.
 */
export function fallbackText(names: readonly string[], notes?: Readonly<Record<string, string>>): string {
  const parts: string[] = [];
  const plain: string[] = [];
  for (const n of names) {
    const why = notes?.[n];
    if (why) parts.push(`${why.toUpperCase()}, VIA FALLBACK`);
    else plain.push(n.toUpperCase());
  }
  if (plain.length) parts.push(`${plain.join(",")} DOWN, VIA FALLBACK`);
  return parts.join(" · ");
}

const NICE: Readonly<Record<string, string>> = { nse: "NSE", bse: "BSE", kite_cli: "Kite" };
const nice = (name: string): string => NICE[name] ?? (name.charAt(0).toUpperCase() + name.slice(1)).replace(/_/g, " ");

/** The same for GUI mode, as a sentence: "Kite login expired. Prices are from Yahoo." `login`: a login to Kite would bring its prices back. */
export function plainFallback(names: readonly string[], notes: Readonly<Record<string, string>> | undefined, source: string | null): { text: string; login: boolean } | null {
  if (!names.length) return null;
  const why = names.map((n) => {
    const note = notes?.[n]?.split(":")[0].toLowerCase();
    if (n === "kite_cli" && note) return /expired/.test(note) ? "Kite login expired" : /signed in/.test(note) ? "You are not signed in to Kite" : "Kite did not answer";
    return note ? note.charAt(0).toUpperCase() + note.slice(1) : `${nice(n)} did not answer`;
  });
  return { text: `${why.join(". ")}. Prices are from ${source ? nice(source) : "another source"}.`, login: /KITE LOG/.test(notes?.kite ?? "") || /SIGNED IN|EXPIRED/.test(notes?.kite_cli ?? "") };
}

/** One warning for a table of quotes (Q): the sources every row fell back from, each with its reason when the backend gave one. */
export function rowsFallbackText(rows: readonly { fallbackFrom?: readonly string[]; fallbackNotes?: Readonly<Record<string, string>> }[]): string {
  const names = new Set<string>();
  const notes: Record<string, string> = {};
  for (const r of rows) {
    for (const n of r.fallbackFrom ?? []) names.add(n);
    Object.assign(notes, r.fallbackNotes);
  }
  return fallbackText([...names], notes);
}
