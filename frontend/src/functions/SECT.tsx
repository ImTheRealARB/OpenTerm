/** SECT: return of each sector over six periods, for India or the US. */
import { makeResearchPanel } from "./ResearchPanel";

export default makeResearchPanel({
  fn: "sectors",
  api: "india",
  usage: "USAGE: SECT [IN|US]",
  params: (p) => {
    const market = (p.args[0] ?? "IN").toUpperCase();
    return market === "IN" || market === "US" ? { market } : null;
  },
});
