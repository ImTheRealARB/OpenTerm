/** `TCS.NS COMP INFY.NS`: two to four companies side by side, one figure per row. COMP opens it when it is given other companies. */
import { makeResearchPanel } from "./ResearchPanel";

const MAX_OTHERS = 3;

export default makeResearchPanel({
  fn: "compare",
  api: "company",
  usage: "USAGE: <SYM> COMP <SYM> [SYM] [SYM]   (2 TO 4 COMPANIES)",
  params: (p) => {
    // "VS" and commas are what people type between names; neither is a company.
    const others = p.args.flatMap((a) => a.split(",")).map((a) => a.trim().toUpperCase()).filter((a) => a && a !== "VS");
    if (!p.security || !others.length || others.length > MAX_OTHERS) return null;
    return { symbols: [p.security.symbol, ...others].join(",") };
  },
});
