/**
 * Price chart core used by every chart panel (GP, FRED, ECO, BT, MF, PRED, PERF CHART ...). Canvas rendering via
 * TradingView Lightweight Charts (Apache-2.0, attribution shown in GP's status line and README).
 * Live ticks update the last bar in place.
 *
 * This file is the PLAIN chart: candles / line / area types, volume, compare line, a lower pane, the readout,
 * pan / zoom / crosshair and live ticks. Everything only GP needs (indicators in a Web Worker, drawings,
 * markers, extra-symbol panes, alert lines, click-to-pick) lives in `gpLayer.ts` and switches on only when a
 * caller passes the `gp` prop. Callers without it (FRED, BT ...) get none of that code running.
 */
import "../components/dataColors.css";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import {
  AreaSeries, BarSeries, BaselineSeries, CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries, LineType,
  PriceScaleMode, TickMarkType, createChart,
  type IChartApi, type ISeriesApi, type SeriesType, type Time, LineStyle, createTextWatermark, type IPriceLine,
} from "lightweight-charts";
import { dateCase, fmtBig, isFx, priceOf, rateDigits } from "../format";
import { gauges } from "../perf/metrics";
import { displayVersion } from "../settings/runtime";
import { useStore } from "../state/store";
import { mainScale, mainSide, plotLeft } from "./plot";
import { toTime, themeColors, type BarData } from "./chartBase";
import { useGpLayer, type GpLayerProps, type GpOps } from "./gpLayer";

import { brickCount, brickDir, brickPrice, brickText, brickTime, buildBricks, type BrickResult } from "./bricks";
import { CHART_TYPES, isOhlcType, type ChartType } from "./chartTypes";
import { brickNote, isBrickType, volCandleNote } from "./brickNote";
import { logicalToTime, timeToLogical, type DPoint } from "./drawings";
import { INTERVAL_S } from "./intervals";
import { onLink, publishLink } from "./linkBus";
import { PnfView, VolCandleView, type PnfData, type VolCandleData } from "./customSeries";
import { heikinAshi } from "./heikin";

export { CHART_TYPES, INTERVAL_S };
export type { ChartType };

export type { BarData };
// The GP-only types moved to gpLayer.ts; re-exported so importers keep working.
import { withLook, type ChartLook } from "./look";
import type { BarRead } from "./guiParts";
export type { DrawState, ChartMarkerEvent, CustomItem, GpLayerProps } from "./gpLayer";

export interface ChartHandle {
  /** Bar index under the keyboard crosshair (the last bar when it is off). */
  crosshairIndex(): number;
  pan(bars: number): void;
  zoom(factor: number): void;
  crosshair(on: boolean): void;
  crosshairStep(delta: number): void;
  live(price: number, timeMs: number, dayVolume: number | null): void;
  /** Price an alert key should use: the keyboard crosshair bar's close when it is on, else the last price (null before any bar). */
  alertPrice(): number | null;
  /** The last price (live ticks included), or null. */
  lastPrice(): number | null;
  /** What is at a point of the window: the price (null outside the price pane), the drawing under it, and whether it is on the price scale. */
  pick(clientX: number, clientY: number): { price: number | null; drawing: string | null; onScale: boolean };
  /** The time and price at a point of the window, for a line drawn by hand. Null outside the price pane. */
  at(clientX: number, clientY: number): DPoint | null;
  /** The bar nearest to a point of the window, or null without bars. Past either end it is the last one there. */
  barAt(clientX: number): number | null;
  /** A bar's closing price and date, and where that price stands in the window. `height` is the price pane's. */
  spot(bar: number): { t: number; date: string; price: number; x: number; y: number; height: number } | null;
  /** What is on show now, to come back to it with `show`. `price` null = the price scale follows the bars. */
  view(): ChartWindow | null;
  show(w: ChartWindow): void;
  /** Shows exactly what lies inside a box, given by two corners in window coordinates. */
  zoomBox(a: { x: number; y: number }, b: { x: number; y: number }): void;
  /** Shows all bars again. */
  fit(): void;
  /** Scrolls to the newest bar; the zoom stays. */
  toEnd(): void;
  /** Switches whether the price scale follows the bars (on), or stays as the user pulled it (off). */
  autoPrice(on: boolean): void;
  /** PNG data URL of the chart as drawn (for AI CHART), or null. */
  screenshot(): string | null;
}

/** Where the chart stands. GP's GUI overlay shows a button for what is not as usual. */
export interface ChartPlace {
  /** The newest bar is out of view, to the right. */
  away: boolean;
  /** The price scale follows the bars. */
  auto: boolean;
}

/** A part of a chart: bar numbers (they can lie past either end and between two bars) and prices. */
export interface ChartWindow {
  from: number;
  to: number;
  price: { from: number; to: number } | null;
}

interface Props {
  data: BarData;
  compare?: { symbol: string; t: Float64Array; c: Float64Array } | null;
  type: ChartType;
  log: boolean;
  /** Single-value series (FRED): the readout shows `<date> <label> <value>` instead of O/H/L/C/V. */
  readoutLabel?: string;
  /** BT: one extra line in a second pane on the same timestamps as `data` (drawdown). NaN = gap. */
  lowerPane?: { title: string; v: Float64Array } | null;
  /** GP only: indicators, drawings, markers, extra panes, alert lines, click-to-pick. Leave out for a plain chart. */
  gp?: GpLayerProps;
  /** Brick types (RENKO KAGI PNF RANGE): the box / reversal / range in price units. Absent = ATR(14) of the source bars. */
  brickBox?: number;
  /** PNF: boxes of reversal that start a new column (default 3). */
  brickRev?: number;
  /**
   * Called after every rebuild with the line to show on screen about how the chart was drawn (brick box used, volume-candle
   * caveats), or null for the other types. Passing a state setter is fine: it only re-renders when the text changes.
   */
  onNote?: (note: string | null) => void;
  /** Phase 22: this chart is in a link group; share the crosshair and / or the visible dates with the group's other charts. */
  sync?: { group: string; panelId: number; crosshair: boolean; range: boolean };
  /** GUI shell only: colours, grid, margins ... from the chart's settings window (look.ts). Absent = exactly the theme's chart. */
  look?: ChartLook;
  /** GUI shell only: called with the bar under the pointer instead of writing the readout line (which is then not drawn). */
  onBar?: (b: BarRead) => void;
  /**
   * GUI shell only: what the picture is of (symbol, range, candle length). While it stays the same, a rebuild (another chart type, the log
   * scale, older bars in front) keeps the part of the chart that is on show. Absent = every rebuild shows all bars.
   */
  viewKey?: string;
  /** GUI shell only: the user scrolled or zoomed past the oldest bar. Called at most once per loaded history. */
  onOlder?: () => void;
  /** GUI shell only: called when one of the two answers changes, not for every scrolled pixel. */
  onPlace?: (p: ChartPlace) => void;
}

