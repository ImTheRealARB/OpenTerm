/** What the GUI shell's buttons do. None has logic of its own: each runs a command, presses a panel key or edits the chart's arguments. */
import type { KeyboardEvent as KeyEvent } from "react";
import { execute } from "../command/execute";
import { info } from "../command/status";
import { commandInputRef, prefillCommand } from "../components/CommandLine";
import { DRAW_KINDS, type DrawKind } from "../chart/drawings";
import { parseGpArgs, serializeGp, type GpParsed } from "../functions/gpArgs";
import { marketApi } from "../net/marketApi";
import { lengthFor, rangeFor } from "./length";
import { dispatchPanelKey } from "../keys/panelKeys";
import { getSettings } from "../settings/runtime";
import { currentView, focusPanel, replaceView, workspace } from "../state/workspace";
import { openCharts } from "./charts";
import { mainId } from "./state";

/** For a box of controls inside or beside a panel: the panel's own keys (Enter, X, 1 ...) must not take what is meant for a field or a button. Shortcuts with Ctrl / Alt still work. */
export function keepKeys(e: KeyEvent): void {
  if (e.ctrlKey || e.altKey || e.metaKey || !(e.target as HTMLElement).closest("input, select, button, summary")) return;
  e.stopPropagation();
  if (e.key === "Escape") (e.target as HTMLElement).blur();
}

/** Runs command text as if typed while the main area had the focus (so its security is the one used). */
export function run(text: string): void {
  focusPanel(mainId());
  execute(text, { keepFn: true });
}

/** Opens the search box. It shows while its input has the focus (studio.css), so focusing it is all there is to do. */
export function openSearch(text?: string): void {
  focusPanel(mainId());
  if (text) prefillCommand(text);
  else commandInputRef.current?.focus();
}

/** The chart's parsed arguments, as GP itself reads them. */
export const chartArgs = (args: string[]): GpParsed => parseGpArgs([...args], getSettings().chart);

/** Changes the chart in the main area in place (range, candle length, type ...), like the chart's own keys do. */
export function editChart(fn: (p: GpParsed) => GpParsed): void {
  const id = mainId();
  focusPanel(id);
  replaceView(id, (v) => ({ ...v, args: serializeGp(fn(chartArgs(v.args)), getSettings().chart.type) }));
}

/**
 * Changes a chart's range or candle length, knowing how far back each length reaches for its symbol. What the user picked is kept; the
 * other one gives way when the two do not go together (Yahoo keeps 60 days of 5-minute candles), so there is a chart and not an error.
 */
function fitChart(panelId: number, fn: (p: GpParsed, limits?: Record<string, number>) => GpParsed): void {
  const now = workspace.get().panels[panelId];
  const symbol = now && currentView(now).security?.symbol;
  const set = (limits?: Record<string, number>) => {
    // The answer may come after the panel has moved on to something else.
    const p = workspace.get().panels[panelId];
    if (!p || currentView(p).fn !== "GP" || currentView(p).security?.symbol !== symbol) return;
    replaceView(panelId, (v) => {
      return { ...v, args: serializeGp(fn(chartArgs(v.args), limits), getSettings().chart.type) };
    });
  };
  // Without the limits the change is still made; the chart then says itself what it cannot draw.
  if (symbol) void marketApi.historyLimits(symbol).then((r) => set(r.intraday_days), () => set());
  else set();
}
/** Another candle length ("" = Auto). The range shrinks or grows when the length cannot fill it. */
export const chooseLength = (panelId: number, token: string): void =>
  fitChart(panelId, (p, limits) => ({ ...p, interval: token || undefined, range: rangeFor(p.range, token, limits) }));

/** Another range. A candle length that does not suit it goes back to Auto. The range that is on already is shown whole again. */
export function chooseRange(panelId: number, range: string): void {
  const v = currentView(workspace.get().panels[panelId]);
  const { range: now, interval } = chartArgs(v.args);
  if (now === range) return openCharts.get().get(panelId)?.showRange();
  if (!interval) return replaceView(panelId, (x) => ({ ...x, args: serializeGp({ ...chartArgs(x.args), range }, getSettings().chart.type) }));
  fitChart(panelId, (p, limits) => ({ ...p, range, interval: lengthFor(range, p.interval ?? "", limits) || undefined }));
}

/** Presses keys in the main panel, the same events a keyboard sends. Says so when the panel had no use for one. */
export function press(label: string, ...keys: string[]): void {
  const id = mainId();
  focusPanel(id);
  for (const key of keys) {
    if (!dispatchPanelKey(id, new KeyboardEvent("keydown", { key }))) return info(`${label.toUpperCase()}: NOT AVAILABLE WHILE THE CHART LOADS`);
  }
}

/** The letter GP's tool picker (W) gives each tool: digits, then letters without I and O. Same string as `TOOL_KEYS` in functions/GP.tsx. */
const TOOL_KEYS = "123456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export function startTool(kind: DrawKind): void {
  // Leave a tool that is half placed, if there is one (Escape has no use otherwise, so its answer is not checked).
  dispatchPanelKey(mainId(), new KeyboardEvent("keydown", { key: "Escape" }));
  press("Drawing", "w", TOOL_KEYS[DRAW_KINDS.indexOf(kind)]);
}

/** Shows a security in the main area: the chart keeps its range, type and indicators; an empty tab opens a chart. */
export function showSymbol(symbol: string): void {
  const id = mainId();
  focusPanel(id);
  const fn = currentView(workspace.get().panels[id]).fn;
  execute(fn ? symbol : `${symbol} GP`, { keepFn: true });
}
