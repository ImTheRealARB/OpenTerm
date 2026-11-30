/** CUST (Phase 29 gaps): customer-concentration facts from SEC company facts, dated and sourced.
 *  Most companies tag each customer's share with XBRL dimensions that SEC's companyfacts API drops, so the panel often
 *  says plainly that SEC data lacks it (the backend, fund/custconc.py, explains why on screen). */
import { makeResearchPanel } from "./ResearchPanel";

export default makeResearchPanel({
  fn: "cust",
  api: "fund",
  usage: "USAGE: <SYM> CUST",
  keys: "ENTER OPENS THE FILING",
  params: (p) => (p.security ? { symbol: p.security.symbol } : null),
});
