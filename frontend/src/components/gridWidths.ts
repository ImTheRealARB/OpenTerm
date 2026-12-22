/**
 * Column widths for the canvas grid (components/Grid.tsx). Pure, so it is unit-tested.
 *
 * Every column declares a width in characters. On a wide panel that left half the panel empty while names and notes were cut with
 * "…". So when there is room to spare, the columns whose text is cut take it: the smallest shortfall is fixed first, which
 * completes as many columns as possible. A column never shrinks, and a grid that already fills its panel is untouched.
 */
import type { Column } from "./Grid";

/** Rows read to find the longest text. Enough for a full screen, small enough to run on every new table. */
const SAMPLE = 200;

/**
 * @param spare  free characters to the right of the last column
 * @param band   section rows ("Americas"): their one title spans the whole row, so it must not widen column 0
 * @returns the same array when nothing changes (so callers can compare by identity), else a copy with wider columns
 */
export function growColumns<R>(cols: Column<R>[], rows: R[], spare: number, band?: (row: R) => boolean): Column<R>[] {
  if (spare < 1 || rows.length === 0) return cols;
  const short: { i: number; by: number }[] = [];
  const n = Math.min(rows.length, SAMPLE);
  cols.forEach((c, i) => {
    if (c.draw || c.aux) return; // drawn cells (sparkline, change bar) and one-letter flags have a fixed size
    let need = c.title.length;
    for (let r = 0; r < n; r++) if (!band?.(rows[r])) need = Math.max(need, c.text(rows[r]).length);
    if (need > c.width) short.push({ i, by: need - c.width });
  });
  if (!short.length) return cols;
  short.sort((a, b) => a.by - b.by);
  const out = cols.slice();
  let left = Math.floor(spare);
  short.forEach((s, k) => {
    const add = Math.min(s.by, Math.floor(left / (short.length - k))); // an equal share of what is left, never more than needed
    if (add < 1) return;
    out[s.i] = { ...cols[s.i], width: cols[s.i].width + add };
    left -= add;
  });
  return out;
}
