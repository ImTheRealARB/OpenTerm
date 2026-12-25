/** `TCS.NS COMP INFY.NS`: two to four companies side by side, one figure per row. COMP opens it when it is given other companies. */
import { compCompanies } from "./compArgs";
import { makeResearchPanel } from "./ResearchPanel";

const MAX_OTHERS = 3;

export default makeResearchPanel({
  fn: "compare",
  api: "company",
  usage: "USAGE: <SYM> COMP <SYM> [SYM] [SYM]   (2 TO 4 COMPANIES)",
  params: (p) => {
    const others = compCompanies(p.args);
    if (!p.security || !others.length || others.length > MAX_OTHERS) return null;
    return { symbols: [p.security.symbol, ...others].join(",") };
  },
});
