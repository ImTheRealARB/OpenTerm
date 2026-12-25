/** JRNL TAX [YEAR]: Indian capital gains per lot sold, from the trades in the journal (`backend/openterm/journal/tax.py`). */
import { navigate } from "../state/workspace";
import { VIEWS } from "./journalModel";
import { makeResearchPanel } from "./ResearchPanel";

export default makeResearchPanel({
  fn: "journal/tax",
  api: "app",
  params: (p): Record<string, string> => (p.args[1] ? { year: p.args[1].replace("/", "-") } : {}),
  // The journal's own keys and buttons keep working here: 1-5 and I go back to its views.
  onKey: (e, p) => {
    const view = e.key.toLowerCase() === "i" ? "IMPORT" : VIEWS[Number(e.key) - 1];
    if (!view) return false;
    navigate(p.panelId, { fn: "JRNL", args: [view] });
    return true;
  },
});
