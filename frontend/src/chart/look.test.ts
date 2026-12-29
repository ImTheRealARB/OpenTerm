import { describe, expect, it } from "vitest";
import type { ThemeColors } from "./chartBase";
import { DEFAULT_LOOK, normalizeLook, withLook } from "./look";

const theme = { bg: "#000000", up: "#22ab94", down: "#f7525f", vup: "#22ab94", vdown: "#f7525f", cup: "#089981", cdown: "#f23645" } as ThemeColors;

describe("chart look", () => {
  it("falls back field by field on damaged or old saved text", () => {
    expect(normalizeLook(null)).toEqual(DEFAULT_LOOK);
    const l = normalizeLook({ up: "red", down: "#ABCDEF", wick: "no", cross: "wavy", top: 999, right: -3, textSize: 13.6, extra: 1 });
    expect(l).toEqual({ ...DEFAULT_LOOK, down: "#ABCDEF", top: 40, right: 0, textSize: 14 });
  });
  it("changes no colour without a look (the other shells)", () => {
    expect(withLook(theme, undefined)).toBe(theme);
  });
  it("draws volume in the candle colours at half strength", () => {
    expect(withLook(theme, { ...DEFAULT_LOOK, up: "#112233" })).toMatchObject({ cup: "#112233", vup: "#11223380", cdown: "#f23645", vdown: "#f2364580", bg: "#000000" });
  });
});
