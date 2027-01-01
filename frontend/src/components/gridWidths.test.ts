import { describe, expect, it } from "vitest";
import type { Column } from "./Grid";
import { charWidth, fillColumns, fitHeadings, growColumns, tightenColumns } from "./gridWidths";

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

describe("fillColumns", () => {
  const sum = (c: Column<R>[]) => widths(c).reduce((a, b) => a + b, 0);
  const wide: Column<R>[] = [{ ...cols[0], width: 20 }, { ...cols[1], width: 10 }];

  it("shares the room in proportion and never passes it", () => {
    expect(widths(fillColumns(wide, 15))).toEqual([30, 15]);
    for (const room of [1, 7, 13, 22]) expect(sum(fillColumns(wide, room))).toBeLessThanOrEqual(30 + room);
  });

  it("stops before a small table is pulled apart", () => {
    expect(widths(fillColumns(wide, 500))).toEqual([35, 17]);
  });

  it("leaves a full table and a flag column alone", () => {
    expect(fillColumns(wide, 0)).toBe(wide);
    const flag: Column<R> = { title: "", width: 1, aux: true, text: () => "c" };
    expect(widths(fillColumns([...wide, flag], 15))).toEqual([30, 15, 1]);
  });
});

describe("tightenColumns", () => {
  const loose: Column<R>[] = [{ ...cols[0], width: 20 }, { ...cols[1], width: 12 }];
  const rows = [{ a: "abcdefgh", b: "ab" }]; // needs 8 + 2 and 2 + 2 letters

  it("takes only empty room, until the table fits", () => {
    const t = widths(tightenColumns(loose, rows, 9));
    expect(t[0] + t[1]).toBe(32 - 9);
    expect(t[0]).toBeGreaterThanOrEqual(10);
    expect(t[1]).toBeGreaterThanOrEqual(4);
  });

  it("changes nothing when that is not enough, or the table fits", () => {
    expect(tightenColumns(loose, rows, 19)).toBe(loose);
    expect(tightenColumns(loose, rows, 0)).toBe(loose);
  });

  it("cuts a column of sentences when the empty room is too little, but not below 44 letters", () => {
    const news: Column<R>[] = [{ ...cols[0], width: 10 }, { ...cols[1], width: 160 }];
    const long = [{ a: "abcdefgh", b: "x".repeat(150) }];
    const t = widths(tightenColumns(news, long, 60));
    expect(t).toEqual([10, 100]);
    expect(tightenColumns(news, long, 120)).toBe(news);
  });
});

it("makes a column as wide as its title in words, and leaves the rest alone", () => {
  const cols = [{ title: "IV SRC", width: 6, text: () => "" }, { title: "BID", width: 8, text: () => "" }];
  expect(fitHeadings(cols).map((c) => c.width)).toEqual([7, 8]); // "IV from"
  const fits = [cols[1]];
  expect(fitHeadings(fits)).toBe(fits);
});

it("takes the width of a character from typical cells in GUI mode, and from a digit in the terminal modes", () => {
  const ctx = { measureText: (t: string) => ({ width: [...t].reduce((w, c) => w + (c === "0" ? 20 : /[A-Z]/.test(c) ? 12 : 8), 0) }) as TextMetrics };
  expect(charWidth(ctx, false)).toBe(20); // a very wide zero sets the width only where all characters are alike
  expect(charWidth(ctx, true)).toBeCloseTo((10 * 12 + 8) / 11); // "RELIANCE.NS" is the widest of the typical cells
});
