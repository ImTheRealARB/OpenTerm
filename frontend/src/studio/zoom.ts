/** Box zoom: the chart that waits for a box, and the way back out of each box. */
import type { ChartWindow } from "../chart/ChartView";
import type { ChartOverlayProps } from "../chart/guiParts";
import { createStore } from "../state/store";
import { openCharts } from "./charts";
import { mainId } from "./state";
import { press } from "./actions";

/** The chart (panel id) that a box can be drawn on now, or null. */
export const boxZoom = createStore<number | null>(null);

/** What each chart showed before its boxes, newest last. A view belongs to the bars it was taken from. */
const before = new Map<number, { bars: string; views: ChartWindow[] }>();
const barsOf = (c: ChartOverlayProps) => [c.symbol, c.p.range, c.interval, c.p.type].join("|");

export function zoomed(c: ChartOverlayProps): void {
  const view = c.chart.current?.view();
  if (!view) return;
  const old = before.get(c.panelId);
  before.set(c.panelId, { bars: barsOf(c), views: old?.bars === barsOf(c) ? [...old.views, view] : [view] });
}

/** Back out of the last box; without one, a step out like the "-" key. */
export function zoomOut(): void {
  const c = openCharts.get().get(mainId());
  const old = c && before.get(c.panelId);
  const view = old && old.bars === barsOf(c) ? old.views.pop() : undefined;
  if (view) c!.chart.current?.show(view);
  else press("Zoom", "-");
}
