/**
 * The left toolbar: which drawing tools sit behind which button (pure data; `tools.test.ts` checks that every tool of the chart has
 * exactly one place, so a new tool cannot be forgotten here).
 */
import type { DrawKind } from "../chart/drawings";
import type { IconName } from "./icons";

export interface ToolGroup {
  name: string;
  /** Sections of the fly-out, each with its small heading. */
  sections: { title: string; tools: DrawKind[] }[];
}

export const TOOL_GROUPS: ToolGroup[] = [
  { name: "Trend tools", sections: [{ title: "Lines", tools: ["SEG", "INFO", "TREND", "RAY", "XLINE", "HLINE", "VLINE", "CROSS"] }, { title: "Channels", tools: ["PCHAN", "REGCH"] }, { title: "Pitchforks", tools: ["PITCHFORK"] }] },
  { name: "Gann and Fibonacci tools", sections: [{ title: "Fibonacci", tools: ["FIB", "FIBEXT", "FIBTIME", "FIBFAN"] }, { title: "Gann", tools: ["GANNFAN"] }] },
  { name: "Patterns", sections: [{ title: "Chart patterns", tools: ["XABCD"] }, { title: "Elliott waves", tools: ["ELLIOTT5", "ELLIOTTABC"] }] },
  { name: "Forecasting and measurement tools", sections: [{ title: "Forecasting", tools: ["LONG", "SHORT"] }, { title: "Measurers", tools: ["PRANGE", "DRANGE", "MEASURE"] }] },
  { name: "Geometric shapes", sections: [{ title: "Brushes", tools: ["BRUSH"] }, { title: "Shapes", tools: ["RECT", "ELLIPSE", "TRI", "PATH"] }] },
  { name: "Annotation tools", sections: [{ title: "Text and notes", tools: ["TEXT", "NOTE"] }, { title: "Arrows", tools: ["ARROWUP", "ARROWDN"] }] },
  { name: "Icons", sections: [{ title: "Icons", tools: ["ICON"] }] },
];

/** The icon of each tool. */
export const TOOL_ICON: Record<DrawKind, IconName> = {
  SEG: "trend", INFO: "info", TREND: "trendOn", RAY: "ray", XLINE: "xline", HLINE: "hline", VLINE: "vline", CROSS: "cross",
  PCHAN: "channel", REGCH: "channel", PITCHFORK: "pitchfork",
  FIB: "fib", FIBEXT: "fib", FIBTIME: "fibtime", FIBFAN: "fan", GANNFAN: "fan",
  XABCD: "pattern", ELLIOTT5: "wave", ELLIOTTABC: "wave",
  LONG: "long", SHORT: "short", PRANGE: "prange", DRANGE: "drange", MEASURE: "ruler",
  RECT: "rect", ELLIPSE: "ellipse", TRI: "triangle", PATH: "path", BRUSH: "brush", ICON: "smile",
  TEXT: "text", NOTE: "note", ARROWUP: "arrowUp", ARROWDN: "arrowDown",
};
