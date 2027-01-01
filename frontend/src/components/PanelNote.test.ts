import { expect, it } from "vitest";
import { plainLine, withoutCommands } from "./PanelNote";

it("names the source that failed by its real name", () => {
  expect(plainLine("error", "nasdaq_earnings: unavailable (403)")).toMatch(/^Nasdaq isn't answering/);
  expect(plainLine("error", "PROVIDER DOWN: sec: 503")).toMatch(/^SEC isn't answering/);
  expect(plainLine("stale", "STALE: YAHOO 10 MIN OLD")).toMatch(/^Yahoo is slow to answer/);
});

it("drops the commands from a hint when there is a button, never the last words when there is none", () => {
  const hint = "Add one: WL TECH ADD AAPL, or press A. In Terminal mode use the Add button. Everything stays on this computer.";
  expect(withoutCommands(hint, true)).toBe("Everything stays on this computer.");
  expect(withoutCommands("Create one: WL TECH ADD AAPL.", true)).toBe("");
  expect(withoutCommands("Create one: WL TECH ADD AAPL.", false)).toBe("Create one: WL TECH ADD AAPL.");
});
