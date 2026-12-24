/** MF (alone) and MF RANK: every kind of Indian fund, then the funds of one kind ranked by return. Enter goes one step deeper. */
import { navigate } from "../state/workspace";
import { makeResearchPanel } from "./ResearchPanel";

export default makeResearchPanel({
  fn: "world/mfrank",
  api: "app",
  params: (p): Record<string, string> => {
    const q = p.args.filter((a) => a.toUpperCase() !== "RANK").join(" ");
    return q ? { q } : {};
  },
  onKey: (e, p, _d, _say, row) => {
    if (e.key !== "Enter" || !row) return false;
    if (typeof row.code === "string") navigate(p.panelId, { fn: "MF", args: [row.code] });
    else if (typeof row.category === "string") navigate(p.panelId, { fn: "MF", args: ["RANK", ...row.category.replace(/ Fund$/, "").split(" ")] });
    return true;
  },
});
