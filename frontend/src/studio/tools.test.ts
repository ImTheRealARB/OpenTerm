import { describe, expect, it } from "vitest";
import { DRAW_KINDS } from "../chart/drawings";
import { TOOL_GROUPS } from "./tools";

describe("left toolbar", () => {
  it("has every drawing tool of the chart exactly once", () => {
    const placed = TOOL_GROUPS.flatMap((g) => g.sections.flatMap((s) => s.tools));
    expect([...placed].sort()).toEqual([...DRAW_KINDS].sort());
  });
});
