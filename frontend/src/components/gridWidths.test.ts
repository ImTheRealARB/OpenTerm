import { describe, expect, it } from "vitest";
import type { Column } from "./Grid";
import { growColumns } from "./gridWidths";

type R = { a: string; b: string; section?: boolean };
const cols: Column<R>[] = [
  { title: "A", width: 4, text: (r) => r.a },
  { title: "B", width: 4, text: (r) => r.b },
];
const widths = (c: Column<R>[]) => c.map((x) => x.width);

describe("growColumns", () => {
  it("leaves a grid alone when nothing is cut or there is no room", () => {
    expect(growColumns(cols, [{ a: "abcd", b: "ab" }], 50)).toBe(cols);
    expect(growColumns(cols, [{ a: "abcdefgh", b: "ab" }], 0)).toBe(cols);
    expect(growColumns(cols, [], 50)).toBe(cols);
  });

  it("widens only the cut columns, and only as far as their longest text", () => {
    expect(widths(growColumns(cols, [{ a: "abcdefgh", b: "ab" }], 50))).toEqual([8, 4]);
  });

  it("shares the room: the smaller shortfall is completed first, the other takes the rest", () => {
    expect(widths(growColumns(cols, [{ a: "x".repeat(40), b: "x".repeat(6) }], 10))).toEqual([12, 6]);
  });

  it("ignores section rows, whose title spans the row", () => {
    expect(growColumns(cols, [{ a: "A LONG SECTION TITLE", b: "", section: true }], 50, (r) => !!r.section)).toBe(cols);
  });

  it("never widens a drawn cell or a flag column", () => {
    const fixed: Column<R>[] = [{ title: "SPARK", width: 2, text: () => "", draw: () => undefined }, { title: "", width: 1, aux: true, text: () => "long" }];
    expect(growColumns(fixed, [{ a: "", b: "" }], 50)).toBe(fixed);
  });
});
