import { describe, expect, it } from "vitest";
import { modeWords } from "./modeWords";
import { needsNatural } from "./nlRun";

describe("modeWords", () => {
  it.each([
    ["GUI", "gui"], ["gui mode", "gui"], ["MODE GUI", "gui"], ["switch to gui mode", "gui"], ["go back to the terminal", "terminal"],
    ["Terminal", "terminal"], ["  mode   terminal ", "terminal"], ["keyboard only", "keyboard"], ["KEYBOARD", "keyboard"], ["mode keyboard-only", "keyboard"], ["mode", "?"],
  ])("%s", (text, want) => {
    expect(modeWords(text)).toBe(want);
    expect(needsNatural(text)).toBe(false); // never looked up as a company
  });

  it.each(["", "terminal value", "GUI US", "AAPL", "gui chart", "settings mode gui", "model", "AAPL MODEL", "mode fancy"])("leaves %j alone", (text) => {
    expect(modeWords(text)).toBeNull();
  });
});
