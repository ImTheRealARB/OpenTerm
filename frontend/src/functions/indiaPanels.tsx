/**
 * The Indian side of screens that already exist: FIL, HDS, OWN and ERN ask NSE when the company is Indian (or `ERN IN`), and WEI FUT is
 * the futures board. One command per idea: a user types `HDS` for any company and never has to know which exchange answers.
 * Server: /api/india/<fn> (backend/openterm/india/service.py).
 */
import { makeResearchPanel } from "./ResearchPanel";
import type { FunctionProps } from "./registry";

const words = (p: FunctionProps, from = 0): string => p.args.slice(from).join(" ");

export const FilingsIn = makeResearchPanel({ fn: "filings", api: "india", params: (p) => ({ symbol: p.security!.symbol, q: words(p) }) });
export const HoldersIn = makeResearchPanel({ fn: "holders", api: "india" });
export const InsidersIn = makeResearchPanel({ fn: "insiders", api: "india" });
/** `ERN IN` lists everybody, `ERN IN TCS` one company. */
export const ResultsIn = makeResearchPanel({ fn: "events", api: "india", openRows: true, params: (p) => ({ q: words(p, 1) }) });
export const FuturesBoard = makeResearchPanel({ fn: "futures", api: "india", params: () => ({}) });
