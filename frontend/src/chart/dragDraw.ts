/**
 * Moving drawings with the mouse: the pure part (what was grabbed, where its points go). `drawMouse.ts` listens to the mouse.
 *
 * Everything is worked out in pixels and then turned back into time and price. Adding a price difference instead would be wrong on a
 * logarithmic scale, where the same price step is a different height at every level: the line would bend while it moves.
 */
import { hitTest, logicalToTime, timeToLogical, type BarsCtx, type DPoint, type Drawing, type Geo } from "./drawings";

/** What the mouse holds: a whole drawing, or one of its points (its number in `pts`). */
export interface Grip {
  id: string;
  part: number | "all";
}
/** How near (px) the pointer must be to a point to take hold of that point and not of the whole line. */
const POINT_PX = 9;
/** How far (px) the magnet reaches. Farther away the pointer's own price counts, so free space above a candle stays usable. */
export const MAGNET_PX = 40;

/** What lies under the pointer. `near` is a drawing whose points are on show (selected or hovered): its points win over other lines. */
export function gripAt(ds: readonly Drawing[], x: number, y: number, g: Geo, near: string | null, bars?: BarsCtx): Grip | null {
  const pointOf = (d: Drawing | undefined): Grip | null => {
    // A brush line has hundreds of points and an icon has one in its middle: both only move as a whole.
    if (!d || d.hidden || d.kind === "BRUSH" || d.kind === "ICON") return null;
    let best = POINT_PX;
    let part = -1;
    d.pts.forEach((p, i) => {
      const [px, py] = [g.toX(p.t), g.toY(p.p)];
      const far = px === null || py === null ? Infinity : Math.hypot(px - x, py - y);
      if (far <= best) [best, part] = [far, i];
    });
    return part < 0 ? null : { id: d.id, part };
  };
  const held = pointOf(ds.find((d) => d.id === near));
  if (held) return held;
  const id = hitTest(ds as Drawing[], x, y, g, 6, bars);
  return id === null ? null : (pointOf(ds.find((d) => d.id === id)) ?? { id, part: "all" });
}

/** A price as it is stored: 8 digits, so 1220.699951171875 becomes 1220.7. */
export const cleanPrice = (p: number): number => Number(p.toPrecision(8));

/**
 * The points of a drawing moved as a whole by `dx`, `dy` px. Sideways it moves by whole bars, so a point that sat on a candle sits on
 * one again. `priceAt` is the chart's own "price at this height". Null when a point has no place on the chart.
 */
export function movedBy(pts: readonly DPoint[], dx: number, dy: number, g: Geo, times: ArrayLike<number>, barPx: number, priceAt: (y: number) => number | null): DPoint[] | null {
  const shift = Math.round(dx / barPx);
  const out: DPoint[] = [];
  for (const pt of pts) {
    const y = dy === 0 ? null : g.toY(pt.p);
    const p = dy === 0 ? pt.p : y === null ? null : priceAt(y + dy);
    const t = shift === 0 ? pt.t : logicalToTime(timeToLogical(pt.t, times) + shift, times);
    if (p === null || !Number.isFinite(p) || !Number.isFinite(t)) return null;
    out.push({ t, p: dy === 0 ? p : cleanPrice(p) });
  }
  return out;
}

/** The magnet: the open, high, low or close nearest to the pointer, or null when none is within `reach` px. */
export function magnetPrice(prices: readonly number[], y: number, toY: (p: number) => number | null, reach = MAGNET_PX): number | null {
  let best = reach;
  let out: number | null = null;
  for (const p of prices) {
    const py = Number.isFinite(p) ? toY(p) : null;
    if (py !== null && Math.abs(py - y) <= best) [best, out] = [Math.abs(py - y), p];
  }
  return out;
}
