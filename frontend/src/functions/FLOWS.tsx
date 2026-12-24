/** FLOWS: what foreign and Indian funds bought and sold today, and the futures and options they hold. */
import { makeResearchPanel } from "./ResearchPanel";

export default makeResearchPanel({ fn: "flows", api: "india", params: () => ({}) });
