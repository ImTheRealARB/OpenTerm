/**
 * GUI mode: the words inside tables in normal letters. Two rules, both only for that mode:
 *  - `plainName`: the names the boards and the home page print in capitals ("HANG SENG" becomes "Hang Seng").
 *  - `cellWords`: a sentence or a state in a table column ("PUBLIC HOLIDAYS (EXCHANGE MAY DIFFER)"). Only for columns that hold words; a code, a ticker
 *    or an id is never touched. The rule for sentences lives with the GUI shell (studio/plainText.ts), which puts itself here when it loads,
 *    so the terminal modes do not download it.
 */
import { plainPublisher, sourceOf } from "./plainSource";

const WORDY = new Set(
  "PERIOD AREA CITY COUNTRY CTRY DATE ENGINE EVENT EXPIRY IMPACT JOB REGION TIME UPDATED WHEN ACTION AGENCY BASIS DETAIL FREQ GROUP KIND MESSAGE NOTE PROVIDER PURPOSE ROLE SECTOR SIDE SOURCE SRC STATE STATUS STORED STYLE TYPE UPDATES WHAT YOU".split(" ").concat("AS OF", "IL RISK", "EXIT REASON", "TIME ET", "DATE IS", "STORED IN", "GUI MENU", "WHAT IT UNLOCKS", "Note", "Source", "Type", "Kind", "Status"),
);

let sentence: ((text: string) => string) | null = null;
const seen = new Map<string, string>(); // a repaint asks for the same few words again and again
export function setCellWords(fn: (text: string) => string): void {
  sentence = fn;
  seen.clear();
}

/** Columns that name where a row comes from: an id of the server, or a publisher in capitals. */
const FROM = new Set(["SOURCE", "SRC", "FEED", "VENUE", "PROVIDER", "PUBLISHER", "Source", "IV SRC"]);

/** The terms of a bond as its calculator names them (YAS: `CPN=4.5 MAT=...`), in words. */
const INPUTS: Record<string, string> = {
  CPN: "Coupon %", MAT: "Matures", FREQ: "Payments a year", SETTLE: "Settlement", DAYS: "Day count", FACE: "Face value", "PX (CLEAN)": "Price (clean)", YLD: "Yield %",
};

/** The label of a figure above a table: "CPN 4.500%" is "Coupon 4.500%" in GUI mode. */
const LABELS: Record<string, string> = { CPN: "Coupon", MAT: "Matures", CLEAN: "Clean price", SETTLE: "Settlement", "T (YEARS)": "Years left", "EXP MOVE (STRADDLE)": "Expected move (straddle)", "EXP MOVE (IV, 1 SD)": "Expected move (IV, 1 SD)", "DIV YIELD": "Dividend yield" };
export const labelWords = (label: string): string => (sentence && LABELS[label]) || label;

/** The title across a section band ("MAJOR HOLDERS"). */
export const bandWords = (text: string): string => (sentence && !/[a-z]/.test(text) ? sentence(text) : text);

/** The text of one cell. `title` is the column's real (capital) title. */
export function cellWords(title: string, text: string): string {
  if (sentence && title === "INPUT") return INPUTS[text] ?? sentence(text);
  if (!sentence || text.length < 2 || (!WORDY.has(title) && !FROM.has(title))) return text;
  const key = FROM.has(title) ? "\n" + text : text; // the same word can be a source in one column and a plain word in another
  let out = seen.get(key);
  if (out === undefined) {
    if (seen.size > 2000) seen.clear();
    const from = FROM.has(title) ? (sourceOf(text) ?? (/^[A-Z][A-Z .&-]+$/.test(text) ? plainPublisher(text) : null)) : null;
    seen.set(key, (out = from ?? sentence(text)));
  }
  return out;
}

const LOWER = new Set("BILL CATTLE COMPOSITE CRUDE GAS GASOLINE HOGS INDEX OIL YIELD".split(" "));
const CAPITALS = new Set("CBOE EMEA FTSE IBEX KOSPI RBOB STOXX TAIEX".split(" "));
const SHORT_NAMES = new Set(["DOW", "NAT"]);

/** "DOW JONES INDU" becomes "Dow Jones Industrial", "US 10Y YIELD" becomes "US 10Y yield". */
export function plainName(name: string): string {
  let first = true;
  return name.replace(/\bINDU$/, "INDUSTRIAL").replace(/(?<![A-Z0-9&/])[A-Z]+(?![A-Z0-9&/])/g, (w) => {
    const lower = LOWER.has(w) && !first;
    const word = !CAPITALS.has(w) && (w.length > 3 || SHORT_NAMES.has(w) || LOWER.has(w));
    first = false;
    return lower ? w.toLowerCase() : word ? w[0] + w.slice(1).toLowerCase() : w;
  });
}
