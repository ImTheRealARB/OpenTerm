import { expect, it } from "vitest";
import { grouped } from "./format";

// `grouped` keeps one formatter per number of decimals. It must write exactly what the slow call wrote, or every price in the app changes.
it("writes the same text as toLocaleString", () => {
  const values = [0, -0, 0.005, -0.005, 1.005, 2.675, 0.5, 1234.5, -1234567.891, 1e15 / 3, 1e21, 0.000123456, 99999.995, -0.001];
  for (let i = 0; i < 400; i++) values.push((Math.sin(i * 7.3) * 10 ** ((i % 14) - 5)));
  for (const d of [0, 2, 3, 4, 6, 8]) for (const v of values) expect(grouped(v, d)).toBe(v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
});
