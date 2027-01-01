/**
 * The GUI shell's own state: which panel is the drawer and which the bottom panel, what the side panel shows, and where a function opens.
 *
 * The drawer and the bottom panel ("dock") are ORDINARY workspace panels that this shell draws in a place of their own instead of in the layout.
 * So saving a layout, closing, history, link groups and the keyboard all work on them with no extra code, and switching to another
 * shell simply shows each as one more tile.
 */
import { fail } from "../command/status";
import { closePanel, currentView, focusPanel, navigate, panelOrder, setLayoutListener, setPanelRouter, splitOrSay, workspace, type WorkspaceState } from "../state/workspace";
import { createStore, loadJSON, saveJSON, useStore } from "../state/store";
import { onPage } from "./pages";
import { isChart, route } from "./route";

interface StudioState {
  /** Panel shown in the drawer, or null. Read it through `drawerId`, which checks that the panel still exists. */
  drawer: number | null;
  /** Panel shown below the chart, or null. Read it through `dockId`. */
  dock: number | null;
  /** The bottom panel's height in px. */
  dockHeight: number;
  /** The panel in the main area. Read it through `mainId`. */
  main: number;
  /** The panel on the right, or null when it is closed. */
  side: Side | null;
  /** Its width in px. */
  width: number;
}
export const SIDES = ["watch", "alerts", "objects", "order"] as const;
export type Side = (typeof SIDES)[number];
export const SIDE_WIDTH = { min: 240, max: 640, start: 300 };
export const DOCK_HEIGHT = { min: 140, max: 900, start: 320 };

/** Saved text can be old (until step 4 `side` was true / false) or damaged: a field that is not valid gets its default. */
export function cleanStudio(raw: unknown): StudioState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const side = r.side === false || r.side === null ? null : (SIDES as readonly unknown[]).includes(r.side) ? (r.side as Side) : "watch";
  const size = (v: unknown, b: { min: number; max: number; start: number }) => (typeof v === "number" && v >= b.min && v <= b.max ? v : b.start);
  const panel = (v: unknown) => (typeof v === "number" ? v : null);
  return { drawer: panel(r.drawer), dock: panel(r.dock), dockHeight: size(r.dockHeight, DOCK_HEIGHT), main: panel(r.main) ?? 1, side, width: size(r.width, SIDE_WIDTH) };
}
const KEY = "openterm.studio";
export const studio = createStore<StudioState>(cleanStudio(loadJSON<unknown>(KEY, null)));
studio.subscribe(() => saveJSON(KEY, studio.get()));

/** The drawer's panel, or null. The last panel left is never the drawer: the main area must always show something. */
export function drawerId(w: WorkspaceState = workspace.get(), s: StudioState = studio.get()): number | null {
  const order = panelOrder(w);
  return s.drawer !== null && order.length > 1 && order.includes(s.drawer) ? s.drawer : null;
}

/** The bottom panel's panel, or null. The same rule: with the drawer open too, a third panel must be left for the main area. */
export function dockId(w: WorkspaceState = workspace.get(), s: StudioState = studio.get()): number | null {
  const order = panelOrder(w);
  const drawer = drawerId(w, s);
  return s.dock !== null && s.dock !== drawer && order.length > (drawer === null ? 1 : 2) && order.includes(s.dock) ? s.dock : null;
}

/** The panels of the main area (its tabs), in order. */
export const mainPanels = (w: WorkspaceState = workspace.get(), s: StudioState = studio.get()): number[] => {
  const aside = [drawerId(w, s), dockId(w, s)];
  return panelOrder(w).filter((id) => !aside.includes(id));
};

/** The panel in the main area: the last main panel that had the focus, else the first one that is not the drawer. */
export function mainId(w: WorkspaceState = workspace.get(), s: StudioState = studio.get()): number {
  const order = mainPanels(w, s);
  return order.includes(s.main) ? s.main : order[0];
}

export function useDrawerId(): number | null {
  const s = useStore(studio, (v) => v);
  return useStore(workspace, (w) => drawerId(w, s));
}
export function useDockId(): number | null {
  const s = useStore(studio, (v) => v);
  return useStore(workspace, (w) => dockId(w, s));
}
export function useMainId(): number {
  const s = useStore(studio, (v) => v);
  return useStore(workspace, (w) => mainId(w, s));
}

/** The chart (panel id) whose settings window is open, or null. */
export const settingsFor = createStore<number | null>(null);

/** Opens a side panel, or closes it when it is the open one. */
export const toggleSide = (side: Side): void => studio.set((s) => ({ ...s, side: s.side === side ? null : side }));
/** The drawer and the side panel share one place, so opening this one closes the other. */
export const openSide = (side: Side): void => {
  closeDrawer();
  studio.set((s) => ({ ...s, side }));
};
export const setSideWidth = (w: number): void => studio.set((s) => ({ ...s, width: Math.round(Math.min(SIDE_WIDTH.max, Math.max(SIDE_WIDTH.min, w))) }));

