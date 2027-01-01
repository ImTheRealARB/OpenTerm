import type { IChartApi } from "lightweight-charts";

/*
 * Where the price scale is. The chart settings of GUI mode can put it on the left. The library measures every x from the left edge of the
 * PLOT, not of the chart, so whatever is drawn or clicked over the chart has to add or take away the width of a scale on the left.
 */
/** The side of the main price scale. Series made without a scale of their own go to the one that is visible. */
export const mainSide = (chart: IChartApi): "left" | "right" => (chart.options().leftPriceScale.visible ? "left" : "right");
export const mainScale = (chart: IChartApi, pane = 0) => chart.priceScale(mainSide(chart), pane);
/** How far the plot starts from the chart's left edge: 0 unless the scale is there. */
export const plotLeft = (chart: IChartApi): number => (mainSide(chart) === "left" ? chart.priceScale("left").width() : 0);
