import { describe, expect, it } from "vitest";
import { splitHit } from "./hit";

describe("splitHit", () => {
  it("finds the last typed word at the start of a word, keeping the text's own case", () => {
    expect(splitHit("Earnings calendar", "ear")).toEqual(["", "Ear", "nings calendar"]);
    expect(splitHit("Apple earnings", "aapl ear")).toEqual(["Apple ", "ear", "nings"]);
  });
  it("skips letters inside a word, and nothing typed is no match", () => {
    expect(splitHit("Research", "ear")).toBeNull();
    expect(splitHit("Research earnings", "ear")).toEqual(["Research ", "ear", "nings"]);
    expect(splitHit("Earnings", "  ")).toBeNull();
  });
});
