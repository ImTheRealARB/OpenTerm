/** CAL: results, dividends and board meetings that are coming for the companies you hold or watch, and the big economic releases. */
import { makeResearchPanel } from "./ResearchPanel";

export default makeResearchPanel({ fn: "calendar", api: "app", params: () => ({}), openRows: true });
