/**
 * Multi-chart layouts: several charts together in one tab. Pure functions over the workspace (grids.test.ts).
 *
 * The arrangement is the workspace's own tree of splits, so a saved layout keeps it and the other two modes show the same tiles.
 * `WorkspaceState.grid` only says which panels belong together.
 */
import { MAX_PANELS } from "../state/layoutState";
import { currentView, panelOrder, removeLeaf, type Layout, type PanelState, type WorkspaceState } from "../state/workspace";

/** The shape of a layout: "." is one chart, a list is placed side by side ("v") or on top of each other ("h"), all the same size. */
export type Shape = "." | { dir: "v" | "h"; of: Shape[] };
const v = (...of: Shape[]): Shape => ({ dir: "v", of });
const h = (...of: Shape[]): Shape => ({ dir: "h", of });
const row = (n: number): Shape => v(...Array<Shape>(n).fill("."));
const col = (n: number): Shape => h(...Array<Shape>(n).fill("."));

export const GRIDS: { name: string; n: number; shape: Shape }[] = [
  { name: "1 chart", n: 1, shape: "." },
  { name: "2 charts side by side", n: 2, shape: row(2) },
  { name: "2 charts, one below the other", n: 2, shape: col(2) },
  { name: "3 charts side by side", n: 3, shape: row(3) },
  { name: "3 charts, one below the other", n: 3, shape: col(3) },
  { name: "3 charts, a large one on the left", n: 3, shape: v(".", col(2)) },
  { name: "3 charts, a large one on top", n: 3, shape: h(".", row(2)) },
  { name: "4 charts, two by two", n: 4, shape: h(row(2), row(2)) },
  { name: "4 charts side by side", n: 4, shape: row(4) },
  { name: "4 charts, a large one on the left", n: 4, shape: v(".", col(3)) },
  { name: "4 charts, a large one on top", n: 4, shape: h(".", row(3)) },
  { name: "6 charts, three by two", n: 6, shape: h(row(3), row(3)) },
  { name: "6 charts, two by three", n: 6, shape: h(row(2), row(2), row(2)) },
  { name: "8 charts, four by two", n: 8, shape: h(row(4), row(4)) },
];

/** The shape as a tree of splits. A split has two sides, so "3 side by side" is one third, then the rest cut in half. */
export function toLayout(shape: Shape, ids: number[]): Layout {
  const left = [...ids];
  const build = (s: Shape): Layout => {
    if (s === ".") return { t: "leaf", id: left.shift()! };
    const parts = s.of.map(build);
    return parts.reduceRight((b, a, i) => ({ t: "split", dir: s.dir, ratio: 1 / (parts.length - i), a, b }));
  };
  return build(shape);
}

/** The boxes of a shape in a 1 x 1 square, for its small picture in the menu. */
export function boxes(l: Layout, x = 0, y = 0, w = 1, ht = 1): { x: number; y: number; w: number; h: number }[] {
  if (l.t === "leaf") return [{ x, y, w, h: ht }];
  return l.dir === "v"
    ? [...boxes(l.a, x, y, w * l.ratio, ht), ...boxes(l.b, x + w * l.ratio, y, w * (1 - l.ratio), ht)]
    : [...boxes(l.a, x, y, w, ht * l.ratio), ...boxes(l.b, x, y + ht * l.ratio, w, ht * (1 - l.ratio))];
}

/** The charts shown together with panel `id`, in the order of the layout; empty when it stands alone. */
export function gridOf(w: WorkspaceState, id: number): number[] {
  if (!w.grid?.includes(id)) return [];
  const ids = panelOrder(w).filter((x) => w.grid!.includes(x));
  return ids.length > 1 ? ids : [];
}

const leaves = (l: Layout): number[] => (l.t === "leaf" ? [l.id] : [...leaves(l.a), ...leaves(l.b)]);

/** The layout with only these panels left in it. */
export function only(layout: Layout, ids: number[]): Layout {
  return leaves(layout).reduce<Layout>((l, id) => (ids.includes(id) ? l : (removeLeaf(l, id) ?? l)), layout);
}

/**
 * Puts the chart `main` into a layout of `n` charts. Charts already beside it keep their places; missing ones start as a copy of it; those
 * that no longer fit are closed. Other tabs stay as they are. Returns how many tabs must be closed first when there is no room.
 */
export function placeGrid(w: WorkspaceState, main: number, shape: Shape, n: number): WorkspaceState | { over: number } {
  const before = gridOf(w, main);
  const old = before.length ? before : [main];
  let keep = old.slice(0, n);
  if (!keep.includes(main)) keep = [...keep.slice(0, n - 1), main]; // the chart in use is never the one that closes
  const closed = old.filter((id) => !keep.includes(id));
  const panels: Record<number, PanelState> = Object.fromEntries(Object.entries(w.panels).filter(([id]) => !closed.includes(Number(id))));
  const over = Object.keys(panels).length + n - keep.length - MAX_PANELS;
  if (over > 0) return { over };
  const ids = [...keep];
  const src = panels[main];
  for (let id = 1; ids.length < n; id++) {
    if (panels[id]) continue;
    panels[id] = { id, views: [currentView(src)], pos: 0, ...(src.link ? { link: src.link } : {}) };
    ids.push(id);
  }
  const tree = toLayout(shape, ids);
  // The new block takes the place of its first chart; the leaves of the others go.
  const rest = keep.slice(1).concat(closed).reduce<Layout | null>((l, id) => l && removeLeaf(l, id), w.layout);
  const swap = (l: Layout): Layout => (l.t === "leaf" ? (l.id === keep[0] ? tree : l) : { ...l, a: swap(l.a), b: swap(l.b) });
  return { ...w, layout: swap(rest!), panels, focus: main, maximized: null, grid: n > 1 ? ids : undefined };
}

/** Moves the border between two charts: the split where panel `a` is on one side and `b` on the other. */
export function setRatio(l: Layout, a: number, b: number, ratio: number): Layout {
  if (l.t === "leaf") return l;
  const has = (x: Layout, id: number): boolean => (x.t === "leaf" ? x.id === id : has(x.a, id) || has(x.b, id));
  if (has(l.a, a) && has(l.b, b)) return { ...l, ratio: Math.min(0.9, Math.max(0.1, ratio)) };
  return { ...l, a: setRatio(l.a, a, b, ratio), b: setRatio(l.b, a, b, ratio) };
}
