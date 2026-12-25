/** N TRENDS: the topics that today's headlines mention far more than those of the days before. Enter shows the headlines on a topic. */
import { navigate } from "../state/workspace";
import { makeResearchPanel } from "./ResearchPanel";

export default makeResearchPanel({
  fn: "news/trends",
  api: "app",
  params: () => ({}),
  onKey: (e, p, _d, _say, row) => {
    if (e.key !== "Enter" || typeof row?.topic !== "string") return false;
    navigate(p.panelId, { fn: "N", args: ["SECTION", "ALL", "SEARCH", ...row.topic.split(" ")] });
    return true;
  },
});
