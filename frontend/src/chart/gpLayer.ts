/**
 * The GP-only layer of ChartView.
 *
 * ChartView is a plain price chart (candles / line, volume, readout, pan / zoom / crosshair, live ticks).
 * GP (and PERF CHART) additionally want: technical indicators computed in a Web Worker, library and
 * formula indicators (IND), pattern + event markers, user drawings on an overlay canvas, extra symbols in
 * their own panes, dashed alert lines and click-to-pick. All of that lives here and is switched on only when
 * a caller passes the `gp` prop to ChartView. FRED, ECO, BT, MF and the other line charts never pass it,
 * so they never create the overlay canvas, the marker plugin or the indicator worker.
 *
 * How it plugs in (a "layer" is just a hook plus a small set of hand-over points):
 *  - ChartView calls `useGpLayer(...)` AFTER its own series effect. React runs effects in the order they are
 *    written, and the indicator effects below must run after the series effect (a rebuild clears the
 *    indicator bookkeeping, then these effects re-add what is wanted). Do not move the call above it.
 *  - The hook publishes its hand-over points in `gpRef.current` during render. ChartView's series effect calls
 *    `reset`, `afterMain`, `afterPanes` and `seriesCount` on it; the readout calls `eventText`; the click
 *    handler is `onClick`. `gpRef.current` is null when `gp` was not passed, and every call site checks that.
 *  - Behaviour is unchanged from when this code lived inside ChartView: same effect order, same effect
 *    dependency lists, same gauges (`chart.extraSeries / panes / markers / events / alertLines / drawSegs`).
 */
import { useEffect, useRef, type MouseEvent, type RefObject } from "react";
import {
  HistogramSeries, LineSeries, LineStyle, createSeriesMarkers,
  type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type Logical, type SeriesMarker, type SeriesType, type Time,
} from "lightweight-charts";
import { fmtPrice } from "../format";
import { gauges } from "../perf/metrics";
import type { IndicatorName } from "./indicators";
import { coneVertices, type ConePoint } from "./cone";
import { OVERLAY_STUDIES, paintOverlayStudies, type OverlayStudy } from "./profileOverlay";
import { diffIndicators } from "./indicatorDiff";
import { ICON_PX, NEEDED, hitTest, pendingPrims, prims, timeToLogical, type DPoint, type DrawKind, type Drawing, type Geo, type Prim, DRAW_BLUE } from "./drawings";
import { useDrawMouse } from "./drawMouse";
import { PATTERN_INFO } from "./patterns";
import { GEO_INFO, geoUnflat } from "./geoPatterns";
import type { LibraryRes } from "./libraryWorker";
import { plotLeft } from "./plot";
import { toTime, type BarData, type ThemeColors } from "./chartBase";
import type { ChartType } from "./chartTypes";
import type { BarRead } from "./guiParts";
import type { LiveBar, ScriptHost, ScriptLayerProps } from "./scriptTypes";
import type { ScriptController } from "./scriptLayer";
import type { ScriptRes, ScriptTickRes } from "../script/worker";

/** Phase 19 drawings overlay state, owned by GP. `pending` is a drawing being placed: its anchors so far; the cursor is the next one. */
export interface DrawState {
  drawings: Drawing[];
  selected: string | null;
  pending: { kind: DrawKind; pts: DPoint[]; anchor: "C" | "H" | "L" | "O" } | null;
}

/** An event marker already snapped to a bar time (E earnings, D ex-dividend, S split). */
export interface ChartMarkerEvent {
  t: number;
  kind: "E" | "D" | "S";
  detail: string;
}

/** One library indicator (`id` + `params`) or formula on the chart. `key` is stable (`LIB:ATR:14`, `F:<encoded formula>`); `label` titles its series. */
export interface CustomItem {
  key: string;
  label: string;
  id?: string;
  params?: number[];
  formula?: string;
}

/** Everything GP adds on top of the plain chart. Passed to ChartView as the single `gp` prop. */
export interface GpLayerProps {
  indicators: IndicatorName[];
  /** Phase 19: extra symbols, each in its own pane below the price pane (raw prices, own scale). */
  comparePanes?: { symbol: string; t: Float64Array; c: Float64Array }[];
  draw?: DrawState;
  events?: ChartMarkerEvent[];
  /** Mouse click on the chart: the drawing under the pointer (or null). */
  onPick?: (id: string | null) => void;
  /** Active price alerts of this symbol, drawn as dashed "ALRT" lines. Their changes never rebuild the chart. */
  alertLevels?: number[];
  /** Alt+click on the chart, or any click while `pickArmed`: the price under the pointer. */
  onPickPrice?: (price: number) => void;
  pickArmed?: boolean;
  /** Set while a drawing is being placed with the mouse (GUI shell): the point under a click. `from` is where the button went down, when the mouse was pulled. */
  onPlace?: (at: DPoint, from?: DPoint) => void;
  /** GUI shell: a drawing was taken with the mouse (it becomes the selected one), and where its points were let go (drawMouse.ts). */
  onGrab?: (id: string) => void;
  onMove?: (id: string, pts: DPoint[]) => void;
  /** GUI shell: points placed or dragged snap to the open, high, low or close near the pointer. Ctrl turns it round. */
  magnet?: boolean;
  /** GUI shell: a selected drawing keeps its colour and shows its anchors; drawings with no colour of their own are blue, 2 px. */
  handles?: boolean;
  /** Library indicators and formulas (IND). Diffed by `key` like `indicators`: a change adds or removes only that entry's series. */
  custom?: CustomItem[];
  /** Worker errors per custom key ("FORMULA ERROR: ... AT 12"); called when the set of errors changes. */
  onCustomErrors?: (errors: Record<string, string>) => void;
  /** Phase 28 `GP ... CONE`: model price ranges per expiry (chart/cone.ts), drawn past the last bar. */
  cone?: ConePoint[];
  /** Phase 25 `SCRIPT=NAME`: OpenTerm Script outputs on this chart (scriptLayer.ts, loaded only when this is non-empty). */
  scripts?: ScriptLayerProps;
}

