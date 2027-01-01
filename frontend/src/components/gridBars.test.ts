import { expect, it } from "vitest";
import { drawBars, readBars } from "./gridBars";

it("reads the bars the terminal modes write with letters", () => {
  expect(readBars("####")).toEqual({ heights: [1, 1, 1, 1], solid: true, rest: 0, tail: "" });
  expect(readBars("#######... 70%")).toMatchObject({ rest: 3, solid: true, tail: "70%" });
  expect(readBars(".......... 0%")).toMatchObject({ heights: [], rest: 10, tail: "0%" });
  expect(readBars("███")).toMatchObject({ solid: true });
  expect(readBars("▄█")).toMatchObject({ solid: false, heights: [0.5, 1] });
});

it("leaves ordinary text alone", () => {
  for (const t of ["", "#1 in sales", "...", ".5", "AAPL", "-3.2%", "#EST"]) expect(readBars(t)).toBeNull();
});

it("draws one letter as wide in every row, so a short bar stays in proportion to a full one", () => {
  const widths: number[] = [];
  const ctx = { fillRect: (_x: number, _y: number, w: number) => widths.push(w), measureText: () => ({ width: 0 }), fillText: () => {} } as unknown as CanvasRenderingContext2D;
  for (const n of [40, 20]) drawBars(ctx, "█".repeat(n), 0, 10, 280, false, 40);
  expect(widths).toEqual([280, 140]);
});