/** Types whose bars are not the source bars, or are rebuilt from history: a live tick cannot be applied in place, they refresh with the next history load. */
const skipsLiveTicks = (t: ChartType): boolean => t === "HEIKIN" || t === "VOLCANDLE" || isBrickType(t);

/** The calendar date of an epoch second in an exchange's time zone (used only when a live tick starts a new bucket: rare). */
function localDay(t: number, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC" }).format(t * 1000);
}

function formatters(tz: string, intraday: boolean, seconds = false) {
  const opts = { timeZone: tz } as const;
  const sec = seconds ? ({ second: "2-digit" } as const) : {};
  const time = new Intl.DateTimeFormat("en-GB", { ...opts, hour: "2-digit", minute: "2-digit", ...sec, hourCycle: "h23" });
  const day = new Intl.DateTimeFormat("en-GB", { ...opts, day: "2-digit", month: "short" });
  const month = new Intl.DateTimeFormat("en-GB", { ...opts, month: "short" });
  const year = new Intl.DateTimeFormat("en-GB", { ...opts, year: "numeric" });
  const full = new Intl.DateTimeFormat("en-GB", { ...opts, day: "2-digit", month: "short", year: "numeric", ...(intraday ? { hour: "2-digit", minute: "2-digit", ...sec, hourCycle: "h23" } : {}) });
  const ms = (t: Time) => (t as number) * 1000;
  return {
    tick: (t: Time, type: TickMarkType) =>
      type === TickMarkType.Year ? year.format(ms(t)) : type === TickMarkType.Month ? month.format(ms(t)) : type === TickMarkType.DayOfMonth ? day.format(ms(t)) : time.format(ms(t)),
    full: (t: Time) => dateCase(full.format(ms(t))),
  };
}

type Colors = ReturnType<typeof themeColors>;

/**
 * Adds the series that draws a brick result and fills it with the marks.
 *  - Renko / three line break / range bars: the library's candles. Renko and line breaks have no wicks (the brick is the body).
 *  - Kagi: a line series drawn with steps (a sideways hop at each turn, then the vertical run). Each point carries the colour of the
 *    line that ends there: up colour = yang (thick on paper), down colour = yin. Thickness cannot change per point, so colour carries it.
 *  - Point and figure: the custom series in customSeries.ts, which draws a real X or O in every box.
 */
function addBrickSeries(chart: IChartApi, br: BrickResult, type: ChartType, c: Colors): ISeriesApi<SeriesType> {
  if (br.kind === "ohlc") {
    const s = chart.addSeries(CandlestickSeries, { upColor: c.cup, downColor: c.cdown, borderVisible: false, wickVisible: type === "RANGE", wickUpColor: c.cup, wickDownColor: c.cdown });
    const rows = new Array(br.t.length);
    for (let i = 0; i < rows.length; i++) rows[i] = { time: toTime(br.t[i]), open: br.o[i], high: br.h[i], low: br.l[i], close: br.c[i] };
    s.setData(rows);
    return s;
  }
  if (br.kind === "kagi") {
    const s = chart.addSeries(LineSeries, { color: c.cline, lineWidth: 2, lineType: LineType.WithSteps, priceLineVisible: false });
    const rows = new Array(br.t.length);
    for (let i = 0; i < rows.length; i++) rows[i] = { time: toTime(br.t[i]), value: br.v[i], color: br.yang[i] ? c.cup : c.cdown };
    s.setData(rows);
    return s;
  }
  const s = chart.addCustomSeries(new PnfView(), { upColor: c.cup, downColor: c.cdown, box: br.box.size, priceLineVisible: false, lastValueVisible: false });
  const rows: PnfData[] = new Array(br.t.length);
  for (let i = 0; i < rows.length; i++) rows[i] = { time: toTime(br.t[i]), lo: br.lo[i], hi: br.hi[i], up: br.up[i] };
  s.setData(rows);
  return s;
}