/** The parts of ChartView's state the layer reads. All refs, so reading them is always current. */
export interface ChartCore {
  box: RefObject<HTMLDivElement | null>;
  chartRef: RefObject<IChartApi | null>;
  /** The price series (null before the first build). */
  main: RefObject<ISeriesApi<SeriesType> | null>;
  colors: RefObject<ThemeColors>;
  dataRef: RefObject<BarData>;
  /** The keyboard crosshair. */
  cross: RefObject<{ on: boolean; idx: number }>;
  /** The animation-frame handle shared with ChartView's pan / zoom / resize repaint. */
  rafRef: RefObject<number>;
  /** ChartView calls this after every pan / zoom / resize / crosshair move; the layer sets it to its overlay painter. */
  paintRef: RefObject<() => void>;
  /** Rewrites the O/H/L/C/V readout line for bar `i`. */
  writeRef: RefObject<(i: number) => void>;
  /** Refreshes the `chart.extraSeries` / `chart.panes` gauges. */
  publish: () => void;
}

/** The inputs whose change makes ChartView rebuild its series. The layer's effects re-run on exactly these (as before). */
export interface GpBuildInputs {
  data: BarData;
  compare: { symbol: string; t: Float64Array; c: Float64Array } | null | undefined;
  type: ChartType;
  log: boolean;
  lowerPane: { title: string; v: Float64Array } | null | undefined;
  ver: number;
}

/** What ChartView's own code may call on the layer (see the file header). */
export interface GpOps {
  /** Called inside the series rebuild, after the plain series were removed: removes this layer's series and forgets its state. */
  reset(chart: IChartApi): void;
  /** Called right after the price series was created: attaches the marker plugin. */
  afterMain(s: ISeriesApi<SeriesType>): void;
  /** Called after the plain extra panes were added; `firstPane` is the next free pane index. Adds the compare panes. */
  afterPanes(chart: IChartApi, firstPane: number): void;
  /** How many series the layer has on the chart (for the `chart.extraSeries` gauge). */
  seriesCount(): number;
  /** The drawing under a point of the chart box, or null. */
  hit(x: number, y: number): string | null;
  /** Every indicator's values at bar `i`, by its key (GUI shell's legend). */
  values(i: number): BarRead["studies"];
  /** The "[E | D ...]" suffix of the readout for bar `i`. */
  eventText(i: number): string;
  /** Click handler for the chart box (pick a price for an alert, or pick a drawing). */
  onClick(e: MouseEvent<HTMLDivElement>): void;
  /** A live tick changed the newest bar (`isNew`: a new bar opened). Scripts re-run that bar only. */
  onLive(bar: LiveBar, isNew: boolean): void;
}

const NONE: Drawing[] = [];
const DASHES = { dashed: [8, 6], dotted: [2, 4] };

