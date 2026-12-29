import { describe, expect, it } from "vitest";
import { parseLayout, snapshot } from "../state/layoutState";
import { panelOrder, type WorkspaceState } from "../state/workspace";
import { boxes, GRIDS, gridOf, only, placeGrid, setRatio, toLayout } from "./grids";

const chart = (id: number, symbol = "AAPL") => ({ id, views: [{ fn: "GP", security: { symbol }, args: ["5Y"] }], pos: 0 });
const one: WorkspaceState = { layout: { t: "leaf", id: 1 }, panels: { 1: chart(1) }, focus: 1, maximized: null };
const shape = (name: string) => GRIDS.find((g) => g.name === name)!;
const put = (w: WorkspaceState, main: number, name: string) => {
  const g = shape(name);
  const r = placeGrid(w, main, g.shape, g.n);
  if ("over" in r) throw new Error(`over ${r.over}`);
  return r;
};

describe("shapes", () => {
  it("every shape has as many charts as it says, they fill the square, and equal ones are equal", () => {
    for (const g of GRIDS) {
      const b = boxes(toLayout(g.shape, Array.from({ length: g.n }, (_, i) => i + 1)));
      expect(b).toHaveLength(g.n);
      expect(b.reduce((s, r) => s + r.w * r.h, 0)).toBeCloseTo(1, 9);
    }
    for (const r of boxes(toLayout(shape("8 charts, four by two").shape, [1, 2, 3, 4, 5, 6, 7, 8]))) expect([r.w, r.h].map((x) => +x.toFixed(6))).toEqual([0.25, 0.5]);
  });
});

describe("placeGrid", () => {
  it("new charts are copies of the one in use, with one entry of history", () => {
    const w = put(one, 1, "4 charts, two by two");
    expect(w.grid).toEqual([1, 2, 3, 4]);
    expect(w.panels[3].views).toEqual([one.panels[1].views[0]]);
    expect(w.focus).toBe(1);
  });

  it("another shape keeps the charts and their order; fewer charts close the last ones, never the one in use", () => {
    let w = put(one, 1, "4 charts, two by two");
    w = { ...w, panels: { ...w.panels, 4: chart(4, "MSFT") } };
    expect(put(w, 1, "4 charts side by side").grid).toEqual([1, 2, 3, 4]);
    const two = put(w, 4, "2 charts side by side");
    expect(two.grid).toEqual([1, 4]);
    expect(Object.keys(two.panels)).toEqual(["1", "4"]);
    const single = put(w, 4, "1 chart");
    expect(single.grid).toBeUndefined();
    expect(single.layout).toEqual({ t: "leaf", id: 4 });
  });

  it("other tabs and the drawer keep their place outside the layout", () => {
    const w: WorkspaceState = { ...one, layout: { t: "split", dir: "v", ratio: 0.5, a: { t: "leaf", id: 1 }, b: { t: "leaf", id: 2 } }, panels: { 1: chart(1), 2: chart(2, "MSFT") } };
    const r = put(w, 1, "3 charts side by side");
    expect(panelOrder(r).sort()).toEqual([1, 2, 3, 4]);
    expect(gridOf(r, 1)).toEqual([1, 3, 4]);
    expect(gridOf(r, 2)).toEqual([]);
    expect(panelOrder({ ...r, layout: only(r.layout, r.grid!) })).toEqual([1, 3, 4]);
    expect(put(r, 1, "1 chart").layout).toEqual(w.layout);
  });

  it("says how many tabs are in the way when nine panels are not enough", () => {
    const w = put(one, 1, "8 charts, four by two");
    const more: WorkspaceState = { layout: { t: "split", dir: "v", ratio: 0.5, a: { t: "leaf", id: 1 }, b: { t: "split", dir: "v", ratio: 0.5, a: { t: "leaf", id: 2 }, b: { t: "leaf", id: 3 } } }, panels: { 1: chart(1), 2: chart(2), 3: chart(3) }, focus: 1, maximized: null };
    expect(Object.keys(w.panels)).toHaveLength(8);
    const g = shape("8 charts, four by two");
    expect(placeGrid(more, 1, g.shape, g.n)).toEqual({ over: 1 });
  });
});

it("a border moves only the split between its two charts", () => {
  const l = toLayout(shape("4 charts, two by two").shape, [1, 2, 3, 4]);
  const moved = setRatio(l, 3, 4, 0.7);
  expect(boxes(moved).map((r) => +r.w.toFixed(2))).toEqual([0.5, 0.5, 0.7, 0.3]);
  expect(setRatio(l, 1, 3, 5)).toMatchObject({ ratio: 0.9 });
});

it("a saved layout keeps its charts together; a damaged list is dropped", () => {
  const w = put(one, 1, "3 charts, a large one on top");
  const back = parseLayout(JSON.parse(JSON.stringify(snapshot(w))), () => true)!;
  expect(back.grid).toEqual([1, 2, 3]);
  expect(back.layout).toEqual(w.layout);
  expect(parseLayout({ ...snapshot(w), grid: [1, 77, "x"] }, () => true)!.grid).toBeUndefined();
});
