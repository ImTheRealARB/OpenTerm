/**
 * The mouse on a chart's drawings, in GUI mode: take a line and move it, take one of its points, and see the line that is being placed
 * follow the pointer. Nothing here makes React render while the mouse moves: the overlay canvas is painted again (one frame at a time)
 * and the chart hears of the result once, when the button is let go. That also makes a drag exactly one step for Undo.
 */
import { plotLeft } from "./plot";
import { useEffect, useRef, type RefObject } from "react";
import type { IChartApi, ISeriesApi, SeriesType } from "lightweight-charts";
import type { BarData } from "./chartBase";
import { cleanPrice, gripAt, magnetPrice, movedBy, type Grip } from "./dragDraw";
import { logicalToTime, type DPoint, type Drawing, type Geo } from "./drawings";

interface Spot {
  x: number;
  y: number;
  /** Ctrl turns the magnet round while it is held. */
  ctrl: boolean;
}

export interface DrawMouseInputs {
  on: boolean;
  drawings: readonly Drawing[];
  selected: string | null;
  /** A drawing is being placed: the pointer shows its next point. */
  placing: boolean;
  /** The next click means something else (an alert's price, a compare chart): lines cannot be taken. */
  busy: boolean;
  magnet: boolean;
  onGrab?: (id: string) => void;
  onMove?: (id: string, pts: DPoint[]) => void;
}

interface Core {
  box: RefObject<HTMLDivElement | null>;
  chartRef: RefObject<IChartApi | null>;
  main: RefObject<ISeriesApi<SeriesType> | null>;
  dataRef: RefObject<BarData>;
  geoRef: RefObject<Geo | null>;
  cross: RefObject<{ on: boolean; idx: number }>;
  /** Paints the overlay in the next frame. */
  repaint: () => void;
}

export interface DrawMouse {
  /** The list to paint: a drawing that is being dragged has its points of now. */
  shown(ds: Drawing[]): Drawing[];
  /** The drawing under the pointer (its points are shown, so one can see what to take). */
  hover(): string | null;
  /** The point a drawing that is being placed would get now, or null when the keyboard moved last. */
  aim(): DPoint | null;
  /** The time and price at a spot of the chart box, with the magnet. Null outside the price pane. */
  pointAt(s: Spot): DPoint | null;
  /** Where the button went down, if the mouse has moved since then (a drag, not a click). */
  dragFrom(s: Spot): Spot | null;
  /** True once after a drawing was dragged: the click that the browser sends afterwards is not one. */
  tookClick(): boolean;
}

/** Less than this is a click by a hand that shakes a little. */
const DRAG_PX = 4;