export function useGpLayer(
  core: ChartCore,
  gpRef: RefObject<GpOps | null>,
  gp: GpLayerProps | undefined,
  build: GpBuildInputs,
): { overlay: RefObject<HTMLCanvasElement | null> } {
  const { box, chartRef, main, colors, dataRef, cross, rafRef, paintRef, writeRef, publish } = core;
  const { data, compare, type, log, lowerPane, ver } = build;
  const indicators = gp?.indicators;
  const comparePanes = gp?.comparePanes;
  const draw = gp?.draw;
  const events = gp?.events;
  const alertLevels = gp?.alertLevels;
  const custom = gp?.custom;

  const worker = useRef<Worker | null>(null);
  const reqId = useRef(0);
  // The overlay canvas (drawings) and the marker plugin of the price series.
  const overlay = useRef<HTMLCanvasElement>(null);
  const markersApi = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  // Indicators drawn so far, by name: their series and pattern marks. A toggle touches only its own entry.
  const ind = useRef(new Map<IndicatorName, { series: ISeriesApi<SeriesType>[]; marks: SeriesMarker<Time>[] }>());
  // Worker request id -> the indicators asked for in that one message.
  const indReq = useRef(new Map<number, IndicatorName[]>());
  const indWant = useRef(new Set<IndicatorName>());
  // Library / formula indicators, by key; same lifecycle as `ind` (own requests to the same worker).
  const lib = useRef(new Map<string, ISeriesApi<SeriesType>[]>());
  const libReq = useRef(new Map<number, string[]>());
  const libWant = useRef(new Set<string>());
  const libErr = useRef(new Map<string, string>());
  // The extra-symbol panes (comparePanes), one line series each.
  const paneSeries = useRef<ISeriesApi<SeriesType>[]>([]);
  const basePanes = useRef(1);
  const customRef = useRef<CustomItem[]>([]);
  customRef.current = custom ?? [];
  const errCb = useRef(gp?.onCustomErrors);
  errCb.current = gp?.onCustomErrors;
  const onLibResult = useRef<(m: LibraryRes) => void>(() => {});
  const onIndResult = useRef<(id: number, parts: Partial<Record<IndicatorName, Record<string, Float64Array>>>) => void>(() => {});
  const eventsRef = useRef<ChartMarkerEvent[] | undefined>(events);
  eventsRef.current = events;
  const drawRef = useRef<DrawState | undefined>(draw);
  drawRef.current = draw;
  const coneRef = useRef<ConePoint[] | undefined>(gp?.cone);
  coneRef.current = gp?.cone;
  const pickRef = useRef({ armed: false, cb: gp?.onPickPrice, place: gp?.onPlace });
  pickRef.current = { armed: !!gp?.pickArmed, cb: gp?.onPickPrice, place: gp?.onPlace };
  const compareOn = useRef(false);
  compareOn.current = !!compare;
  const geoRef = useRef<Geo | null>(null);
  const repaint = () => {
    rafRef.current ||= requestAnimationFrame(() => {
      rafRef.current = 0;
      paintRef.current();
    });
  };
  const mouse = useDrawMouse({ box, chartRef, main, dataRef, geoRef, cross, repaint }, {
    on: !!gp?.handles, drawings: draw?.drawings ?? NONE, selected: draw?.selected ?? null, placing: !!gp?.onPlace,
    busy: !!gp?.pickArmed || !!compare, magnet: !!gp?.magnet, onGrab: gp?.onGrab, onMove: gp?.onMove,
  });
  // Phase 25: OpenTerm Script. The controller is created on the first `SCRIPT=` (dynamic import), never for charts without one.
  const scripts = gp?.scripts;
  const scriptsRef = useRef<ScriptLayerProps | undefined>(scripts);
  scriptsRef.current = scripts;
  const scriptCtl = useRef<ScriptController | null>(null);
  const scriptMarks = useRef<SeriesMarker<Time>[]>([]);
  const scriptsMounted = useRef(true);
  const scriptsKey = (scripts?.items ?? []).map((s) => `${s.name}(${s.inputs.join("\u0001")})`).join("\n");

  // The worker belongs to the layer: it is stopped when the chart goes away.
  useEffect(() => {
    scriptsMounted.current = true;
    return () => {
      scriptsMounted.current = false;
      scriptCtl.current?.dispose();
      scriptCtl.current = null;
      worker.current?.terminate();
      worker.current = null;
    };
  }, []);

  /** Runs `fn` (series added or removed) and puts the visible range back if lightweight-charts moved it. */
  function keepRange(fn: () => void) {
    const ts = chartRef.current?.timeScale();
    const before = ts?.getVisibleLogicalRange();
    fn();
    if (!ts || !before) return;
    const after = ts.getVisibleLogicalRange();
    if (!after || Math.abs(after.from - before.from) > 1e-6 || Math.abs(after.to - before.to) > 1e-6) ts.setVisibleLogicalRange(before);
  }

  function layoutPanes(ch: IChartApi) {
    const panes = ch.panes();
    for (let i = panes.length - 1; i >= 1; i--) if (panes[i].getSeries().length === 0) ch.removePane(i);
    const rest = ch.panes();
    if (rest.length < 2) return;
    // A stretch factor is a pane's share of the height. Here the shares are pixels that add up to the whole chart, so every pane
    // gets its size at once. (setHeight() one pane after the other squeezed the panes set before it: RSI above MACD was 28 px.)
    const whole = rest.reduce((sum, p) => sum + p.getHeight(), 0);
    const want = rest.map((_, i) => (i === 0 ? 0 : i < basePanes.current ? 110 : 100));
    const lower = want.reduce<number>((a, b) => a + b, 0);
    const fit = Math.min(1, (whole * 0.6) / lower); // the price keeps at least 40% of a small chart
    rest.forEach((p, i) => p.setStretchFactor(i === 0 ? Math.max(1, whole - lower * fit) : Math.max(1, want[i] * fit)));
  }

  /** Pattern marks and event marks share the price series' marker plugin. */
  function applyMarkers() {
    const api = markersApi.current;
    if (!api) return;
    const c = colors.current;
    const ev: SeriesMarker<Time>[] = (eventsRef.current ?? []).map((e) => ({ time: toTime(e.t), position: "aboveBar", shape: "square", color: c.fg, text: e.kind }));
    const pat = [...ind.current.values()].flatMap((e) => e.marks);
    const all = [...pat, ...ev, ...scriptMarks.current];
    all.sort((a, b) => (a.time as number) - (b.time as number));
    api.setMarkers(all);
    gauges.set("chart.markers", pat.length);
    gauges.set("chart.events", ev.length);
  }

  function ensureWorker() {
    if (worker.current) return worker.current;
    const w = new Worker(new URL("./indicators.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (ev: MessageEvent<{ type?: string; id: number; parts: Partial<Record<IndicatorName, Record<string, Float64Array>>> }>) => {
      if (ev.data.type === "library") onLibResult.current(ev.data as unknown as LibraryRes);
      else if (ev.data.type === "script" || ev.data.type === "script-tick") scriptCtl.current?.onMessage(ev.data as unknown as ScriptRes | ScriptTickRes);
      else onIndResult.current(ev.data.id, ev.data.parts);
    };
    worker.current = w;
    return w;
  }

  // ---- hand-over points called by ChartView (published below) ----
  const ops: GpOps = {
    reset(chart) {
      for (const s of [...paneSeries.current, ...[...ind.current.values()].flatMap((e) => e.series), ...[...lib.current.values()].flat()]) chart.removeSeries(s);
      paneSeries.current = [];
      ind.current.clear();
      indReq.current.clear();
      indWant.current.clear();
      lib.current.clear();
      libReq.current.clear();
      libWant.current.clear();
      if (libErr.current.size) {
        libErr.current.clear();
        errCb.current?.({});
      }
      scriptCtl.current?.reset();
    },
    afterMain(s) {
      markersApi.current = createSeriesMarkers(s, []);
      applyMarkers();
    },
    afterPanes(chart, firstPane) {
      (comparePanes ?? []).forEach((cp, k) => {
        const pane = firstPane + k;
        const ls = chart.addSeries(LineSeries, { color: colors.current.cmp, lineWidth: 1, priceLineVisible: false, title: cp.symbol }, pane);
        const pts = [];
        for (let i = 0; i < cp.t.length; i++) if (Number.isFinite(cp.c[i])) pts.push({ time: toTime(cp.t[i]), value: cp.c[i] });
        ls.setData(pts);
        paneSeries.current.push(ls);
        chart.panes()[pane]?.setHeight(110);
      });
      basePanes.current = firstPane + (comparePanes?.length ?? 0);
    },
    seriesCount() {
      let n = paneSeries.current.length;
      for (const e of ind.current.values()) n += e.series.length;
      for (const s of lib.current.values()) n += s.length;
      return n + (scriptCtl.current?.seriesCount() ?? 0);
    },
    eventText(i) {
      const t = data.t[i];
      const hit = (events ?? []).filter((e) => e.t === t);
      return hit.length ? "  [" + hit.map((e) => e.detail).join(" | ") + "]" : "";
    },
    hit(x, y) {
      const g = geoRef.current;
      const d = drawRef.current;
      const b = dataRef.current;
      return g && d && !compareOn.current ? hitTest(d.drawings, x, y, g, 6, { t: b.t, c: b.c }) : null;
    },
    values(i) {
      const read = (list: ISeriesApi<SeriesType>[]) =>
        list.slice(0, 5).map((s) => {
          const d = s.dataByIndex(i) as { value?: number; color?: string } | null;
          return { v: d?.value ?? null, color: d?.color ?? (s.options() as { color?: string }).color ?? "" };
        });
      return Object.fromEntries([...[...ind.current].map(([k, e]) => [k, read(e.series)]), ...[...lib.current].map(([k, l]) => [k, read(l)])]);
    },
    onClick(e) {
      const pk = pickRef.current;
      if (mouse.tookClick()) return; // the end of a drag
      const box = e.currentTarget.getBoundingClientRect();
      const left = chartRef.current ? plotLeft(chartRef.current) : 0;
      const spot = { x: e.clientX - box.left - left, y: e.clientY - box.top, ctrl: e.ctrlKey || e.metaKey };
      const from = gp?.handles ? mouse.dragFrom(spot) : null;
      if (pk.place && main.current && !compareOn.current) {
        const at = mouse.pointAt(spot);
        if (at) pk.place(at, (from && mouse.pointAt(from)) ?? undefined);
        return;
      }
      if (pk.cb && (pk.armed || e.altKey) && main.current && !compareOn.current) {
        const r = e.currentTarget.getBoundingClientRect();
        const px = main.current.coordinateToPrice(e.clientY - r.top);
        pk.cb(px === null ? NaN : (px as number));
        return;
      }
      const onPick = gp?.onPick;
      if (!geoRef.current || !drawRef.current || !onPick || compareOn.current || from) return; // `from`: the chart was scrolled, which selects nothing
      const r = e.currentTarget.getBoundingClientRect();
      onPick(ops.hit(e.clientX - r.left - left, e.clientY - r.top));
    },
    onLive(bar, isNew) {
      scriptCtl.current?.onLive(bar, isNew);
    },
  };
  gpRef.current = gp ? ops : null;

  // Alert lines: dashed "ALRT" price lines on the price series. Re-created after a rebuild (the series is new); a level change
  // touches only these lines, never the series, so zoom and the indicator toggles stay untouched.
  const levelsKey = (alertLevels ?? []).join(",");
  useEffect(() => {
    if (!gp) return;
    const s = main.current;
    const levels = levelsKey ? levelsKey.split(",").map(Number) : [];
    gauges.set("chart.alertLines", 0);
    if (!s || compareOn.current || !levels.length) return;
    const c = colors.current;
    const lines = levels.map((price) => s.createPriceLine({ price, color: c.warn, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "ALRT" }));
    gauges.set("chart.alertLines", lines.length);
    return () => {
      gauges.set("chart.alertLines", 0);
      for (const l of lines) {
        try {
          s.removePriceLine(l);
        } catch {
          /* the series was already replaced by a rebuild */
        }
      }
    };
  // Same dependency list as before the split: the rebuild inputs plus the alert levels.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run on rebuild inputs + levels; `gp` only says whether the layer is on
  }, [levelsKey, data, compare, type, log, lowerPane, comparePanes, ver]);

  // Indicators: a toggle adds or removes only that indicator's series (and its pane); zoom and scroll stay.
  // Runs after the series effect in ChartView, which clears `indWant` whenever it rebuilds, so a rebuild re-adds them all.
  useEffect(() => {
    const ch = chartRef.current;
    if (!ch || !indicators) return;
    const { add, remove } = diffIndicators(indWant.current, indicators);
    if (!remove.length && !(add.length && data.c.length)) return;
    keepRange(() => {
      for (const name of remove) {
        for (const s of ind.current.get(name)?.series ?? []) ch.removeSeries(s);
        ind.current.delete(name);
        indWant.current.delete(name);
        for (const [id, names] of indReq.current) {
          const rest = names.filter((n) => n !== name);
          if (rest.length) indReq.current.set(id, rest);
          else indReq.current.delete(id);
        }
      }
      if (remove.length) {
        layoutPanes(ch);
        applyMarkers();
        publish();
      }
    });
    if (add.length && data.c.length) {
      // Started on the first indicator request: charts without a GP layer never pay for the worker.
      ensureWorker();
      // ONE message for the whole batch: the six bar arrays are copied once, not once per indicator.
      const id = ++reqId.current;
      indReq.current.set(id, add);
      for (const name of add) indWant.current.add(name);
      // Copies: the worker gets its own buffers so `data` stays usable here.
      ensureWorker().postMessage({ id, which: add, series: { t: data.t.slice(), o: data.o.slice(), h: data.h.slice(), l: data.l.slice(), c: data.c.slice(), v: data.v.slice() } });
    }
  // Same dependency list as before the split. The helper functions are re-created every render and read refs, so they are not deps.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run on indicators + rebuild inputs only
  }, [indicators, data, compare, type, log, lowerPane, comparePanes, ver]);

  // Library / formula indicators: the same add/remove-only-this-entry rule, one worker request for a batch of adds.
  const customKey = (custom ?? []).map((x) => x.key).join("\n");
  useEffect(() => {
    const ch = chartRef.current;
    if (!ch || !gp) return;
    const items = customRef.current;
    const { add, remove } = diffIndicators(libWant.current, items.map((x) => x.key));
    if (!remove.length && !(add.length && data.c.length)) return;
    if (remove.length) {
      keepRange(() => {
        for (const key of remove) {
          for (const s of lib.current.get(key) ?? []) ch.removeSeries(s);
          lib.current.delete(key);
          libWant.current.delete(key);
          libErr.current.delete(key);
        }
        for (const [id, keys] of libReq.current) {
          const rest = keys.filter((k) => !remove.includes(k));
          if (rest.length) libReq.current.set(id, rest);
          else libReq.current.delete(id);
        }
        layoutPanes(ch);
        publish();
      });
      errCb.current?.(Object.fromEntries(libErr.current));
    }
    if (add.length && data.c.length) {
      const id = ++reqId.current;
      const send = items.filter((x) => add.includes(x.key)).slice(0, 20);
      libReq.current.set(id, send.map((x) => x.key));
      for (const x of send) libWant.current.add(x.key);
      ensureWorker().postMessage({
        type: "library",
        id,
        series: { t: data.t.slice(), o: data.o.slice(), h: data.h.slice(), l: data.l.slice(), c: data.c.slice(), v: data.v.slice() },
        items: send.map((x) => ({ key: x.key, id: x.id, params: x.params, formula: x.formula })),
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run on the custom keys + rebuild inputs only
  }, [customKey, data, compare, type, log, lowerPane, comparePanes, ver]);

  onLibResult.current = (m) => {
    const ch = chartRef.current;
    const keys = libReq.current.get(m.id);
    if (!ch || !keys) return;
    libReq.current.delete(m.id);
    const c = colors.current;
    const t = dataRef.current.t;
    const palette = [c.acc, c.warn, c.fg, c.up, c.down, c.dim];
    let errChanged = false;
    keepRange(() => {
      for (const key of keys) {
        const r = m.results[key];
        const item = customRef.current.find((x) => x.key === key);
        if (!r || !item || !libWant.current.has(key)) continue;
        if (!r.ok) {
          libErr.current.set(key, `${item.formula !== undefined ? "FORMULA" : "INDICATOR"} ERROR: ${r.error}`);
          errChanged = true;
          continue;
        }
        const pane = r.pane === "price" ? 0 : ch.panes().length;
        const mine: ISeriesApi<SeriesType>[] = [];
        r.data.forEach((vals, j) => {
          const ls = ch.addSeries(LineSeries, { color: palette[j % palette.length], lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, title: j === 0 ? item.label : r.outputs[j] ?? "" }, pane);
          const pts = [];
          for (let i = 0; i < vals.length && i < t.length; i++) pts.push(Number.isFinite(vals[i]) ? { time: toTime(t[i]), value: vals[i] } : { time: toTime(t[i]) });
          ls.setData(pts);
          mine.push(ls);
        });
        lib.current.set(key, mine);
      }
      layoutPanes(ch);
      publish();
    });
    if (errChanged) errCb.current?.(Object.fromEntries(libErr.current));
  };

  onIndResult.current = (id, parts) => {
    const names = indReq.current.get(id);
    const ch = chartRef.current;
    if (names === undefined || !ch) return;
    indReq.current.delete(id);
    keepRange(() => {
      // Draw each indicator from its own group of outputs, then lay out panes / marks / publish ONCE.
      for (const name of names) {
        const r = parts[name];
        if (r && indWant.current.has(name)) drawIndicator(ch, name, r);
      }
      layoutPanes(ch);
      applyMarkers();
      publish();
    });
  };

  function drawIndicator(ch: IChartApi, name: IndicatorName, r: Record<string, Float64Array>) {
    const c = colors.current;
    const t = dataRef.current.t;
    const mine: ISeriesApi<SeriesType>[] = [];
    const pane = ch.panes().length; // at most one new pane per indicator
    const line = (vals: Float64Array, color: string, pn = 0, title = "") => {
      const ls = ch.addSeries(LineSeries, { color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, title }, pn);
      const pts = [];
      for (let i = 0; i < vals.length; i++) pts.push(Number.isFinite(vals[i]) ? { time: toTime(t[i]), value: vals[i] } : { time: toTime(t[i]) });
      ls.setData(pts);
      mine.push(ls);
      return ls;
    };
    if (r.SMA20) line(r.SMA20, c.acc, 0, "SMA20");
    if (r.SMA50) line(r.SMA50, c.warn, 0, "SMA50");
    if (r.EMA20) line(r.EMA20, c.fg, 0, "EMA20");
    // Longer averages. No up / down colours (those mean price direction); the series title tells SMA from EMA.
    if (r.SMA100) line(r.SMA100, c.val, 0, "SMA100");
    if (r.SMA200) line(r.SMA200, c.dim, 0, "SMA200");
    if (r.EMA50) line(r.EMA50, c.warn, 0, "EMA50");
    if (r.EMA200) line(r.EMA200, c.dim, 0, "EMA200");
    if (r.BB_MID) {
      line(r.BB_UP, c.dim, 0, "BB");
      line(r.BB_MID, c.dim, 0);
      line(r.BB_LO, c.dim, 0);
    }
    if (r.VWAP) line(r.VWAP, c.warn, 0, "VWAP");
    // Phase 23: VWAP bands (avwap.ts). Each indicator draws from its own result group, so the keys can repeat across AVWAP / :W / :M.
    if (r.AV_MID) {
      line(r.AV_MID, c.warn, 0, name);
      for (const k of ["AV_U1", "AV_L1", "AV_U2", "AV_L2", "AV_U3", "AV_L3"]) line(r[k], c.dim, 0);
    }
    if (r.RSI) {
      const rs = line(r.RSI, c.acc, pane, "RSI14");
      rs.createPriceLine({ price: 70, color: c.line, lineWidth: 1, axisLabelVisible: false });
      rs.createPriceLine({ price: 30, color: c.line, lineWidth: 1, axisLabelVisible: false });
    }
    if (r.MACD) {
      const hist = ch.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane);
      const hp = [];
      for (let i = 0; i < r.MACD_HIST.length; i++) {
        const v = r.MACD_HIST[i];
        hp.push(Number.isFinite(v) ? { time: toTime(t[i]), value: v, color: v >= 0 ? c.up : c.down } : { time: toTime(t[i]) });
      }
      hist.setData(hp);
      mine.push(hist);
      line(r.MACD, c.acc, pane, "MACD");
      line(r.MACD_SIG, c.warn, pane);
    }
    // Phase 19 overlays on the price pane.
    const tri = (k: string, col: string, title: string) => {
      if (!r[k + "_UP"]) return;
      line(r[k + "_UP"], col, 0, title);
      line(r[k + "_MID"], col, 0);
      line(r[k + "_LO"], col, 0);
    };
    tri("KELT", c.dim, "KELT");
    tri("DONCH", c.dim, "DONCH");
    if (r.SUPERTREND) {
      const ls = ch.addSeries(LineSeries, { color: c.up, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, title: "SUPERTREND" }, 0);
      const pts = [];
      for (let i = 0; i < r.SUPERTREND.length; i++) {
        pts.push(Number.isFinite(r.SUPERTREND[i]) ? { time: toTime(t[i]), value: r.SUPERTREND[i], color: r.SUPERTREND_DIR[i] > 0 ? c.up : c.down } : { time: toTime(t[i]) });
      }
      ls.setData(pts);
      mine.push(ls);
    }
    if (r.PSAR) {
      const ls = ch.addSeries(LineSeries, { color: c.warn, lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, title: "PSAR" }, 0);
      const pts = [];
      for (let i = 0; i < r.PSAR.length; i++) pts.push(Number.isFinite(r.PSAR[i]) ? { time: toTime(t[i]), value: r.PSAR[i] } : { time: toTime(t[i]) });
      ls.setData(pts);
      mine.push(ls);
    }
    if (r.ICHI_TENKAN) {
      line(r.ICHI_TENKAN, c.acc, 0, "TENKAN");
      line(r.ICHI_KIJUN, c.warn, 0, "KIJUN");
      line(r.ICHI_SPANA, c.up, 0, "SPAN A");
      line(r.ICHI_SPANB, c.down, 0, "SPAN B");
      line(r.ICHI_CHIKOU, c.dim, 0, "CHIKOU");
    }
    // Oscillators, one pane each.
    const osc = (vals: Float64Array | undefined, col: string, title: string, levels: number[] = []) => {
      if (!vals) return null;
      const ls = line(vals, col, pane, title);
      for (const price of levels) ls.createPriceLine({ price, color: c.line, lineWidth: 1, axisLabelVisible: false });
      return ls;
    };
    if (r.ATR) osc(r.ATR, c.acc, "ATR14");
    if (r.STOCH_K) { osc(r.STOCH_K, c.acc, "STOCH K", [80, 20]); line(r.STOCH_D, c.warn, pane); }
    if (r.ADX) { osc(r.ADX, c.fg, "ADX14", [25]); line(r.ADX_PDI, c.up, pane); line(r.ADX_MDI, c.down, pane); }
    if (r.OBV) osc(r.OBV, c.acc, "OBV");
    if (r.CCI) osc(r.CCI, c.acc, "CCI20", [100, -100]);
    if (r.WILLR) osc(r.WILLR, c.acc, "%R14", [-20, -80]);
    if (r.MFI) osc(r.MFI, c.acc, "MFI14", [80, 20]);

    // Pattern marks (rule-based, not signals) on the price series; SMC zones as dashed edges.
    const marks: SeriesMarker<Time>[] = [];
    if (r.PAT_CANDLE) {
      for (let i = 0; i < r.PAT_CANDLE.length; i++) {
        const info = PATTERN_INFO[r.PAT_CANDLE[i]];
        if (!info) continue;
        marks.push({ time: toTime(t[i]), position: info.dir < 0 ? "aboveBar" : "belowBar", shape: info.dir < 0 ? "arrowDown" : info.dir > 0 ? "arrowUp" : "circle", color: info.dir < 0 ? c.down : info.dir > 0 ? c.up : c.dim, text: info.short });
      }
    }
    if (r.SMC_SWING && r.SMC_BOS) {
      for (let i = 0; i < r.SMC_SWING.length; i++) {
        const sw = r.SMC_SWING[i];
        const b = r.SMC_BOS[i];
        if (sw) marks.push({ time: toTime(t[i]), position: sw > 0 ? "aboveBar" : "belowBar", shape: "circle", color: c.dim, size: 0.5 });
        if (b) marks.push({ time: toTime(t[i]), position: b > 0 ? "belowBar" : "aboveBar", shape: b > 0 ? "arrowUp" : "arrowDown", color: b > 0 ? c.up : c.down, text: Math.abs(b) === 2 ? "CHOCH" : "BOS" });
      }
      const z = r.SMC_ZONES ?? new Float64Array(0);
      for (let j = 0; j + 5 < z.length; j += 6) {
        const col = z[j] === 1 ? c.dim : z[j + 1] > 0 ? c.up : c.down;
        for (const price of [z[j + 4], z[j + 5]]) {
          const zs = ch.addSeries(LineSeries, { color: col, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, title: price === z[j + 4] ? (z[j] === 1 ? "FVG" : "OB") : "" }, 0);
          zs.setData([{ time: toTime(t[z[j + 2]]), value: price }, { time: toTime(t[z[j + 3]]), value: price }]);
          mine.push(zs);
        }
      }
    }
    // PAT:GEO: each shape as dashed outline segments between its swing pivots, named by a marker at its last pivot.
    if (r.GEO) {
      for (const g of geoUnflat(r.GEO)) {
        const info = GEO_INFO[g.code];
        if (!info) continue;
        const col = info.dir > 0 ? c.up : info.dir < 0 ? c.down : c.dim;
        for (const [a, b] of info.lines) {
          const [pa, pb] = [g.pts[a], g.pts[b]].sort((x, y) => x.i - y.i);
          if (!pa || !pb || pa.i === pb.i || t[pa.i] === undefined || t[pb.i] === undefined) continue;
          const ls = ch.addSeries(LineSeries, { color: col, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }, 0);
          ls.setData([{ time: toTime(t[pa.i]), value: pa.p }, { time: toTime(t[pb.i]), value: pb.p }]);
          mine.push(ls);
        }
        const last = g.pts.reduce((x, y) => (y.i > x.i ? y : x), g.pts[0]);
        if (last && t[last.i] !== undefined) marks.push({ time: toTime(t[last.i]), position: info.dir < 0 ? "aboveBar" : "belowBar", shape: "square", color: col, size: 0.5, text: `${info.name} (RULE)` });
      }
    }
    ind.current.set(name, { series: mine, marks });
  }

  // OpenTerm Script: the same add / remove-only-this-entry rule as the indicators. Runs after ChartView's series effect (which calls
  // `reset` when it rebuilds), so a rebuild draws every script again; an unchanged script is left alone. The controller is a lazy chunk.
  useEffect(() => {
    if (!gp) return;
    const wanted = scriptsRef.current?.items ?? [];
    if (!wanted.length && !scriptCtl.current) return;
    let alive = true;
    void import("./scriptLayer").then((mod) => {
      if (!alive || !scriptsMounted.current) return;
      if (!scriptCtl.current) {
        const host: ScriptHost = {
          chart: () => chartRef.current,
          main: () => main.current,
          data: () => dataRef.current,
          colors: () => colors.current,
          box: () => box.current,
          props: () => scriptsRef.current,
          post: (m) => ensureWorker().postMessage(m),
          keepRange: (fn) => keepRange(fn),
          layoutPanes: (ch) => layoutPanes(ch),
          publish: () => publish(),
          setMarks: (m) => {
            scriptMarks.current = m.map((x) => ({ time: toTime(x.time), position: x.position, shape: x.shape, color: x.color, text: x.text }));
            applyMarkers();
          },
          repaint: () => {
            if (rafRef.current) return;
            rafRef.current = requestAnimationFrame(() => {
              rafRef.current = 0;
              paintRef.current();
            });
          },
        };
        scriptCtl.current = mod.createScriptController(host);
      }
      // Scripts plot raw prices: a % overlay (VS without PANE) rebases the price scale, so they would be drawn at the wrong height.
      scriptCtl.current.sync(scriptsRef.current?.items ?? [], compareOn.current ? "OFF WHILE A % OVERLAY (VS) IS ON: ADD PANE OR REMOVE VS" : undefined);
    });
    return () => {
      alive = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run on the script list + rebuild inputs only; the helpers read refs
  }, [scriptsKey, data, compare, type, log, lowerPane, comparePanes, ver]);

  // Events changed: refresh the markers and the readout (its "[E ...]" suffix).
  useEffect(() => {
    if (!gp) return;
    applyMarkers();
    writeRef.current(cross.current.on ? cross.current.idx : dataRef.current.c.length - 1);
  // Runs only when the events change; everything else is read fresh through refs.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when events change
  }, [events]);

  // The drawings overlay: repainted on pan / zoom / resize / crosshair move (rAF-coalesced, via core.paintRef) and when its inputs change.
  if (gp) {
    paintRef.current = () => {
      const cv = overlay.current;
      const chart = chartRef.current;
      const s = main.current;
      const host = box.current;
      if (!cv || !chart || !s || !host) return;
      // Everything below is measured from the plot's left edge: the overlay starts there when the price scale is on the left.
      const off = plotLeft(chart);
      const w = host.clientWidth - off;
      const h = host.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const d = drawRef.current;
      const drawings = mouse.shown(d?.drawings ?? NONE);
      const bars = dataRef.current;
      const ts = chart.timeScale();
      const plotW = ts.width() || w; // the chart without its price scale; 0 until the first layout
      if (cv.style.left !== `${off}px`) {
        cv.style.left = `${off}px`;
        cv.style.width = `calc(100% - ${off}px)`;
        host.closest<HTMLElement>(".panel")?.style.setProperty("--plot-left", `${off}px`); // for the legend of GUI mode
      }
      const paneH = chart.panes()[0]?.getHeight() ?? h;
      // The library answers 0 (the left edge) for a position between two bars, so ask for the whole bar and add the rest here.
      // Such positions are common: a brush line, a daily drawing seen on weekly bars, a date on a holiday.
      const step = ts.options().barSpacing;
      const xOf = (l: number): number | null => {
        const bar = Math.floor(l);
        const x = Number.isFinite(l) ? ts.logicalToCoordinate(bar as Logical) : null;
        return x === null ? null : x + (l - bar) * step;
      };
      const geo: Geo = {
        toX: (t) => xOf(timeToLogical(t, bars.t)),
        toY: (p) => s.priceToCoordinate(p),
        width: plotW,
        height: paneH,
        logicalOf: (t) => timeToLogical(t, bars.t),
        xOfLogical: xOf,
      };
      geoRef.current = geo;
      // Phase 23: volume profiles and the anchored VWAP (profileOverlay.ts) sit under the drawings.
      const studies = (indicators ?? []).filter((x): x is OverlayStudy => (OVERLAY_STUDIES as readonly string[]).includes(x));
      const vis = ts.getVisibleLogicalRange();
      gauges.set("chart.profiles", compareOn.current ? 0 : paintOverlayStudies({
        ctx, bars, geo, colors: colors.current, studies, drawings,
        visible: vis ? [Math.max(0, Math.floor(vis.from)), Math.ceil(vis.to) + 1] : [0, bars.t.length],
      }));
      // Phase 25: OpenTerm Script stripes, fills, boxes, lines and labels (scriptLayer.ts), under the cone and the drawings.
      if (scriptCtl.current && !compareOn.current) {
        scriptCtl.current.paint(ctx, {
          w: plotW,
          h,
          priceH: paneH,
          visible: vis ? [Math.max(0, Math.floor(vis.from)), Math.ceil(vis.to) + 1] : [0, bars.t.length],
          xOf: (l) => geo.xOfLogical?.(l) ?? null,
          yMain: (p) => s.priceToCoordinate(p),
        });
      }
      // Phase 28: the probability cone (1 SD solid, 2 SD dashed), from the last close out to each expiry.
      const coneV = coneRef.current && !compareOn.current && bars.t.length ? coneVertices(coneRef.current, bars.t, bars.c[bars.c.length - 1]) : [];
      gauges.set("chart.cone", coneV.length);
      if (coneV.length) {
        ctx.save();
        ctx.lineWidth = 1;
        for (const [key, col, dash] of [["1", colors.current.acc, [] as number[]], ["2", colors.current.dim, [4, 3]]] as [string, string, number[]][]) {
          ctx.strokeStyle = col;
          ctx.setLineDash(dash);
          for (const side of ["lo", "hi"] as const) {
            ctx.beginPath();
            coneV.forEach((v, j) => {
              const x = geo.xOfLogical?.(v.x) ?? null;
              const y = geo.toY(v[`${side}${key}` as "lo1"]);
              if (x === null || y === null) return;
              if (j === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            });
            ctx.stroke();
          }
        }
        ctx.restore();
      }
      if (!d || compareOn.current || (!drawings.length && !d.pending)) {
        gauges.set("chart.drawSegs", 0);
        return;
      }
      const c = colors.current;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, plotW, paneH);
      ctx.clip();
      ctx.font = `${c.fs}px ${c.font}`;
      ctx.lineWidth = 1;
      let nSegs = 0;
      let style: Drawing["dash"]; // the line style of the drawing being painted
      // Paints one drawing's primitives (drawings.ts `prims`) in one colour; `dashAll` marks a drawing still being placed.
      // Fills are flat and faint (profit / loss zones, measure boxes): colour carries meaning, nothing decorative.
      const paint = (list: Prim[], col: string, dashAll: boolean) => {
        for (const pr of list) {
          nSegs++;
          ctx.strokeStyle = col;
          ctx.fillStyle = col;
          ctx.setLineDash(dashAll || ("dash" in pr && pr.dash) ? [4, 3] : style ? DASHES[style] : []);
          if (pr.k === "seg") {
            ctx.beginPath();
            ctx.moveTo(pr.x1, pr.y1);
            ctx.lineTo(pr.x2, pr.y2);
            ctx.stroke();
            const text = pr.label ? `${pr.label} ${fmtPrice(pr.price ?? NaN)}` : pr.price !== undefined ? fmtPrice(pr.price) : "";
            if (text) ctx.fillText(text, Math.max(2, pr.x2 - ctx.measureText(text).width - 4), pr.y1 - 2);
          } else if (pr.k === "poly") {
            ctx.beginPath();
            if (pr.smooth) {
              // Each point bends the line; the curve joins half way between two points, so it has no corners.
              const n = pr.xs.length;
              ctx.moveTo(pr.xs[0], pr.ys[0]);
              for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(pr.xs[i], pr.ys[i], (pr.xs[i] + pr.xs[i + 1]) / 2, (pr.ys[i] + pr.ys[i + 1]) / 2);
              ctx.lineTo(pr.xs[n - 1], pr.ys[n - 1]);
            } else pr.xs.forEach((x, i) => (i ? ctx.lineTo(x, pr.ys[i]) : ctx.moveTo(x, pr.ys[i])));
            if (pr.closed) ctx.closePath();
            if (pr.fill) {
              ctx.fillStyle = pr.fill === "up" ? c.up : c.down;
              ctx.globalAlpha = 0.18;
              ctx.fill();
              ctx.globalAlpha = 1;
              ctx.fillStyle = col;
            }
            ctx.stroke();
          } else if (pr.k === "ellipse") {
            ctx.beginPath();
            ctx.ellipse(pr.cx, pr.cy, Math.max(0.5, pr.rx), Math.max(0.5, pr.ry), 0, 0, 2 * Math.PI);
            ctx.stroke();
          } else if (pr.k === "icon") {
            ctx.save();
            ctx.font = `${pr.size}px "Segoe UI Emoji", "Segoe UI Symbol", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(pr.text, pr.x, pr.y);
            ctx.restore();
          } else {
            const w = ctx.measureText(pr.text).width;
            const x0 = pr.align === "center" ? pr.x - w / 2 : pr.x;
            if (pr.box) {
              ctx.fillStyle = c.bg;
              ctx.fillRect(x0 - 2, pr.y - c.fs, w + 4, c.fs + 3);
              ctx.setLineDash([]);
              ctx.strokeRect(x0 - 2, pr.y - c.fs, w + 4, c.fs + 3);
            }
            ctx.fillStyle = pr.tone === "up" ? c.up : pr.tone === "down" ? c.down : col;
            ctx.fillText(pr.text, x0, pr.y);
          }
        }
      };
      const ctxBars = { t: bars.t, c: bars.c };
      const own = gp.handles;
      for (const dr of drawings) {
        if (dr.hidden) continue;
        const on = dr.id === d.selected;
        style = dr.dash;
        ctx.lineWidth = dr.width ?? (own ? 2 : 1);
        paint(prims(dr, geo, ctxBars), on && !own ? c.warn : (dr.color ?? (own ? DRAW_BLUE : c.fg)), false);
        if (!own || (!on && dr.id !== mouse.hover())) continue;
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        ctx.strokeStyle = DRAW_BLUE;
        ctx.fillStyle = c.bg;
        // A hand-drawn line has far too many points to show each one: its two ends say which one is selected.
        for (const pt of dr.kind === "BRUSH" ? [dr.pts[0], dr.pts[dr.pts.length - 1]] : dr.pts) {
          const [x, y] = [geo.toX(pt.t), geo.toY(pt.p)];
          if (x === null || y === null) continue;
          if (dr.kind === "ICON") {
            // A frame around it: a dot in the middle would cover the icon.
            const half = ICON_PX[(dr.width ?? 2) - 1] / 2 + 4;
            ctx.strokeRect(x - half, y - half, half * 2, half * 2);
            continue;
          }
          ctx.beginPath();
          ctx.arc(x, y, 5, 0, 2 * Math.PI);
          ctx.fill();
          ctx.stroke();
        }
      }
      style = undefined;
      ctx.lineWidth = 1;
      if (d.pending) {
        // While placing, the crosshair bar (at the chosen OHLC anchor) stands in for the next anchor.
        const i = cross.current.on ? cross.current.idx : -1;
        const pts = [...d.pending.pts];
        // GUI mode: the line follows the pointer. When the arrow keys moved last, the keyboard's crosshair bar counts, as in the other modes.
        const aim = mouse.aim();
        if (aim && pts.length < NEEDED[d.pending.kind]) pts.push(aim);
        else if (i >= 0 && i < bars.t.length && pts.length < NEEDED[d.pending.kind]) {
          const px = d.pending.anchor === "H" ? bars.h[i] : d.pending.anchor === "L" ? bars.l[i] : d.pending.anchor === "O" ? bars.o[i] : bars.c[i];
          pts.push({ t: bars.t[i], p: px });
        }
        if (own) ctx.lineWidth = 2;
        paint(pendingPrims(d.pending.kind, pts, geo, ctxBars), own ? DRAW_BLUE : c.acc, !own);
      }
      ctx.restore();
      gauges.set("chart.drawSegs", nSegs);
    };
  }
  useEffect(() => {
    if (!gp) return;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      paintRef.current();
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- repaint when the drawings or the chart's inputs change
  }, [draw, data, indicators, comparePanes, compare, ver, gp?.cone]);

  return { overlay };
}
