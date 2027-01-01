import { expect, it } from "vitest";
import { chord } from "./keys";

const ev = (key: string, code: string, mods: Partial<KeyboardEvent> = {}) => ({ key, code, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...mods }) as KeyboardEvent;
it("reads Alt with a letter by its key when the layout writes another character", () => {
  expect(chord(ev("g", "KeyG", { altKey: true }))).toBe("Alt+G");
  expect(chord(ev("©", "KeyG", { altKey: true }))).toBe("Alt+G"); // a Mac
  expect(chord(ev("Dead", "KeyN", { altKey: true }))).toBe("Alt+N");
  expect(chord(ev("g", "KeyU", { altKey: true }))).toBe("Alt+G"); // Dvorak: the letter it writes wins
});
