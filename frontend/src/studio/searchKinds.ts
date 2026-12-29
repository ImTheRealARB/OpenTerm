/** The kinds above the search results (pure, so vitest covers it). */
import type { Suggestion } from "../command/cmdExtras";

export const KINDS = ["All", "Stocks", "Funds", "Futures", "Forex", "Crypto", "Indices", "Screens"] as const;
export type Kind = (typeof KINDS)[number];

/** The source's word for a security ("Equity", "ETF", "Cryptocurrency" ...) as one of our kinds; undefined when it is none of them. */
export function kindOf(type: string | null | undefined): Kind | undefined {
  const t = (type ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (/^(equity|stock|commonstock)/.test(t)) return "Stocks";
  if (/^(etf|etn|mutualfund|fund)/.test(t)) return "Funds";
  if (/^futures?/.test(t)) return "Futures";
  if (/^(currency|forex|fx)/.test(t)) return "Forex";
  if (/^crypto/.test(t)) return "Crypto";
  if (/^ind(ex|ices)/.test(t)) return "Indices";
  return undefined;
}

/** Is a suggestion listed under the chosen kind? A recent security has no known kind, so it is only under All. */
export function shows(kind: Kind, s: Suggestion): boolean {
  if (kind === "All") return true;
  if (kind === "Screens") return s.kind === "FUNC";
  return s.kind === "SEC" && kindOf(s.hit?.type) === kind;
}
