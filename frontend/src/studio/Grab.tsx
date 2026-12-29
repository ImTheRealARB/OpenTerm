import { useEffect, useRef, type PointerEvent } from "react";
import type { ChartOverlayProps } from "../chart/guiParts";
import { thin, TOOLS, type DPoint } from "../chart/drawings";
import { boxZoom, zoomed } from "./zoom";

/**
 * A sheet over the chart that takes the mouse while the brush or the box zoom is on. It writes its line straight into the page, so a
 * move of the mouse costs no React render; the chart hears of it once, when the button is let go.
 */
export function Grab({ chart, tool }: { chart: ChartOverlayProps; tool: "brush" | "zoom" }) {
  const line = useRef<SVGPolylineElement>(null);
  const drawn = useRef<{ x: number; y: number }[]>([]); // in window coordinates
  const sheet = useRef<HTMLDivElement>(null);
  const show = () => {
    const r = sheet.current!.getBoundingClientRect();
    const ps = drawn.current;
    const [a, b] = [ps[0], ps[ps.length - 1]];
    const pts = !ps.length ? [] : tool === "brush" ? ps : [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a];
    line.current!.setAttribute("points", pts.map((p) => `${p.x - r.left},${p.y - r.top}`).join(" "));
  };
  const add = (e: globalThis.PointerEvent | PointerEvent) => {
    // The browser joins fast moves into one event; the brush asks for each of them, or a quick stroke gets corners.
    const native = "nativeEvent" in e ? e.nativeEvent : e;
    const all = tool === "brush" ? (native.getCoalescedEvents?.() ?? []) : [];
    for (const p of all.length ? all : [native]) drawn.current.push({ x: p.clientX, y: p.clientY });
    show();
  };
  const end = () => {
    const ps = drawn.current;
    drawn.current = [];
    show();
    if (ps.length < 2) return;
    const [a, b] = [ps[0], ps[ps.length - 1]];
    if (tool === "zoom") {
      boxZoom.set(() => null);
      if (Math.abs(b.x - a.x) < 6) return; // a click, not a box
      zoomed(chart);
      chart.chart.current?.zoomBox(a, b);
      return;
    }
    const at = thin(ps, TOOLS.BRUSH.max).map((p) => chart.chart.current?.at(p.x, p.y)).filter((p): p is DPoint => !!p);
    if (at.length > 1) chart.placeStroke(at);
  };
  useEffect(() => {
    if (tool !== "zoom") return; // GP itself ends the brush with Esc
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      boxZoom.set(() => null);
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [tool]);
  return (
    <div
      ref={sheet} className="st-grab" data-testid={`grab-${tool}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drawn.current = [];
        add(e);
      }}
      onPointerMove={(e) => { if (drawn.current.length) add(e); }}
      onPointerUp={end}
      onPointerCancel={() => { drawn.current = []; show(); }}
    >
      <svg><polyline ref={line} className={tool} /></svg>
    </div>
  );
}
