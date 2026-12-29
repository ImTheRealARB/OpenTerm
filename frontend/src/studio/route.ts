/**
 * Where a function opens in the GUI shell (pure, so vitest covers it). The rule in one line: the chart stays in the main area. The
 * backtest and the paper account open below it, a company's page in a tab of its own, and everything else in the drawer over it.
 */
import { isPage } from "./pages";

const CHARTS = new Set(["GP", "GIP"]);
export const isChart = (fn: string | undefined): boolean => !!fn && CHARTS.has(fn);
/** Screens of the bottom panel. */
export const DOCK = ["BT", "ORD"] as const;
export const isDock = (fn: string | undefined): boolean => (DOCK as readonly (string | undefined)[]).includes(fn);

export interface RouteInput {
  /** Where the panel that asked is. */
  at: "main" | "drawer" | "dock";
  /** What that panel shows now (undefined = a new, empty tab). */
  current: string | undefined;
  /** The function asked for. */
  fn: string | undefined;
  main: number;
  mainFn: string | undefined;
  /** A main tab that shows a chart, if there is one. */
  chartTab: number | undefined;
}

/** "stay" = the panel that asked, "drawer" / "dock" = that panel, "page" = the symbol page's tab, a number = that main panel. */
export function route(r: RouteInput): "stay" | "drawer" | "dock" | "page" | number {
  const chart = isChart(r.mainFn) || !r.mainFn ? r.main : (r.chartTab ?? r.main);
  if (r.at !== "main") {
    // A chart asked for from the drawer or the bottom panel (Enter on a screener row) goes to the chart behind it.
    if (isChart(r.fn)) return chart;
    if (isDock(r.fn)) return r.at === "dock" ? "stay" : "dock";
    return r.at === "drawer" ? "stay" : "drawer";
  }
  // The bottom panel is there for every tab (an empty tab is filled first).
  if (isDock(r.fn) && r.current) return isDock(r.current) ? "stay" : "dock";
  // "See the chart" on a symbol page goes back to the chart's tab, so the page stays open.
  if (isPage(r.current) && isChart(r.fn)) return r.chartTab ?? "stay";
  // A full-page tab keeps its own navigation; only a chart is protected from being replaced.
  if (!isChart(r.current) || isChart(r.fn)) return "stay";
  return isPage(r.fn) ? "page" : "drawer";
}
