import { useEffect, useRef } from "react";
import type { ChartOverlayProps } from "../chart/guiParts";
import { fmtChg, fmtPct } from "../format";
import { createStore } from "../state/store";
import { focusPanel } from "../state/workspace";

/** The chart (panel id) whose next press starts a measurement: the ruler button turns it on. Shift with the mouse needs no button. */
export const measuring = createStore<number | null>(null);

/** How long a stretch of time is, in the unit one would say it in. */
export function span(seconds: number): string {
  const [n, word] = seconds < 3600 ? [seconds / 60, "minute"] : seconds < 86400 ? [seconds / 3600, "hour"] : [seconds / 86400, "day"];
  const shown = Math.round(n).toLocaleString("en-US");
  return `${shown} ${word}${shown === "1" ? "" : "s"}`;
}

/**
 * How much the price changed between two bars, from close to close: press at one, pull to the other. (Or click, move and click.) It always
 * reads from the earlier bar to the later one. Nothing is saved: the next click, key or turn of the wheel takes it away. What should stay
 * on the chart is a drawing (Info line, Price and date range).
 * It writes straight into the page, so a move of the mouse costs no React render.
 */
export function Measure({ chart }: { chart: ChartOverlayProps }) {
  const box = useRef<HTMLDivElement>(null);
  const now = useRef(chart);
  now.current = chart;
  const clear = useRef(() => {});

  useEffect(() => {
    const el = box.current!;
    const host = el.parentElement!.parentElement!; // GP's own box: the chart and the overlay
    const [area, line] = [el.querySelector("rect")!, el.querySelector("polyline")!];
    const text = el.querySelector("output")!;
    let bars: [number, number] | null = null;
    let state: "off" | "pull" | "follow" | "shown" = "off";
    let from = 0; // where the button went down, to tell a click from a pull
    let eat = false; // the click that ends our press is not a click on the chart
    let timer = 0;

    const draw = () => {
      const c = now.current.chart.current;
      const [a, b] = bars ? [c?.spot(Math.min(...bars)), c?.spot(Math.max(...bars))] : [];
      el.hidden = !a || !b;
      if (!bars || !a || !b) return;
      const r = el.getBoundingClientRect();
      const [xa, ya, xb, yb] = [a.x - r.left, a.y - r.top, b.x - r.left, b.y - r.top];
      const change = b.price - a.price;
      el.className = `st-measure ${change < 0 ? "down" : "up"}`;
      for (const [k, v] of Object.entries({ x: xa, y: 0, width: Math.max(1, xb - xa), height: a.height })) area.setAttribute(k, String(v));
      line.setAttribute("points", `${xa},${a.height} ${xa},${ya} ${xb},${yb} ${xb},${a.height}`);
      const n = Math.abs(bars[1] - bars[0]);
      text.firstElementChild!.textContent = `${fmtChg(change, b.price, now.current.symbol)} (${a.price ? fmtPct((change / a.price) * 100) : "-"})`;
      text.lastElementChild!.textContent = `${a.date} to ${b.date} · ${n} ${n === 1 ? "bar" : "bars"}, ${span(b.t - a.t)}`;
      // Over the higher of the two prices, and never outside the chart.
      const [w, h] = [text.offsetWidth, text.offsetHeight];
      text.style.left = `${Math.max(4, Math.min(r.width - w - 4, (xa + xb) / 2 - w / 2))}px`;
      text.style.top = `${Math.max(4, Math.min(ya, yb) - h - 12)}px`;
    };
    const set = (s: typeof state) => {
      state = s;
      if (s === "off") bars = null;
      clearInterval(timer);
      // A live price moves the last bar and the price scale under it.
      if (s === "shown") timer = window.setInterval(draw, 250);
      draw();
    };
    clear.current = () => set("off");

    const move = (e: PointerEvent) => {
      if (state !== "pull" && state !== "follow") return;
      const i = now.current.chart.current?.barAt(e.clientX);
      if (i == null || !bars || i === bars[1]) return;
      bars[1] = i;
      draw();
    };
    const end = () => {
      measuring.set(() => null);
      set("shown");
    };
    const down = (e: PointerEvent) => {
      eat = false;
      const c = now.current;
      if (state === "follow") {
        move(e);
        end();
      } else {
        if (state === "shown") set("off");
        const on = e.shiftKey || measuring.get() === c.panelId;
        if (!on || e.button !== 0 || c.placing || (e.target as HTMLElement).closest("button, input, .st-grab, .st-db, .st-ql, .st-dlg, .st-menu")) return;
        if (c.chart.current?.at(e.clientX, e.clientY) == null) return; // beside the prices: a scale, or the pane of an indicator
        const i = c.chart.current.barAt(e.clientX);
        if (i === null) return;
        focusPanel(c.panelId);
        bars = [i, i];
        from = e.clientX;
        set("pull");
      }
      eat = true;
      e.preventDefault(); // no mouse events follow: the chart would scroll along
      e.stopPropagation();
    };
    const up = (e: PointerEvent) => {
      if (state !== "pull") return;
      if (Math.abs(e.clientX - from) < 4) state = "follow"; // a click: the second end follows the mouse until the next one
      else end();
    };
    const mouse = (e: MouseEvent) => {
      if (!eat) return;
      if (e.type === "click") eat = false;
      e.stopPropagation();
    };
    const key = (e: KeyboardEvent) => {
      const armed = measuring.get() === now.current.panelId;
      if ((state === "off" && !armed) || ["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
      set("off");
      measuring.set((id) => (id === now.current.panelId ? null : id));
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
    };
    const wheel = () => state !== "off" && set("off");
    host.addEventListener("pointerdown", down, true);
    host.addEventListener("mousedown", mouse, true);
    host.addEventListener("click", mouse, true);
    host.addEventListener("wheel", wheel, { capture: true, passive: true });
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key, true);
    return () => {
      clearInterval(timer);
      host.removeEventListener("pointerdown", down, true);
      host.removeEventListener("mousedown", mouse, true);
      host.removeEventListener("click", mouse, true);
      host.removeEventListener("wheel", wheel, true);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key, true);
    };
  }, []);
  // Other bars, or the same ones drawn in another way: the numbers of the two bars mean nothing any more.
  useEffect(() => clear.current(), [chart.symbol, chart.interval, chart.p.range, chart.p.type]);
  useEffect(() => () => measuring.set((id) => (id === chart.panelId ? null : id)), [chart.panelId]);

  return (
    <div ref={box} className="st-measure" data-testid="measure" hidden>
      <svg aria-hidden="true"><rect /><polyline /></svg>
      <output><b /><span /></output>
    </div>
  );
}
