/** DEALS: the day's bulk and block deals at NSE, largest first. Words after the code search company and buyer names. */
import { makeResearchPanel } from "./ResearchPanel";

export default makeResearchPanel({ fn: "deals", api: "india", openRows: true, params: (p) => ({ q: p.args.join(" ") }) });
