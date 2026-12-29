/** The charts on screen, for the side panel: ChartOverlay puts its props here, so the panel shows and changes the same chart. */
import type { BarRead, ChartOverlayProps } from "../chart/guiParts";
import { createStore } from "../state/store";

export const openCharts = createStore<ReadonlyMap<number, ChartOverlayProps>>(new Map());

/**
 * The bar under each chart's pointer, or its newest one. It changes with every mouse move, so it is only noted in `last`; the store, which
 * makes React render, follows while the data window is open (`watchBars`).
 */
export const bars = createStore<ReadonlyMap<number, BarRead>>(new Map());
const last = new Map<number, BarRead>();
let watched = false;
export function tellBar(panelId: number, b: BarRead): void {
  last.set(panelId, b);
  if (watched) bars.set(() => new Map(last));
}
/** Starts filling `bars`; returns the clean-up. */
export function watchBars(): () => void {
  watched = true;
  bars.set(() => new Map(last));
  return () => {
    watched = false;
  };
}
