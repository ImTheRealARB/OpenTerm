/** What the GUI shell's buttons do. None has logic of its own: each runs a command, presses a panel key or edits the chart's arguments. */
import type { KeyboardEvent as KeyEvent } from "react";
import { execute } from "../command/execute";
import { info } from "../command/status";
import { commandInputRef, prefillCommand } from "../components/CommandLine";
import { DRAW_KINDS, type DrawKind } from "../chart/drawings";
import { parseGpArgs, serializeGp, type GpParsed } from "../functions/gpArgs";
import { dispatchPanelKey } from "../keys/panelKeys";
import { getSettings } from "../settings/runtime";
import { currentView, focusPanel, replaceView, workspace } from "../state/workspace";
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