/** The drawer's or the bottom panel's panel, made when there is none. Null when the panel limit is reached (the status line says so). */
function ensure(place: "drawer" | "dock"): number | null {
  const have = place === "drawer" ? drawerId() : dockId();
  if (have !== null) return have;
  const main = mainId();
  focusPanel(main); // the new panel starts with the chart's security
  const id = splitOrSay("v", fail);
  if (id !== null) studio.set((s) => ({ ...s, main, [place]: id }));
  return id;
}

/** The tab of the symbol page: the one that is open, else a new one. */
export function pageTab(): number | null {
  const w = workspace.get();
  const open = mainPanels(w).find((id) => onPage(w.panels[id].views.slice(0, w.panels[id].pos + 1).map((v) => v.fn)));
  if (open !== undefined) return open;
  focusPanel(mainId());
  const id = splitOrSay("v", fail);
  if (id !== null) studio.set((s) => ({ ...s, main: id }));
  return id;
}

function closeAside(place: "drawer" | "dock"): void {
  const id = place === "drawer" ? drawerId() : dockId();
  if (id === null) return;
  const main = mainId();
  studio.set((s) => ({ ...s, [place]: null, main }));
  closePanel(id);
  focusPanel(main);
}
export const closeDrawer = (): void => closeAside("drawer");
export const closeDock = (): void => closeAside("dock");
/** Brings a screen up in the bottom panel as it was left there (an open backtest stays open), or runs `fresh` when it was not there yet. */
export function showDock(fn: string, fresh: () => void): void {
  const id = dockId();
  const p = id === null ? undefined : workspace.get().panels[id];
  const views = p?.views.slice(0, p.pos + 1) ?? [];
  const last = views.filter((v) => v.fn === fn).pop();
  if (id === null || !last) return fresh();
  if (views[views.length - 1] === last) return void focusPanel(id);
  navigate(id, last, true);
}
export const setDockHeight = (h: number): void => studio.set((s) => ({ ...s, dockHeight: Math.round(Math.min(DOCK_HEIGHT.max, Math.max(DOCK_HEIGHT.min, h))) }));

/** Turns the drawer or the bottom panel into a tab of its own and shows it. */
function toTab(place: "drawer" | "dock"): void {
  const id = place === "drawer" ? drawerId() : dockId();
  if (id === null) return;
  studio.set((s) => ({ ...s, [place]: null, main: id }));
  focusPanel(id);
}
export const drawerToTab = (): void => toTab("drawer");
export const dockToTab = (): void => toTab("dock");

/** Where a function asked for from panel `from` opens (installed as the workspace's router while this shell shows). */
function routeFrom(from: number, fn: string | undefined): number | null {
  const w = workspace.get();
  const chartTab = mainPanels(w).find((id) => isChart(currentView(w.panels[id]).fn));
  const at = from === drawerId(w) ? "drawer" : from === dockId(w) ? "dock" : "main";
  const to = route({ at, current: currentView(w.panels[from]).fn, fn, main: mainId(w), mainFn: currentView(w.panels[mainId(w)]).fn, chartTab });
  return to === "stay" ? from : to === "page" ? pageTab() : typeof to === "string" ? ensure(to) : to;
}

/**
 * Forgets a drawer or a bottom panel that is gone (closed with Alt+W, say). A new panel takes the lowest free number, so a number that was kept
 * would turn the next new tab into an empty drawer.
 */
function forgetClosed(): void {
  const { panels } = workspace.get();
  const { drawer, dock } = studio.get();
  const gone = (id: number | null) => id !== null && !panels[id];
  if (gone(drawer) || gone(dock)) studio.set((s) => ({ ...s, drawer: gone(drawer) ? null : drawer, dock: gone(dock) ? null : dock }));
}

/** Called while the shell is on screen; returns the clean-up. */
export function startStudio(): () => void {
  setPanelRouter(routeFrom);
  // Focusing a main panel (a tab click, Alt+1..9) makes it the one on show.
  const follow = () => {
    forgetClosed();
    const f = workspace.get().focus;
    if (f !== drawerId() && f !== dockId() && f !== studio.get().main) studio.set((s) => ({ ...s, main: f }));
  };
  follow();
  const off = workspace.subscribe(follow);
  // The panels of a saved layout are all tabs: the numbers of the drawer and the bottom panel belonged to the panels before.
  setLayoutListener(() => studio.set((s) => ({ ...s, drawer: null, dock: null })));
  return () => {
    off();
    setLayoutListener(null);
    setPanelRouter(null);
  };
}
