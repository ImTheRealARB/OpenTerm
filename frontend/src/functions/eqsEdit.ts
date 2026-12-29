/**
 * The screener page's buttons, as edits of the EQS filter text (pure; eqsEdit.test.ts). The text stays the one truth: a chip is one of
 * its terms, so what a click builds can be read, typed, saved in a layout and used in the other shells too.
 */
import { FUND_FIELDS, parseFilter, type Clause, type Market, type ParsedFilter } from "./eqsFilter";

/** Field -> its name on a chip and in the filter form. */
export const FIELD: Record<string, string> = {
  SECTOR: "Sector", INDUSTRY: "Industry", COUNTRY: "Country", NAME: "Name contains", PRICE: "Price", PCT: "Change %", CHG: "Change", VOL: "Volume", MCAP: "Market cap",
  RANK: "Size rank", IPO: "IPO year", ROE: "Return on equity %", MARGIN: "Net margin %", OPMARGIN: "Operating margin %", GROWTH: "Revenue growth %", DE: "Debt to equity",
  PE: "P/E", PB: "Price to book", YIELD: "Dividend yield %",
};
const INDIA_ONLY = ["PE", "PB", "YIELD"];
const US_ONLY = ["COUNTRY", "IPO"];
/** The fields a market's list has: no filter is offered that could only answer "nothing found". */
export const fieldsOf = (m: Market): string[] => Object.keys(FIELD).filter((f) => !(m === "IN" ? US_ONLY : INDIA_ONLY).includes(f));
export const isText = (field: string): boolean => ["SECTOR", "INDUSTRY", "COUNTRY", "NAME"].includes(field);

/** The filter as command words again: market, terms, sort. */
export function toArgs(f: Pick<ParsedFilter, "clauses" | "sort" | "market">): string[] {
  return [...(f.market === "IN" ? ["MARKET=IN"] : []), ...f.clauses.map((c) => c.text), ...(f.sort ? [`SORT=${f.sort.dir > 0 ? "+" : "-"}${f.sort.key}`] : [])];
}

/** Puts a term in: at `at` when a chip was edited, else at the end. */
export function withTerm(f: ParsedFilter, text: string, at?: number): string[] {
  const c = parseFilter([text]).clauses[0];
  return toArgs({ ...f, clauses: at === undefined ? [...f.clauses, c] : f.clauses.map((x, i) => (i === at ? c : x)) });
}
export const without = (f: ParsedFilter, at: number): string[] => toArgs({ ...f, clauses: f.clauses.filter((_, i) => i !== at) });

/** The other market's list: terms and a sort it has no figures for are left out. */
export function toMarket(f: ParsedFilter, market: Market): string[] {
  const ok = fieldsOf(market);
  return toArgs({ market, clauses: f.clauses.filter((c) => !fieldOf(c) || ok.includes(fieldOf(c)!)), sort: f.sort && (f.sort.key === "SYMBOL" || ok.includes(f.sort.key)) ? f.sort : null });
}

const fieldOf = (c: Clause): string | undefined => (c.kind === "rank" ? "RANK" : c.kind === "name" ? "NAME" : c.kind === "bare" ? undefined : c.field);
const title = (s: string) => s.replace(/(^|[\s-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

/** "Market cap > 10B", "Sector: Technology". */
export function chipText(c: Clause): string {
  if (c.kind === "bare") return title(c.value);
  if (c.kind === "text") return `${FIELD[c.field]}${c.neg ? " is not" : ":"} ${c.values.map(title).join(", ")}`;
  if (c.kind === "name") return `Name ${c.neg ? "without" : "contains"} ${c.value}`;
  const [, op, v] = /(>=|<=|!=|=|>|<)(.+)$/.exec(c.text)!;
  return `${FIELD[fieldOf(c)!]} ${op} ${v}`;
}
/** What the filter form starts with when a chip is clicked. */
export function chipForm(c: Clause): { field: string; op: string; value: string } {
  const m = /^([A-Z%_/]+)(>=|<=|!=|=|>|<)(.+)$/.exec(c.text);
  return m ? { field: m[1], op: m[2], value: isText(m[1]) ? m[3].toLowerCase() : m[3] } : { field: "SECTOR", op: "=", value: c.kind === "bare" ? c.value : "" };
}
/** A name of a list ("Oil & Gas Production") as a value: spaces become _, and it stops at a comma, which would mean "or". */
export const termValue = (s: string): string => s.trim().split(",")[0].replace(/\s+/g, "_").toUpperCase();

/** Grid column title -> sort key. A title that is not here cannot be sorted by. */
const SORT: Record<string, string> = { SYMBOL: "SYMBOL", NAME: "NAME", LAST: "PRICE", CHG: "CHG", "%CHG": "PCT", VOLUME: "VOL", "MKT CAP": "MCAP", IPO: "IPO", ...Object.fromEntries(FUND_FIELDS.map((f) => [f, f])) };
/** A click on a title: biggest first (names A to Z), then the other way round. Null when it cannot be sorted by. */
export function sortBy(f: ParsedFilter, column: string): string[] | null {
  const key = SORT[column];
  if (!key) return null;
  const now = sortedBy(f);
  const first = key === "SYMBOL" || key === "NAME" ? 1 : -1;
  return toArgs({ ...f, sort: { key: key as "PCT", dir: now.title === column ? (now.dir === 1 ? -1 : 1) : first } });
}
/** The column with the arrow. With no sort asked for, the list is by market cap. */
export function sortedBy(f: ParsedFilter): { title: string; dir: 1 | -1 } {
  const key = f.sort?.key ?? "MCAP";
  return { title: Object.keys(SORT).find((t) => SORT[t] === key)!, dir: f.sort?.dir ?? -1 };
}

export const PRESETS: { name: string; args: string }[] = [
  { name: "All US stocks", args: "" },
  { name: "Large companies", args: "MCAP>10B" },
  { name: "Up today", args: "PCT>3 VOL>1M SORT=PCT" },
  { name: "Down today", args: "PCT<-3 VOL>1M SORT=+PCT" },
  { name: "Most traded", args: "SORT=VOL" },
  { name: "Profitable and growing", args: "MCAP>2B MARGIN>10 GROWTH>10 ROE>15 SORT=ROE" },
  { name: "All Indian stocks", args: "MARKET=IN" },
  { name: "India: low P/E, high return", args: "MARKET=IN RANK<=500 PE<15 ROE>15 SORT=ROE" },
  { name: "India: high dividend", args: "MARKET=IN RANK<=500 YIELD>3 SORT=YIELD" },
];
/** The preset that is on: the same terms, in the same order. */
export const presetOf = (f: ParsedFilter): string | undefined => PRESETS.find((p) => toArgs(parseFilter(p.args.split(" ").filter(Boolean))).join(" ") === toArgs(f).join(" "))?.name;
