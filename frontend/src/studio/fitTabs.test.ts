import { describe, expect, it } from "vitest";
import { fitTabs } from "./fitTabs";

describe("fitTabs", () => {
  const shown = (f: boolean[]) => f.flatMap((v, i) => (v ? [i] : []));

  it("shows every tab when they fit, and needs no room for More then", () => {
    expect(shown(fitTabs([50, 50, 50], 150, 40, 0))).toEqual([0, 1, 2]);
  });

  it("leaves out whole tabs from the end", () => {
    expect(shown(fitTabs([50, 50, 50, 50], 199, 40, 0))).toEqual([0, 1, 2]);
    expect(shown(fitTabs([50, 50, 50, 50], 150, 40, 0))).toEqual([0, 1]);
  });

  it("keeps the open tab, in the place of others", () => {
    expect(shown(fitTabs([50, 50, 50, 50], 150, 40, 3))).toEqual([0, 3]);
    expect(shown(fitTabs([50, 50, 90], 60, 40, 2))).toEqual([2]); // no room at all: still the open one
  });

  it("keeps the order: a short tab never passes a longer one that was left out", () => {
    expect(shown(fitTabs([50, 90, 20, 60], 170, 40, 0))).toEqual([0]);
  });
});