export function useDrawMouse(core: Core, inputs: DrawMouseInputs): DrawMouse {
  const { box, chartRef, main, dataRef, geoRef, cross, repaint } = core;
  const now = useRef(inputs);
  now.current = inputs;
  const moved = useRef<{ list: readonly Drawing[]; id: string; pts: DPoint[] } | null>(null);
  const over = useRef<string | null>(null);
  const pointer = useRef<(Spot & { idx: number }) | null>(null);
  const down = useRef<Spot | null>(null);
  const swallow = useRef(false);

  const api = useRef<DrawMouse | null>(null);
  api.current ??= {
    // `moved` belongs to one list. The new list that follows a drop already has the new points, so there is no frame with the old ones.
    shown(ds) {
      const m = moved.current;
      return m && m.list === ds ? ds.map((d) => (d.id === m.id ? { ...d, pts: m.pts } : d)) : ds;
    },
    hover: () => over.current,
    aim() {
      const s = pointer.current;
      return now.current.placing && s && s.idx === cross.current.idx ? api.current!.pointAt(s) : null;
    },
    pointAt({ x, y, ctrl }) {
      const chart = chartRef.current;
      const s = main.current;
      const g = geoRef.current;
      const b = dataRef.current;
      if (!chart || !s || !g || x < 0 || x > g.width || y < 0 || y > (g.height ?? Infinity)) return null;
      const bar = chart.timeScale().coordinateToLogical(x);
      const raw = s.coordinateToPrice(y);
      if (bar === null || raw === null) return null;
      const i = Math.round(bar);
      // Right of the newest candle there is no bar: the time goes on in steps of the last one, so a line can end in the future.
      const t = i >= 0 && i < b.t.length ? b.t[i] : logicalToTime(i, b.t);
      if (!Number.isFinite(t)) return null;
      const snap = now.current.magnet !== ctrl ? magnetPrice([b.o[i], b.h[i], b.l[i], b.c[i]], y, g.toY) : null;
      return { t, p: cleanPrice(snap ?? (raw as number)) };
    },
    dragFrom(s) {
      const d = down.current;
      return d && Math.hypot(s.x - d.x, s.y - d.y) >= DRAG_PX ? d : null;
    },
    tookClick() {
      const was = swallow.current;
      swallow.current = false;
      return was;
    },
  };

  useEffect(() => {
    const el = box.current;
    if (!el || !inputs.on) return;
    // Where the box is. Read before the chart library answers the same mouse move: it writes the numbers of the legend, and a measurement after a
    // write makes the browser lay out the whole page again, on every move.
    let at = el.getBoundingClientRect();
    const measure = () => void (at = el.getBoundingClientRect());
    const spot = (e: MouseEvent): Spot => {
      const r = e.type === "mousemove" && !held ? at : el.getBoundingClientRect();
      return { x: e.clientX - r.left - (chartRef.current ? plotLeft(chartRef.current) : 0), y: e.clientY - r.top, ctrl: e.ctrlKey || e.metaKey };
    };
    const grip = (s: Spot): Grip | null => {
      const { drawings, selected, placing, busy } = now.current;
      const g = geoRef.current;
      if (!g || placing || busy || !drawings.length || s.x > g.width || s.y > (g.height ?? Infinity)) return null;
      const b = dataRef.current;
      return gripAt(drawings, s.x, s.y, g, over.current ?? selected, { t: b.t, c: b.c });
    };
    let held: { grip: Grip; from: Spot; start: Drawing } | null = null;
    const setOver = (id: string | null, cursor: string) => {
      el.style.cursor = cursor;
      if (over.current === id) return;
      over.current = id;
      repaint();
    };
    const look = (s: Spot) => {
      const g = grip(s);
      const locked = g && now.current.drawings.find((d) => d.id === g.id)?.locked;
      setOver(g?.id ?? null, !g ? "" : locked ? "pointer" : g.part === "all" ? "grab" : "move");
    };

    const drag = (e: MouseEvent) => {
      if (!held) return;
      const s = spot(e);
      if (!moved.current && Math.hypot(s.x - held.from.x, s.y - held.from.y) < DRAG_PX) return;
      const g = geoRef.current;
      const chart = chartRef.current;
      if (!g || !chart) return;
      const { start, from, grip: { part } } = held;
      let pts: DPoint[] | null;
      if (part === "all") pts = movedBy(start.pts, s.x - from.x, s.y - from.y, g, dataRef.current.t, chart.timeScale().options().barSpacing, (y) => main.current?.coordinateToPrice(y) ?? null);
      else {
        // The point stays at the edge when the pointer leaves the chart.
        const at = api.current!.pointAt({ ...s, x: Math.max(0, Math.min(g.width, s.x)), y: Math.max(0, Math.min((g.height ?? Infinity) - 1, s.y)) });
        pts = at && start.pts.map((p, i) => (i === part ? at : p));
      }
      if (!pts) return;
      moved.current = { list: now.current.drawings, id: start.id, pts };
      el.style.cursor = "grabbing";
      repaint();
    };
    const finish = (keep: boolean) => {
      window.removeEventListener("mousemove", drag, true);
      window.removeEventListener("mouseup", drop, true);
      window.removeEventListener("keydown", stop, true);
      window.removeEventListener("blur", quit);
      const m = moved.current;
      held = null;
      el.style.cursor = "";
      if (!m) return;
      swallow.current = true;
      // The list changed under the drag (another chart of the same security, Undo): its points win over ours.
      if (keep && m.list === now.current.drawings) now.current.onMove?.(m.id, m.pts);
      else moved.current = null;
      repaint();
    };
    const drop = () => finish(true);
    const quit = () => finish(false);
    const stop = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    };
    const onDown = (e: MouseEvent) => {
      const s = spot(e);
      down.current = s;
      swallow.current = false;
      moved.current = null;
      if (e.button !== 0) return;
      const g = geoRef.current;
      if (now.current.placing) {
        // Press, pull and let go draws a line too, so the chart must not scroll meanwhile.
        if (g && s.x <= g.width) e.stopPropagation();
        return;
      }
      if (e.altKey) return; // Alt+click sets an alert
      const grabbed = grip(s);
      const start = grabbed && now.current.drawings.find((d) => d.id === grabbed.id);
      if (!grabbed || !start || start.locked) return;
      e.stopPropagation(); // the chart would scroll along
      now.current.onGrab?.(start.id);
      held = { grip: grabbed, from: s, start };
      window.addEventListener("mousemove", drag, true);
      window.addEventListener("mouseup", drop, true);
      window.addEventListener("keydown", stop, true);
      window.addEventListener("blur", quit);
    };
    const onHover = (e: MouseEvent) => {
      const s = spot(e);
      pointer.current = { ...s, idx: cross.current.idx };
      if (now.current.placing) {
        setOver(null, "");
        return repaint();
      }
      if (!held && !e.buttons) look(s);
    };
    const onLeave = () => {
      pointer.current = null;
      if (!held) setOver(null, "");
      if (now.current.placing) repaint();
    };
    // In the capture phase: before the chart library, whose own listeners sit on elements inside this box.
    el.addEventListener("mousedown", onDown, true);
    el.addEventListener("mousemove", measure, true);
    el.addEventListener("mousemove", onHover);
    el.addEventListener("mouseleave", onLeave);
    return () => {
      finish(false);
      el.style.cursor = "";
      over.current = null;
      el.removeEventListener("mousedown", onDown, true);
      el.removeEventListener("mousemove", measure, true);
      el.removeEventListener("mousemove", onHover);
      el.removeEventListener("mouseleave", onLeave);
    };
  // The listeners are put on once; what they need of the newest render they read from `now`.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- refs and `repaint` (reads refs only) never go stale
  }, [inputs.on]);

  return api.current;
}
