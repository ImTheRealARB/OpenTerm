/**
 * The slot for the GUI shell's chart overlay (legend, right-click menu, settings window, drawing toolbar). The shell's own chunk fills
 * it (studio/ChartOverlay.tsx) and GP draws whatever is there, so GP never imports the shell and the other shells never download it.
 */
import type { ComponentType, ReactNode, RefObject } from "react";
import { settingsStore } from "../settings/runtime";
import { createStore, loadJSON, saveJSON, useStore } from "../state/store";
import type { BtRunFull, Envelope, Quote, ScreenerPayload } from "../net/types";
import type { ParsedFilter } from "../functions/eqsFilter";
import type { GpParsed } from "../functions/gpArgs";
import type { FunctionProps } from "../functions/registry";
import type { ChartHandle, ChartPlace } from "./ChartView";
import type { Dir } from "./undo";
import { ICON_DEFAULT, type DPoint, type Drawing, type DrawKind } from "./drawings";

/** What the chart says about the bar under the pointer (or the newest one). A brick chart has only `brick`. */
export interface BarRead {
  date: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  /** Change against the bar before, NaN for the first bar. */
  chg: number;
  pct: number;
  /** Event letters of the bar ("[E | D]"), or "". */
  event: string;
  brick?: { text: string; up: boolean };
  /** Values of each indicator at this bar, by its key. */
  studies: Record<string, { v: number | null; color: string }[]>;
}

export interface StudyRow {
  key: string;
  label: string;
  hidden: boolean;
}

export interface ChartOverlayProps {
  panelId: number;
  symbol: string;
  p: GpParsed;
  /** The bars' own candle length ("1d"), once they are loaded. */
  interval?: string;
  source?: string | null;
  asOf?: number;
  stale: boolean;
  live: boolean;
  loading: boolean;
  /** Everything else GP wants to say (errors, replay, cone ...), as it says it in the other shells. */
  notices: ReactNode;
  /** Set when the usual source did not give the prices: what happened, and whether a login to Kite would help. */
  fallback: { text: string; login: boolean } | null;
  studies: StudyRow[];
  drawings: Drawing[];
  selected: Drawing | null;
  /** The drawing being placed: points placed so far and points it takes. */
  placing: { kind: DrawKind; done: number; need: number } | null;
  armed: boolean;
  chart: RefObject<ChartHandle | null>;
  /** GP calls this for every bar the pointer moves to. The overlay sets it and writes its text directly, without a React render. */
  onBar: RefObject<((b: BarRead) => void) | null>;
  hideStudy(key: string): void;
  removeStudies(keys: string[]): void;
  saveDrawings(next: Drawing[]): void;
  select(id: string | null): void;
  /** Asks for the text (or the name) of a drawing. */
  rename(d: Drawing): void;
  alertAt(price: number): void;
  /** A line drawn by hand (BRUSH), finished. The tool stays on for the next one. */
  placeStroke(pts: DPoint[]): void;
  /** Steps back or forward through the changes of this chart; `steps` says how many there are each way. */
  step(dir: Dir): void;
  steps: { undo: number; redo: number };
  /** Whether the newest bar is out of view, and whether the price scale follows the bars. */
  place: ChartPlace;
  /** Shows the chosen range whole again, after zooming or scrolling. */
  showRange: () => void;
}

/** A number was typed on a chart: the shell opens its box for a candle length with it (the other shells use 1 to 8 for the range). */
export const typedLength = createStore<{ panelId: number; text: string } | null>(null);

const MAGNET = "openterm.studio.magnet";
/** The magnet of the drawing toolbar: on = points snap to candle prices. Kept in this browser. */
export const magnet = createStore(loadJSON<unknown>(MAGNET, false) === true);
export function toggleMagnet(): void {
  magnet.set((on) => !on);
  saveJSON(MAGNET, magnet.get());
}

/** The symbol the ICON tool puts on the chart, chosen in the shell's icon list. */
export const iconPick = createStore(ICON_DEFAULT);

export const chartOverlay = createStore<ComponentType<ChartOverlayProps> | null>(null);

/** What the backtest screen (BT) hands to the GUI shell: an open run and the views it can show. */
export interface TesterProps {
  panelId: number;
  run: BtRunFull;
  views: readonly string[];
  view: string;
  onView(view: string): void;
}
/** What the stock screener (EQS) hands over: the filter as it was understood, and the list it runs on. */
export interface ScreenerBarProps {
  panelId: number;
  filter: ParsedFilter;
  env: Envelope<ScreenerPayload> | null;
  matches: number;
  loading: boolean;
  /** Where the ratios come from, or that they are still loading. */
  note: string | null;
  /** The set of columns on show. */
  cols: ColumnSet;
  onCols(c: ColumnSet): void;
}
export type ColumnSet = "overview" | "ratios";
/** What the company page (DES) hands over for its large chart. */
export interface SymbolChartProps {
  symbol: string;
  quote: Envelope<Quote> | undefined;
  /** Goes up by one on every refresh (F5). */
  reload: number;
}

/** Parts of other screens that the GUI shell draws its own way. Filled by the shell's chunk, like `chartOverlay`. */
export interface GuiViews {
  trade: ComponentType<FunctionProps>;
  tester: ComponentType<TesterProps>;
  screener: ComponentType<ScreenerBarProps>;
  symbolChart: ComponentType<SymbolChartProps>;
  /** `part` opens the help at its list of functions (FUNC) or its shortcuts (SHORTCUTS). */
  help: ComponentType<FunctionProps & { part?: "functions" | "keys" }>;
  /** `onKeys` shows the SETTINGS panel itself, which has the shortcut editor. */
  settings: ComponentType<{ onKeys: () => void }>;
  /** The same page, opened at its keys (`APIKEYS FINNHUB`) or its logins (`KITE LOGIN`). */
  keys: ComponentType<FunctionProps>;
  logins: ComponentType<FunctionProps>;
}
export const guiViews = createStore<Partial<GuiViews>>({});

/** The GUI shell's version of a part, or undefined in the other shells (they draw their own). */
export function useGuiView<K extends keyof GuiViews>(name: K): GuiViews[K] | undefined {
  const gui = useStore(settingsStore, (s) => s.shell === "gui");
  const view = useStore(guiViews, (v) => v[name]);
  return gui ? (view as GuiViews[K] | undefined) : undefined;
}
