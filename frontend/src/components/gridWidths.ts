/**
 * Column widths for the canvas grid (components/Grid.tsx). Pure, so it is unit-tested.
 *
 * Every column declares a width in characters. On a wide panel that left half the panel empty while names and notes were cut with
 * "…". So when there is room to spare, the columns whose text is cut take it: the smallest shortfall is fixed first, which
 * completes as many columns as possible. A column never shrinks, and a grid that already fills its panel is untouched.
 */
import type { Column } from "./Grid";
import { plainHeading } from "./plainHeading";

/** What cells hold most: a price, a title and a ticker. */
const TYPICAL = ["1,234.50", "Change", "RELIANCE.NS"];
/**
 * The width one character of a column takes. A terminal font has one width for all. In GUI mode's fonts letters differ, and the
 * "0" alone misleads: it is 11% wider in Geist than in Segoe UI while words are only 5% wider, so columns came out too wide and
 * tables scrolled sideways. So the widest of a few typical cells decides, which also suits any font the user picks.
 */
export function charWidth(ctx: Pick<CanvasRenderingContext2D, "measureText">, words: boolean): number {
  return words ? Math.max(...TYPICAL.map((t) => ctx.measureText(t).width / t.length)) : ctx.measureText("0").width;
}

/** Rows read to find the longest text. Enough for a full screen, small enough to run on every new table. */
const SAMPLE = 200;

/** Letters of a column's longest text, its title included. */
function longest<R>(c: Column<R>, rows: R[], band?: (row: R) => boolean): number {
  let need = Math.max(c.title.length, plainHeading(c.title).length); // GUI mode writes CTRY as "Country"
  for (let r = 0, n = Math.min(rows.length, SAMPLE); r < n; r++) if (!band?.(rows[r])) need = Math.max(need, c.text(rows[r]).length);
  return need;
}

/**
 * @param spare  free characters to the right of the last column
 * @param band   section rows ("Americas"): their one title spans the whole row, so it must not widen column 0
 * @returns the same array when nothing changes (so callers can compare by identity), else a copy with wider columns
 */
export function growColumns<R>(cols: Column<R>[], rows: R[], spare: number, band?: (row: R) => boolean): Column<R>[] {
  if (spare < 1 || rows.length === 0) return cols;
  const short: { i: number; by: number }[] = [];
  cols.forEach((c, i) => {
    if (c.draw || c.aux) return; // drawn cells (sparkline, change bar) and one-letter flags have a fixed size
    const need = longest(c, rows, band);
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

/** GUI mode writes some titles in words ("IV SRC" is "IV from"): a column is never narrower than its title, also in a table that has to scroll. Same array when nothing changes. */
export function fitHeadings<R>(cols: Column<R>[]): Column<R>[] {
  const need = (c: Column<R>) => (c.draw || c.aux ? 0 : plainHeading(c.title).length);
  return cols.some((c) => need(c) > c.width) ? cols.map((c) => (need(c) > c.width ? { ...c, width: need(c) } : c)) : cols;
}

/** A column never grows past this many times its own width: three short columns pulled across a whole page are harder to read, not easier. */
const MAX_STRETCH = 1.75;

/**
 * GUI mode: shares the room that is still free among all columns, in proportion to their width, so a table fills its page instead of
 * standing at the left with an empty half beside it. Runs after `growColumns`, which first gives every cut text what it needs.
 * @returns the same array when there is nothing to share out
 */
export function fillColumns<R>(cols: Column<R>[], spare: number): Column<R>[] {
  const total = cols.reduce((w, c) => w + (c.aux ? 0 : c.width), 0);
  if (spare < 1 || total === 0) return cols;
  const by = Math.min(MAX_STRETCH, 1 + spare / total);
  const out = cols.map((c) => (c.aux ? c : { ...c, width: Math.floor(c.width * by) })); // rounded down, so the sum never passes the room
  return out.some((c, i) => c.width !== cols[i].width) ? out : cols;
}

/** A column of sentences: at least this wide as written, and never cut below the second figure. */
const PROSE = { from: 60, to: 44 };

/**
 * GUI mode: a table that is a little too wide for its page gives up the empty room inside its columns, so that it fits and needs no
 * sideways scrolling. When that is not enough, a column of sentences (a headline, a description) is cut shorter, as in any news list:
 * its text then ends in "…". All or nothing: when even that is too little, the table scrolls anyway and keeps its comfortable widths.
 * @param over  characters by which the table is too wide
 */
export function tightenColumns<R>(cols: Column<R>[], rows: R[], over: number, band?: (row: R) => boolean): Column<R>[] {
  if (over <= 0 || rows.length === 0) return cols;
  // Two letters stay free: one for the arrow of a sorted column, one for a price that gains a digit while the table is open.
  const free = cols.map((c) => (c.draw || c.aux ? 0 : Math.max(0, c.width - longest(c, rows, band) - 2)));
  let all = free.reduce((a, b) => a + b, 0);
  let left = Math.ceil(over);
  for (let i = 0; i < cols.length && all < left; i++) {
    const c = cols[i];
    if (c.draw || c.aux || c.align === "right" || c.width < PROSE.from) continue;
    const more = Math.min(left - all, c.width - free[i] - PROSE.to);
    if (more > 0) { free[i] += more; all += more; }
  }
  if (all < left) return cols;
  const share = left / all;
  const out = cols.map((c, i) => {
    const take = Math.min(left, Math.ceil(free[i] * share), free[i]);
    left -= take;
    return take ? { ...c, width: c.width - take } : c;
  });
  return out;
}