function ChartViewInner({ data, compare, type, log, readoutLabel, lowerPane, gp, brickBox, brickRev, onNote, sync, look, onBar, viewKey, onOlder, onPlace }: Props, ref: React.Ref<ChartHandle>) {
  const box = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  // lightweight-charts queues scroll and zoom requests and applies them on its next paint, so
  // getVisibleLogicalRange() keeps returning the old range until then. Keys pressed faster than a
  // frame (key repeat, a fast machine, Playwright) would each start from that stale range and all
  // but the last would be lost. pan()/zoom() build on the range they last requested instead; it is
  // forgotten one frame later, once the chart has applied it.
  const pendingRange = useRef<{ from: number; to: number } | null>(null);
  const main = useRef<ISeriesApi<SeriesType> | null>(null);
  const vol = useRef<ISeriesApi<"Histogram"> | null>(null);
  const extra = useRef<ISeriesApi<SeriesType>[]>([]);
  const last = useRef<{ t: number; o: number; h: number; l: number; c: number; v: number } | null>(null);
  // Set while a brick chart is drawn: the chart then shows bricks, not the source bars, so the crosshair and readout must
  // index into the bricks (a bar index would point at the wrong mark). Null for every other type.
  const bricks = useRef<BrickResult | null>(null);
  const noteRef = useRef(onNote);
  noteRef.current = onNote;
  const cross = useRef({ on: false, idx: -1 });
  const hovering = useRef(false); // the mouse crosshair is over the chart
  const fmt = useRef(formatters(data.tz, (INTERVAL_S[data.interval] ?? 86400) < 86400, (INTERVAL_S[data.interval] ?? 86400) < 60));
  const dataRef = useRef(data);
  dataRef.current = data;
  const writeRef = useRef<(i: number) => void>(() => {});
  // Repainted by the GP layer's overlay (a no-op for plain charts); called from the rAF-coalesced schedule() below.
  const paintRef = useRef<() => void>(() => {});
  const rafRef = useRef(0);
  // The GP layer's hand-over points (see gpLayer.ts). Null when the caller passed no `gp` prop.
  const gpRef = useRef<GpOps | null>(null);
  const comparePanes = gp?.comparePanes;

  // --- GUI shell: where the chart stands (see `viewKey`, `onOlder` and `onPlace` in Props) ---
  // The library moves the chart only when it paints. Until that first frame after a rebuild (`drawn`) its answers are about the part that
  // was on show before, so nobody may act on them: `target` is the part that was asked for (null = all bars).
  const shownView = useRef<{ key: string; t: Float64Array; brick: boolean; drawn: boolean; target: { from: number; to: number } | null } | null>(null);
  const place = useRef<ChartPlace>({ away: false, auto: true });
  const asked = useRef<Float64Array | null>(null); // the bars for which older ones were asked already
  const tellPlace = useRef(() => {});
  tellPlace.current = () => {
    const chart = chartRef.current;
    const r = chart?.timeScale().getVisibleLogicalRange();
    if (!chart || !r || (!onPlace && !onOlder) || !shownView.current?.drawn || shownView.current.t !== data.t) return;
    const n = shownCount();
    const next = { away: n > 0 && r.to < n - 1.5, auto: mainScale(chart).options().autoScale };
    if (next.away !== place.current.away || next.auto !== place.current.auto) {
      place.current = next;
      onPlace?.(next);
    }
    // All bars on show start at about 0, so only a chart that was scrolled or zoomed out has this much free space on its left.
    if (onOlder && !bricks.current && r.from < -3 && asked.current !== data.t) {
      asked.current = data.t;
      onOlder();
    }
  };

  const colors = useRef(withLook(themeColors(), look));
  const lookRef = useRef(look);
  lookRef.current = look;
  const shownBar = useRef(-1); // the bar the readout shows, so it can be written again when an indicator's values arrive
  // Phase 10: theme switch. Colours are re-read once per change (never per frame), then series are rebuilt.
  const ver = useStore(displayVersion, (v) => v);
  const seenVer = useRef(ver);
  // A new number rebuilds the series: another theme, or the price scale on the other side (a series belongs to one scale for life).
  const build = ver * 2 + (look?.leftScale ? 1 : 0);

  /** How many marks the chart shows: bricks on a brick chart, else the source bars. */
  const shownCount = () => (bricks.current ? brickCount(bricks.current) : data.c.length);

  /** The pointer has left. The GUI shell's legend stays on screen all the time, so it goes back to the newest bar: an old price there would read as the price now. */
  const restRef = useRef(() => {});
  restRef.current = () => {
    if (onBar) tellBar(shownCount() - 1);
  };

  const writeReadout = (i: number) => {
    const el = readout.current;
    const br = bricks.current;
    if (onBar) return tellBar(i);
    if (el && br) {
      if (i < 0 || i >= brickCount(br)) return;
      const dir = brickDir(br, i);
      el.textContent = `${fmt.current.full(toTime(brickTime(br, i)))}  ${brickText(br, i, priceOf(data.symbol))}`;
      el.className = "line " + (dir > 0 ? "up" : "down");
      return;
    }
    if (!el || i < 0 || i >= data.c.length) return;
    // The newest bar follows live ticks: `last` holds its running values (`data` is the history snapshot).
    // A new intraday bucket (last.t is later than the final history bar) is measured against that final bar's close.
    const lv = !compare && i === data.c.length - 1 ? last.current : null;
    const bar = lv ?? { t: data.t[i], o: data.o[i], h: data.h[i], l: data.l[i], c: data.c[i], v: data.v[i] };
    const prev = lv && lv.t !== data.t[i] ? data.c[i] : i > 0 ? data.c[i - 1] : NaN;
    const chg = Number.isFinite(prev) ? ((bar.c - prev) / prev) * 100 : NaN;
    const px = priceOf(data.symbol);
    if (readoutLabel) {
      el.textContent = `${fmt.current.full(toTime(bar.t))}  ${readoutLabel} ${px(bar.c)}` + (Number.isFinite(chg) ? `  ${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%` : "");
      el.className = "line " + (chg > 0 ? "up" : chg < 0 ? "down" : "");
      return;
    }
    el.textContent =
      `${fmt.current.full(toTime(bar.t))}  O ${px(bar.o)}  H ${px(bar.h)}  L ${px(bar.l)}  ` +
      `C ${px(bar.c)}  V ${fmtBig(bar.v)}` + (Number.isFinite(chg) ? `  ${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%` : "") +
      (gpRef.current?.eventText(i) ?? "");
    el.className = "line " + (chg > 0 ? "up" : chg < 0 ? "down" : "");
  };
  /** The GUI shell's readout: the same bar and the same rules as above, handed over as numbers. */
  const tellBar = (i: number) => {
    const br = bricks.current;
    if (i < 0 || i >= shownCount()) return;
    shownBar.current = i;
    const none = { o: NaN, h: NaN, l: NaN, c: NaN, v: NaN, chg: NaN, pct: NaN, event: "", studies: {} };
    if (br) return onBar!({ ...none, date: fmt.current.full(toTime(brickTime(br, i))), brick: { text: brickText(br, i, priceOf(data.symbol)), up: brickDir(br, i) > 0 } });
    const lv = !compare && i === data.c.length - 1 ? last.current : null;
    const bar = lv ?? { t: data.t[i], o: data.o[i], h: data.h[i], l: data.l[i], c: data.c[i], v: data.v[i] };
    const prev = lv && lv.t !== data.t[i] ? data.c[i] : i > 0 ? data.c[i - 1] : NaN;
    onBar!({
      date: fmt.current.full(toTime(bar.t)), o: bar.o, h: bar.h, l: bar.l, c: bar.c, v: bar.v,
      chg: bar.c - prev, pct: ((bar.c - prev) / prev) * 100, event: gpRef.current?.eventText(i) ?? "", studies: gpRef.current?.values(i) ?? {},
    });
  };
  writeRef.current = writeReadout;

  // Chart instance: created once per panel.
  useEffect(() => {
    const c = colors.current;
    const chart = createChart(box.current!, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: c.bg }, textColor: c.dim, fontFamily: c.font, fontSize: c.fs, attributionLogo: false, panes: { separatorColor: c.line, enableResize: false } },
      grid: { vertLines: { color: c.grid }, horzLines: { color: c.grid } },
      leftPriceScale: { borderColor: c.line },
      rightPriceScale: { borderColor: c.line },
      timeScale: { borderColor: c.line, timeVisible: (INTERVAL_S[data.interval] ?? 86400) < 86400, secondsVisible: false, rightOffset: 3, lockVisibleTimeRangeOnResize: true },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: c.dim, labelBackgroundColor: c.sel }, horzLine: { color: c.dim, labelBackgroundColor: c.sel } },
      kineticScroll: { mouse: false, touch: false },
      localization: { timeFormatter: (t: Time) => fmt.current.full(t) },
    });
    chart.subscribeCrosshairMove((p) => {
      hovering.current = p.logical != null; // a live tick must not pull the readout off the bar under the mouse
      if (p.logical == null) return restRef.current();
      writeRef.current(Math.round(p.logical as number));
    });
    const schedule = () => {
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        const vr = chart.timeScale().getVisibleLogicalRange();
        if (vr) {
          gauges.set("chart.visFrom", vr.from);
          gauges.set("chart.visTo", vr.to);
        }
        tellPlace.current();
        paintRef.current();
      });
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(schedule);
    chart.subscribeCrosshairMove(schedule);
    const ro = new ResizeObserver(schedule);
    ro.observe(box.current!);
    // Pulling the price scale moves no bar, so the library tells nobody: look again when the mouse is let go or the wheel turned.
    const host = box.current!;
    const settled = ["mouseup", "dblclick", "wheel"] as const;
    for (const ev of settled) host.addEventListener(ev, schedule, { passive: true });
    chartRef.current = chart;
    return () => {
      ro.disconnect();
      for (const ev of settled) host.removeEventListener(ev, schedule);
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      chart.remove();
      chartRef.current = null;
    };
  // Created once per panel. data.interval only seeds timeVisible here; the data effect re-applies it on interval change.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- chart is created once; later interval changes are applied via applyOptions in the data effect
  }, []);

  // --- Phase 22: chart sync inside a link group (linkBus.ts) ---
  // Out: a mouse crosshair move (the library marks those with `sourceEvent`; moves WE make from another chart's message have
  // none, so they are never sent back) and visible-range changes. In: the same from the group's other charts. A range we
  // just applied echoes back as a change event, so changes in the next 150 ms after applying one are not sent on.
  const syncRef = useRef(sync);
  syncRef.current = sync;
  const quietUntil = useRef(0);
  useEffect(() => {
    const chart = chartRef.current;
    const host = box.current;
    if (!chart || !host || !sync) return;
    let told: number | null = null; // the bar the others were last told: a move within one bar changes nothing for them
    const onCross = (p: { time?: Time; sourceEvent?: unknown }) => {
      const s = syncRef.current;
      if (!s?.crosshair || !p.sourceEvent || p.time === undefined || p.time === told) return;
      publishLink({ group: s.group, from: s.panelId, kind: "cross", t: (told = p.time as number) });
    };
    const onLeave = () => {
      const s = syncRef.current;
      told = null;
      if (s?.crosshair) publishLink({ group: s.group, from: s.panelId, kind: "cross", t: null });
    };
    const onRange = () => {
      const s = syncRef.current;
      const r = chart.timeScale().getVisibleRange();
      if (!s?.range || !r || performance.now() < quietUntil.current) return;
      publishLink({ group: s.group, from: s.panelId, kind: "range", a: r.from as number, b: r.to as number });
    };
    chart.subscribeCrosshairMove(onCross);
    chart.timeScale().subscribeVisibleTimeRangeChange(onRange);
    host.addEventListener("mouseleave", onLeave);
    // A fast mouse sends several moves per frame, and each would make this chart work: only the newest one counts, once per frame.
    let frame = 0;
    let newest: number | null = null;
    const follow = () => {
      frame = 0;
      const t = dataRef.current.t;
      if (!main.current || cross.current.on) return;
      if (newest === null || !t.length) return chart.clearCrosshairPosition();
      // The last bar that opened at or before the other chart's time (another candle length or market can differ).
      let lo = 0;
      let hi = t.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (t[mid] <= newest) lo = mid;
        else hi = mid - 1;
      }
      chart.setCrosshairPosition(dataRef.current.c[lo], toTime(t[lo]), main.current);
    };
    const off = onLink((m) => {
      const s = syncRef.current;
      if (!s || m.group !== s.group || m.from === s.panelId || !main.current) return;
      if (m.kind === "cross" && s.crosshair && !cross.current.on) {
        newest = m.t;
        frame ||= requestAnimationFrame(follow);
      } else if (m.kind === "range" && s.range) {
        quietUntil.current = performance.now() + 150;
        chart.timeScale().setVisibleRange({ from: toTime(m.a), to: toTime(m.b) });
      }
    });
    return () => {
      off();
      cancelAnimationFrame(frame);
      chart.unsubscribeCrosshairMove(onCross);
      chart.timeScale().unsubscribeVisibleTimeRangeChange(onRange);
      host.removeEventListener("mouseleave", onLeave);
    };
  // Only joining or leaving a group (or another panel) re-subscribes; the on/off switches are read live through syncRef.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- sync's switches are read through syncRef
  }, [sync?.group, sync?.panelId]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || seenVer.current === ver) return;
    seenVer.current = ver;
    const c = (colors.current = withLook(themeColors(), lookRef.current));
    chart.applyOptions({
      layout: { background: { type: ColorType.Solid, color: c.bg }, textColor: c.dim, fontSize: c.fs, panes: { separatorColor: c.line } },
      grid: { vertLines: { color: c.grid }, horzLines: { color: c.grid } },
      leftPriceScale: { borderColor: c.line },
      rightPriceScale: { borderColor: c.line },
      timeScale: { borderColor: c.line },
      crosshair: { vertLine: { color: c.dim, labelBackgroundColor: c.sel }, horzLine: { color: c.dim, labelBackgroundColor: c.sel } },
    });
  }, [ver]);

  // Series + data: rebuilt when data, type, log, compare, indicators or the theme change (not on ticks).
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const c = colors.current;
    fmt.current = formatters(data.tz, (INTERVAL_S[data.interval] ?? 86400) < 86400, (INTERVAL_S[data.interval] ?? 86400) < 60);
    chart.applyOptions({
      timeScale: { timeVisible: (INTERVAL_S[data.interval] ?? 86400) < 86400, secondsVisible: (INTERVAL_S[data.interval] ?? 86400) < 60, tickMarkFormatter: fmt.current.tick },
    });
    // Read before the series go: without one the library forgets the price scale.
    const was = shownView.current;
    const brickNow = !compare && isBrickType(type);
    const keep = viewKey !== undefined && was !== null && was.key === viewKey && !was.brick && !brickNow && data.t.length > 1;
    const old = !keep ? null : was.drawn ? chart.timeScale().getVisibleLogicalRange() : was.target;
    const scale = mainScale(chart);
    const oldPrice = keep && !scale.options().autoScale ? scale.getVisibleRange() : null;
    shownView.current = viewKey === undefined ? null : { key: viewKey, t: data.t, brick: brickNow, drawn: false, target: null };
    for (const s of [main.current, vol.current, ...extra.current]) if (s) chart.removeSeries(s);
    // The series made below go to the visible scale, so the side is set while there are none.
    const left = lookRef.current?.leftScale ?? false;
    if (left !== (mainSide(chart) === "left")) chart.applyOptions({ leftPriceScale: { visible: left }, rightPriceScale: { visible: !left } });
    extra.current = [];
    gpRef.current?.reset(chart); // the GP layer removes its own series and forgets its state
    main.current = null;
    vol.current = null;

    const n = data.c.length;
    const kind: ChartType = compare ? "LINE" : type;
    let s: ISeriesApi<SeriesType>;
    let br: BrickResult | null = null; // the bricks drawn, when the type is a brick type
    let note: string | null = null; // the on-screen line about how this chart was drawn (handed to `onNote`)
    if (isBrickType(kind)) {
      // Brick types make their own marks from price moves (bricks.ts) and have their own, non-linear, time axis.
      br = buildBricks(kind, data, { box: brickBox, rev: brickRev });
      if (!br) throw new Error(`no brick transform for chart type ${kind}`);
      s = addBrickSeries(chart, br, kind, c);
      note = brickNote(kind, data.interval, br.box, { count: brickCount(br), capped: br.capped });
    } else if (kind === "VOLCANDLE") {
      // Candles whose body width follows volume: a custom series (customSeries.ts) because the library's candles have one width.
      const rows: VolCandleData[] = new Array(n);
      for (let i = 0; i < n; i++) rows[i] = { time: toTime(data.t[i]), open: data.o[i], high: data.h[i], low: data.l[i], close: data.c[i], vol: data.v[i] };
      const vs = chart.addCustomSeries(new VolCandleView(), { upColor: c.cup, downColor: c.cdown, priceLineVisible: false, lastValueVisible: false });
      vs.setData(rows);
      s = vs;
      note = volCandleNote(data.v);
    } else if (isOhlcType(kind)) {
      // Heikin Ashi draws smoothed bars (heikin.ts); every other OHLC type draws the real ones.
      const src = kind === "HEIKIN" ? heikinAshi(data.o, data.h, data.l, data.c) : data;
      const ohlc = new Array(n);
      for (let i = 0; i < n; i++) ohlc[i] = { time: toTime(data.t[i]), open: src.o[i], high: src.h[i], low: src.l[i], close: src.c[i] };
      s = kind === "OHLC"
        ? chart.addSeries(BarSeries, { upColor: c.cup, downColor: c.cdown, thinBars: true })
        : kind === "HIGHLOW"
          // High-low-close bars: the library cannot draw a bar without a tick, so the open tick is hidden and the REAL close tick stays.
          ? chart.addSeries(BarSeries, { upColor: c.cup, downColor: c.cdown, thinBars: true, openVisible: false })
        : kind === "HOLLOW"
          // Hollow candles: rising bodies are empty outlines, falling ones are filled.
          ? chart.addSeries(CandlestickSeries, { upColor: "rgba(0,0,0,0)", downColor: c.cdown, borderUpColor: c.cup, borderDownColor: c.cdown, wickUpColor: c.cup, wickDownColor: c.cdown, borderVisible: true })
          : chart.addSeries(CandlestickSeries, { upColor: c.cup, downColor: c.cdown, wickUpColor: c.cup, wickDownColor: c.cdown, borderVisible: false });
      s.setData(ohlc);
    } else {
      const pts = new Array(n);
      for (let i = 0; i < n; i++) pts[i] = { time: toTime(data.t[i]), value: data.c[i] };
      // Baseline: green above the first close of the range, red below it.
      const base = n ? data.c[0] : 0;
      if (kind === "COLUMNS") {
        // Columns of closes, coloured like the volume bars (the bar closed up or down). The columns start just under the lowest
        // close (a visual floor, not zero): a price from 150 to 170 drawn from 0 would be a wall of identical columns.
        let lo = Infinity;
        let hi = -Infinity;
        for (let i = 0; i < n; i++) {
          pts[i].color = data.c[i] >= data.o[i] ? c.up : c.down;
          if (data.c[i] < lo) lo = data.c[i];
          if (data.c[i] > hi) hi = data.c[i];
        }
        const pad = (hi - lo) * 0.05 || Math.abs(lo) * 0.05 || 1;
        let floor = lo - pad;
        if (lo > 0 && floor <= 0) floor = lo * 0.9; // keep a log price scale legal
        s = chart.addSeries(HistogramSeries, { base: n ? floor : 0, color: c.up });
      } else {
        s = kind === "AREA"
          ? chart.addSeries(AreaSeries, { lineColor: c.cline, topColor: c.sel, bottomColor: c.bg, lineWidth: 1 })
          : kind === "BASELINE"
            ? chart.addSeries(BaselineSeries, { baseValue: { type: "price", price: base }, lineWidth: 1, topLineColor: c.cup, bottomLineColor: c.cdown, topFillColor1: c.cup + "55", topFillColor2: c.cup + "05", bottomFillColor1: c.cdown + "05", bottomFillColor2: c.cdown + "55" })
            : kind === "STEP"
              // Step line: each close is held flat until the next close (no slope between bars that the data does not have).
              ? chart.addSeries(LineSeries, { color: c.cline, lineWidth: 1, lineType: LineType.WithSteps })
              : chart.addSeries(LineSeries, { color: c.cline, lineWidth: 1 });
      }
      s.setData(pts);
    }
    if (isFx(data.symbol) && n && !compare) {
      const digits = rateDigits(data.c[n - 1]);
      s.applyOptions({ priceFormat: { type: "price", precision: digits, minMove: 10 ** -digits } });
    }
    main.current = s;
    bricks.current = br; // from here on the crosshair and readout index into the bricks (null = the source bars)
    gpRef.current?.afterMain(s); // marker plugin (GP only)
    last.current = n ? { t: data.t[n - 1], o: data.o[n - 1], h: data.h[n - 1], l: data.l[n - 1], c: data.c[n - 1], v: data.v[n - 1] } : null;

    // Series without volume (FRED, indices on some feeds) get no histogram: zero bars draw as a flat line.
    let hasVolume = false;
    for (let i = 0; i < n && !hasVolume; i++) hasVolume = data.v[i] > 0;
    // Brick charts get no volume bars either: those would sit at the source bars' times, not the bricks'.
    if (!compare && hasVolume && !br) {
      const v = chart.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      const bars = new Array(n);
      for (let i = 0; i < n; i++) bars[i] = { time: toTime(data.t[i]), value: Number.isFinite(data.v[i]) ? data.v[i] : 0, color: data.c[i] >= data.o[i] ? c.vup : c.vdown };
      v.setData(bars);
      vol.current = v;
    } else if (compare) {
      const cs = chart.addSeries(LineSeries, { color: c.cmp, lineWidth: 1, title: compare.symbol });
      const pts = [];
      for (let i = 0; i < compare.t.length; i++) if (Number.isFinite(compare.c[i])) pts.push({ time: toTime(compare.t[i]), value: compare.c[i] });
      cs.setData(pts);
      extra.current.push(cs);
    }
    if (lowerPane) {
      const ls = chart.addSeries(LineSeries, { color: c.down, lineWidth: 1, priceLineVisible: false, title: lowerPane.title, priceFormat: { type: "percent" } }, 1);
      const pts = [];
      for (let i = 0; i < Math.min(n, lowerPane.v.length); i++) pts.push(Number.isFinite(lowerPane.v[i]) ? { time: toTime(data.t[i]), value: lowerPane.v[i] } : { time: toTime(data.t[i]) });
      ls.setData(pts);
      extra.current.push(ls);
      chart.panes()[1]?.setHeight(90);
    }
    gpRef.current?.afterPanes(chart, 1 + (lowerPane ? 1 : 0)); // extra-symbol panes (GP only), below the lower pane
    mainScale(chart).applyOptions({
      mode: compare ? PriceScaleMode.Percentage : log ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    });
    const view = shownView.current;
    if (old) {
      // Older bars in front push every bar number up by as many.
      const shift = Math.round(timeToLogical(was!.t[0], data.t));
      const target = { from: old.from + shift, to: old.to + shift };
      if (view) view.target = target;
      chart.timeScale().setVisibleLogicalRange(target);
      if (oldPrice) scale.setVisibleRange(oldPrice);
    } else chart.timeScale().fitContent();
    // The library asked for its frame first, so this runs after it has painted.
    if (view) {
      requestAnimationFrame(() => {
        view.drawn = true;
        tellPlace.current();
      });
    }
    writeReadout(shownCount() - 1);

    gauges.set("chart.rebuilds", (gauges.get("chart.rebuilds") ?? 0) + 1);
    gauges.set("chart.bricks", br ? brickCount(br) : 0); // e2e reads this: the canvas is invisible to the DOM
    publish();
    noteRef.current?.(note);
  // Rebuilding the chart is expensive: it must happen only for these inputs, never because writeReadout is a new function each render.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuild only on data/compare/type/log/panes/theme/brick box; writeReadout is re-created every render
  }, [data, compare, type, log, lowerPane, comparePanes, build, brickBox, brickRev]);

  // GUI shell: the settings window's choices, put on the finished chart. It never rebuilds the series, so a change keeps the zoom. Declared
  // after the series effect because a rebuild starts again from plain options.
  const marks = useRef<{ lines: [ISeriesApi<SeriesType>, IPriceLine][]; water: { detach(): void } | null; right: number; vol: string }>({ lines: [], water: null, right: -1, vol: "" });
  useEffect(() => {
    const chart = chartRef.current;
    const s = main.current;
    if (!chart || !s || !look) return;
    const c = (colors.current = withLook(themeColors(), look));
    const style = { dashed: LineStyle.Dashed, dotted: LineStyle.Dotted, solid: LineStyle.Solid }[look.cross];
    chart.applyOptions({
      layout: { background: { type: ColorType.Solid, color: c.bg }, fontSize: look.textSize },
      grid: { vertLines: { visible: look.gridV }, horzLines: { visible: look.gridH } },
      crosshair: { vertLine: { style }, horzLine: { style } },
    });
    mainScale(chart).applyOptions({ scaleMargins: { top: look.top / 100, bottom: look.bottom / 100 } });
    // Setting the right margin also scrolls the chart to it, so only when it changed (a rebuilt chart is scrolled there anyway).
    if (marks.current.right !== look.right) chart.timeScale().applyOptions({ rightOffset: look.right });
    marks.current.right = look.right;
    const clear = "rgba(0,0,0,0)";
    const lineOpts = { priceLineVisible: look.lastLine, lastValueVisible: look.lastLabel };
    if (type === "CANDLE" || type === "HEIKIN" || type === "HOLLOW")
      s.applyOptions({
        ...lineOpts, upColor: look.body && type !== "HOLLOW" ? c.cup : clear, downColor: look.body ? c.cdown : clear, wickVisible: look.wick, wickUpColor: c.cup, wickDownColor: c.cdown,
        // A candle with neither body nor border would be invisible: the border then stays.
        borderVisible: look.borders || !look.body || type === "HOLLOW", borderUpColor: c.cup, borderDownColor: c.cdown,
      });
    else if (type === "OHLC" || type === "HIGHLOW") s.applyOptions({ ...lineOpts, upColor: c.cup, downColor: c.cdown });
    else s.applyOptions(lineOpts);
    vol.current?.applyOptions({ visible: look.volume });
    if (vol.current && marks.current.vol !== c.vup + c.vdown)
      vol.current.setData(vol.current.data().map((d, i) => ({ ...d, color: data.c[i] >= data.o[i] ? c.vup : c.vdown })));
    marks.current.vol = c.vup + c.vdown;
    for (const [on, l] of marks.current.lines) if (on === s) on.removePriceLine(l); // a replaced series took its lines with it
    marks.current.lines = [];
    if (look.highLow && !compare && !bricks.current && data.c.length) {
      let hi = -Infinity;
      let lo = Infinity;
      for (let i = 0; i < data.c.length; i++) {
        if (data.h[i] > hi) hi = data.h[i];
        if (data.l[i] < lo) lo = data.l[i];
      }
      for (const [price, title] of [[hi, "High"], [lo, "Low"]] as [number, string][])
        marks.current.lines.push([s, s.createPriceLine({ price, title, color: c.dim, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true })]);
    }
    marks.current.water?.detach();
    marks.current.water = look.watermark ? createTextWatermark(chart.panes()[0], { horzAlign: "center", vertAlign: "center", lines: [{ text: data.symbol, color: c.dim + "33", fontSize: 72, fontFamily: c.font }] }) : null;
    if (onBar) writeRef.current(shownBar.current < 0 ? shownCount() - 1 : shownBar.current);
  // Same rebuild inputs as the series effect, plus the look.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run on the look and on every rebuild; helpers read refs
  }, [look, data, compare, type, log, lowerPane, comparePanes, build, brickBox, brickRev]);

  /** Refreshes the gauges that e2e reads (the canvas is invisible to the DOM). */
  function publish() {
    if (onBar && shownBar.current >= 0) writeRef.current(shownBar.current); // an indicator's values arrived or left
    gauges.set("chart.extraSeries", extra.current.length + (gpRef.current?.seriesCount() ?? 0));
    gauges.set("chart.panes", chartRef.current?.panes().length ?? 0);
  }

  // The GP layer. It MUST be called after the series effect above: its effects re-add indicators after a rebuild cleared them.
  const { overlay } = useGpLayer(
    { box, chartRef, main, colors, dataRef, cross, rafRef, paintRef, writeRef, publish },
    gpRef,
    gp,
    { data, compare, type, log, lowerPane, ver: build },
  );

  // Ask the chart for a new visible range and remember it until the chart has painted it (see pendingRange).
  const requestRange = (ts: ReturnType<IChartApi["timeScale"]>, r: { from: number; to: number }) => {
    if (!pendingRange.current) requestAnimationFrame(() => (pendingRange.current = null));
    pendingRange.current = r;
    ts.setVisibleLogicalRange(r);
  };

  useImperativeHandle(ref, () => ({
    crosshairIndex() {
      return cross.current.on ? cross.current.idx : data.c.length - 1;
    },
    screenshot() {
      try {
        return chartRef.current?.takeScreenshot().toDataURL("image/png") ?? null;
      } catch {
        return null;
      }
    },
    pan(bars) {
      // Shift the whole range by `bars`: same width, so the bar spacing (zoom) is unchanged.
      const ts = chartRef.current?.timeScale();
      const r = pendingRange.current ?? ts?.getVisibleLogicalRange();
      if (!ts || !r) return;
      requestRange(ts, { from: r.from + bars, to: r.to + bars });
    },
    zoom(factor) {
      // Keep the right edge fixed and scale the width (factor < 1 zooms in).
      const ts = chartRef.current?.timeScale();
      const r = pendingRange.current ?? ts?.getVisibleLogicalRange();
      if (!ts || !r) return;
      const width = Math.max(10, (r.to - r.from) * factor);
      requestRange(ts, { from: r.to - width, to: r.to });
    },
    crosshair(on) {
      cross.current.on = on;
      const chart = chartRef.current;
      if (!chart || !main.current) return;
      if (!on) {
        chart.clearCrosshairPosition();
        writeReadout(shownCount() - 1);
        return;
      }
      cross.current.idx = shownCount() - 1;
      this.crosshairStep(0);
    },
    crosshairStep(delta) {
      const chart = chartRef.current;
      if (!chart || !main.current || !cross.current.on) return;
      const br = bricks.current;
      const i = Math.max(0, Math.min(shownCount() - 1, cross.current.idx + delta));
      cross.current.idx = i;
      // On a brick chart the keyboard crosshair walks the bricks, at the brick's own time and price.
      chart.setCrosshairPosition(br ? brickPrice(br, i) : data.c[i], toTime(br ? brickTime(br, i) : data.t[i]), main.current);
      writeReadout(i);
      // Phase 22: a keyboard crosshair move is shared with the link group like a mouse one.
      const s = syncRef.current;
      if (s?.crosshair && !br) publishLink({ group: s.group, from: s.panelId, kind: "cross", t: data.t[i] });
    },
    pick(clientX, clientY) {
      const el = box.current;
      const chart = chartRef.current;
      if (!el || !chart || !main.current) return { price: null, drawing: null, onScale: false };
      const r = el.getBoundingClientRect();
      const [x, y] = [clientX - r.left - plotLeft(chart), clientY - r.top];
      const inPane = y >= 0 && y < (chart.panes()[0]?.getHeight() ?? r.height);
      const px = inPane && !compare ? main.current.coordinateToPrice(y) : null;
      return { price: px === null ? null : (px as number), drawing: gpRef.current?.hit(x, y) ?? null, onScale: x < 0 || x > chart.timeScale().width() };
    },
    at(clientX, clientY) {
      const el = box.current;
      const chart = chartRef.current;
      if (!el || !chart || !main.current || compare) return null;
      const r = el.getBoundingClientRect();
      const [x, y] = [clientX - r.left - plotLeft(chart), clientY - r.top];
      if (y < 0 || y >= (chart.panes()[0]?.getHeight() ?? r.height) || x < 0 || x > chart.timeScale().width()) return null;
      // The library rounds a point to its bar: half a bar's width decides the rest, so a slow curve keeps its shape on a wide chart.
      const ts = chart.timeScale();
      const bar = ts.coordinateToLogical(x);
      const bx = bar === null ? null : ts.logicalToCoordinate(bar);
      const p = main.current.coordinateToPrice(y);
      if (bar === null || bx === null || p === null) return null;
      const t = logicalToTime(bar + (x - bx) / ts.options().barSpacing, data.t);
      return Number.isFinite(t) ? { t, p: Number((p as number).toPrecision(8)) } : null;
    },
    barAt(clientX) {
      const el = box.current;
      const chart = chartRef.current;
      const n = bricks.current ? brickCount(bricks.current) : data.t.length;
      if (!el || !chart || compare || !n) return null;
      const bar = chart.timeScale().coordinateToLogical(clientX - el.getBoundingClientRect().left - plotLeft(chart));
      return bar === null ? null : Math.max(0, Math.min(n - 1, Math.round(bar)));
    },
    spot(i) {
      const el = box.current;
      const chart = chartRef.current;
      const br = bricks.current;
      if (!el || !chart || !main.current || compare) return null;
      const t = br ? brickTime(br, i) : data.t[i];
      const price = br ? brickPrice(br, i) : last.current?.t === t ? last.current.c : data.c[i];
      const x = chart.timeScale().logicalToCoordinate(i as Parameters<ReturnType<IChartApi["timeScale"]>["logicalToCoordinate"]>[0]);
      const y = Number.isFinite(price) ? main.current.priceToCoordinate(price) : null;
      if (x === null || y === null) return null;
      const r = el.getBoundingClientRect();
      return { t, date: fmt.current.full(toTime(t)), price, x: r.left + plotLeft(chart) + x, y: r.top + y, height: chart.panes()[0]?.getHeight() ?? r.height };
    },
    view() {
      const chart = chartRef.current;
      const r = pendingRange.current ?? chart?.timeScale().getVisibleLogicalRange();
      if (!chart || !r) return null;
      const scale = mainScale(chart);
      return { from: r.from, to: r.to, price: scale.options().autoScale ? null : scale.getVisibleRange() };
    },
    show(w) {
      const chart = chartRef.current;
      if (!chart) return;
      const scale = mainScale(chart);
      if (w.price) scale.setVisibleRange(w.price);
      else scale.setAutoScale(true);
      requestRange(chart.timeScale(), { from: w.from, to: w.to });
    },
    zoomBox(a, b) {
      const el = box.current;
      const chart = chartRef.current;
      if (!el || !chart || !main.current) return;
      const r = el.getBoundingClientRect();
      const paneH = chart.panes()[0]?.getHeight() ?? r.height;
      const ys = [a.y, b.y].map((y) => Math.max(0, Math.min(paneH - 1, y - r.top))).sort((p, q) => p - q);
      const [from, to] = [a.x, b.x].map((x) => chart.timeScale().coordinateToLogical(x - r.left - plotLeft(chart)) as number | null).sort((p, q) => (p ?? 0) - (q ?? 0));
      const [hi, lo] = ys.map((y) => main.current!.coordinateToPrice(y) as number | null);
      if (from === null || to === null) return;
      // A box thinner than 5 bars still shows 5: with fewer the bars are as wide as the chart. A flat box keeps the price scale as it is.
      const pad = Math.max(0, (5 - (to - from)) / 2);
      this.show({ from: from - pad, to: to + pad, price: hi !== null && lo !== null && ys[1] - ys[0] > 10 ? { from: lo, to: hi } : (this.view()?.price ?? null) });
    },
    toEnd() {
      const ts = chartRef.current?.timeScale();
      const r = pendingRange.current ?? ts?.getVisibleLogicalRange();
      if (!ts || !r) return;
      const to = shownCount() - 1 + ts.options().rightOffset;
      requestRange(ts, { from: to - (r.to - r.from), to });
    },
    autoPrice(on) {
      if (chartRef.current) mainScale(chartRef.current).setAutoScale(on);
      requestAnimationFrame(() => tellPlace.current());
    },
    fit() {
      if (chartRef.current) mainScale(chartRef.current).applyOptions({ autoScale: true });
      chartRef.current?.timeScale().fitContent();
      requestAnimationFrame(() => tellPlace.current());
    },
    lastPrice() {
      return last.current && Number.isFinite(last.current.c) ? last.current.c : null;
    },
    alertPrice() {
      const br = bricks.current;
      const px = cross.current.on ? (br ? brickPrice(br, cross.current.idx) : data.c[cross.current.idx]) : last.current?.c;
      return px !== undefined && Number.isFinite(px) ? px : null;
    },
    live(price, timeMs, dayVolume) {
      const s = main.current;
      const b = last.current;
      if (!s || !b || compare || skipsLiveTicks(type)) return; // Heikin Ashi, brick and volume-candle charts refresh with the next history load
      const iv = INTERVAL_S[data.interval] ?? 86400;
      const ts = Math.floor(timeMs / 1000);
      if (ts < b.t) return;
      let opened = false; // a new bar began with this tick (scripts then `append` instead of re-running the newest bar)
      if (ts < b.t + iv) {
        // Same bar: extend it.
        b.c = price;
        b.h = Math.max(b.h, price);
        b.l = Math.min(b.l, price);
        if (iv >= 86400 && dayVolume != null) b.v = dayVolume;
      } else if (iv < 86400) {
        // New intraday bucket, aligned to the interval grid.
        const t = b.t + Math.floor((ts - b.t) / iv) * iv;
        // Resampled hour candles (2h..12h) restart at each session's open (backend/openterm/resample.py), so the grid only holds
        // inside one local day; a 24-hour UTC market whose day divides evenly is the exception. Otherwise the new session's
        // first candle arrives with the next history load instead of being guessed on the wrong grid.
        if (iv > 3600 && !(data.tz === "UTC" && 86400 % iv === 0) && localDay(t, data.tz) !== localDay(b.t, data.tz)) return;
        Object.assign(b, { t, o: price, h: price, l: price, c: price, v: 0 });
        opened = true;
      } else {
        return; // new daily+ bar: arrives with the next history refresh rather than guessed here
      }
      const time = toTime(b.t);
      if (isOhlcType(type)) s.update({ time, open: b.o, high: b.h, low: b.l, close: b.c });
      else if (type === "COLUMNS") s.update({ time, value: b.c, color: b.c >= b.o ? colors.current.up : colors.current.down });
      else s.update({ time, value: b.c });
      // The volume bar under the candle follows too (same up / down colour rule as at build time).
      // A new intraday bucket gets its own bar; its volume is 0 until the next history load.
      const cols = colors.current;
      vol.current?.update({ time, value: Number.isFinite(b.v) ? b.v : 0, color: b.c >= b.o ? cols.vup : cols.vdown });
      // Keep the readout current, unless a crosshair (keyboard or mouse) is parked on a bar: that bar's values must not jump.
      if (!cross.current.on && !hovering.current) writeRef.current(dataRef.current.c.length - 1);
      gpRef.current?.onLive({ ...b }, opened); // OpenTerm Script (GP only): the newest bar as it is now
    },
  }));

  return (
    <div className="fn">
      {!onBar && <div ref={readout} className="line" />}
      <div
        ref={box}
        className="chart"
        onClick={gpRef.current?.onClick}
      >
        {gp && <canvas ref={overlay} style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 3 }} />}
      </div>
    </div>
  );
}

export const ChartView = forwardRef(ChartViewInner);
export default ChartView;

/** Converts the API's nullable columns to Float64Arrays, dropping bars without a close. */
export function toBarData(b: { symbol: string; interval: string; tz: string | null; t: number[]; o: (number | null)[]; h: (number | null)[]; l: (number | null)[]; c: (number | null)[]; v: (number | null)[] }): BarData {
  const keep: number[] = [];
  for (let i = 0; i < b.t.length; i++) if (b.c[i] != null) keep.push(i);
  const col = (a: (number | null)[], fallback?: (number | null)[]) =>
    Float64Array.from(keep, (i) => a[i] ?? fallback?.[i] ?? NaN);
  return {
    symbol: b.symbol, interval: b.interval, tz: b.tz ?? "UTC",
    t: Float64Array.from(keep, (i) => b.t[i]), o: col(b.o, b.c), h: col(b.h, b.c), l: col(b.l, b.c), c: col(b.c), v: col(b.v),
  };
}
