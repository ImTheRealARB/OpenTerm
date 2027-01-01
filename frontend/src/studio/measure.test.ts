import { expect, it } from "vitest";
import { prims, type Geo } from "../chart/drawings";
import { span } from "./Measure";

it("says a stretch of time in the unit one would use", () => {
  expect([span(300), span(3600), span(5 * 3600), span(86400), span(166 * 86400), span(2000 * 86400)]).toEqual(["5 minutes", "1 hour", "5 hours", "1 day", "166 days", "2,000 days"]);
});
it("an info line is a line with the change, in the colour of its direction", () => {
  const g: Geo = { toX: (t) => t / 86400, toY: (p) => 500 - p, width: 1000, height: 500 };
  const t = [0, 1, 2, 3].map((d) => d * 86400);
  const out = prims({ id: "i", kind: "INFO", pts: [{ t: t[0], p: 200 }, { t: t[3], p: 150 }] }, g, { t, c: [200, 190, 160, 150] });
  expect(out[0].k).toBe("seg");
  expect(out[1]).toMatchObject({ text: "-50.00 (-25.00%)", tone: "down" });
  expect(out[2]).toMatchObject({ text: "3 BARS, 3.0 DAYS" });
});
