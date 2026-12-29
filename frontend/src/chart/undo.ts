/**
 * Undo and redo for a chart (GP). Pure data here; GP records the steps and applies them.
 *
 * A step holds only what changed (which drawings, or the chart's settings), never the whole list of drawings. Two charts of the same
 * security share one list, so putting back an old copy of the list would also take away what was drawn on the other chart since.
 */
import type { Drawing } from "./drawings";

/** One drawing before and after. Absent = it did not exist. `at` = its place in the list, so a removed one returns to the same layer. */
export interface DrawChange {
  id: string;
  at: number;
  from?: Drawing;
  to?: Drawing;
}
export interface Step {
  draw?: DrawChange[];
  /** The chart's arguments (range, candle length, type, indicators ...). */
  args?: { from: string[]; to: string[] };
}
export type Dir = "undo" | "redo";

const same = (a: Drawing | undefined, b: Drawing | undefined): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

export function drawingChanges(from: readonly Drawing[], to: readonly Drawing[]): DrawChange[] {
  const out: DrawChange[] = [];
  const after = new Map(to.map((d) => [d.id, d]));
  from.forEach((d, at) => {
    const n = after.get(d.id);
    if (!same(d, n)) out.push({ id: d.id, at, from: d, to: n });
  });
  const before = new Set(from.map((d) => d.id));
  to.forEach((d, at) => {
    if (!before.has(d.id)) out.push({ id: d.id, at, to: d });
  });
  return out;
}

/** Applies a step to the list. A drawing that something else has changed since is left alone: its newer state wins. */
export function applyChanges(list: readonly Drawing[], changes: readonly DrawChange[], dir: Dir): Drawing[] {
  const out = [...list];
  for (const c of changes) {
    const [now, want] = dir === "undo" ? [c.to, c.from] : [c.from, c.to];
    const i = out.findIndex((d) => d.id === c.id);
    if (!same(out[i], now)) continue;
    if (i < 0) out.splice(Math.min(c.at, out.length), 0, want!);
    else if (want) out[i] = want;
    else out.splice(i, 1);
  }
  return out;
}

const LIMIT = 100;
interface Steps {
  /** What the steps belong to. Another security starts with none. */
  symbol: string;
  past: Step[];
  next: Step[];
}
/** By panel, outside React: a chart that goes behind another tab is unmounted, and must still know its steps when it returns. */
const byPanel = new Map<number, Steps>();

export function stepsOf(panelId: number, symbol: string): Steps {
  let s = byPanel.get(panelId);
  if (s?.symbol !== symbol) byPanel.set(panelId, (s = { symbol, past: [], next: [] }));
  return s;
}
export function record(s: Steps, step: Step): void {
  s.past.push(step);
  if (s.past.length > LIMIT) s.past.shift();
  s.next.length = 0; // a new change ends what could be redone
}
/** Takes the next step to apply and moves it to the other pile. */
export function take(s: Steps, dir: Dir): Step | undefined {
  const [from, to] = dir === "undo" ? [s.past, s.next] : [s.next, s.past];
  const step = from.pop();
  if (step) to.push(step);
  return step;
}

/** The charts on screen: Ctrl+Z and Ctrl+Y (App.tsx) reach the focused one here. Returns false when that panel is no chart. */
const charts = new Map<number, (dir: Dir) => void>();
export function registerUndo(panelId: number, fn: (dir: Dir) => void): () => void {
  charts.set(panelId, fn);
  return () => {
    if (charts.get(panelId) === fn) charts.delete(panelId);
  };
}
export function stepChart(panelId: number, dir: Dir): boolean {
  const fn = charts.get(panelId);
  fn?.(dir);
  return !!fn;
}

/**
 * Charts of the same security share one stored list. Each chart saves the whole list, so without this a drawing made on one would be
 * lost as soon as the other one saves. A chart that changes the list tells the others; they show it and do not save it again.
 */
const latest = new Map<string, { list: Drawing[]; at: number }>();
const listeners = new Set<(symbol: string, list: Drawing[], from: number) => void>();
export function shareDrawings(symbol: string, list: Drawing[], from: number): void {
  latest.set(symbol, { list, at: performance.now() });
  for (const fn of listeners) fn(symbol, list, from);
}
/**
 * The list another chart changed around the time a load was sent (`since`), or null. A change is saved 0.4 s later, so the server's
 * answer to that load can still be the list from before it.
 */
export function sharedSince(symbol: string, since: number): Drawing[] | null {
  const l = latest.get(symbol);
  return l && l.at > since - 2000 ? l.list : null;
}
export function onDrawings(fn: (symbol: string, list: Drawing[], from: number) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
