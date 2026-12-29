import { describe, expect, it } from "vitest";
import type { Drawing } from "./drawings";
import { applyChanges, drawingChanges, onDrawings, record, shareDrawings, sharedSince, stepsOf, take } from "./undo";

const d = (id: string, p = 1): Drawing => ({ id, kind: "HLINE", pts: [{ t: 1, p }] });

describe("undo of drawings", () => {
  it("add, change and remove each go back and forth, and a removed drawing returns to its place", () => {
    const from = [d("a"), d("b"), d("c")];
    const to = [d("a", 5), d("c"), d("e")];
    const ch = drawingChanges(from, to);
    expect(ch.map((c) => c.id)).toEqual(["a", "b", "e"]);
    expect(applyChanges(to, ch, "undo")).toEqual(from);
    expect(applyChanges(from, ch, "redo")).toEqual(to);
    expect(drawingChanges(from, from)).toEqual([]);
  });

  it("keeps what another chart of the same security drew or changed since", () => {
    const ch = drawingChanges([], [d("a")]);
    expect(applyChanges([d("a"), d("other")], ch, "undo")).toEqual([d("other")]);
    expect(applyChanges([d("a", 9)], ch, "undo")).toEqual([d("a", 9)]); // changed there: the newer state wins
  });
});

describe("the piles of steps", () => {
  it("a new change ends redo, another security starts afresh, and the pile has a limit", () => {
    const s = stepsOf(1, "AAPL");
    record(s, { args: { from: ["1Y"], to: ["5Y"] } });
    expect(take(s, "undo")?.args?.from).toEqual(["1Y"]);
    expect(take(s, "undo")).toBeUndefined();
    expect(s.next).toHaveLength(1);
    record(s, {});
    expect(take(s, "redo")).toBeUndefined();
    for (let i = 0; i < 150; i++) record(s, {});
    expect(s.past).toHaveLength(100);
    expect(stepsOf(1, "AAPL")).toBe(s);
    expect(stepsOf(1, "MSFT").past).toHaveLength(0);
  });
});

it("a change is told to the other charts, and a load sent before it was saved does not bring the old list back", () => {
  const heard: string[] = [];
  const off = onDrawings((sym, list, from) => heard.push(`${sym} ${list.length} ${from}`));
  shareDrawings("AAPL", [d("a")], 1);
  off();
  shareDrawings("AAPL", [], 1);
  expect(heard).toEqual(["AAPL 1 1"]);
  expect(sharedSince("AAPL", performance.now())).toEqual([]);
  expect(sharedSince("AAPL", performance.now() + 5000)).toBeNull();
  expect(sharedSince("MSFT", 0)).toBeNull();
});
