/**
 * Custom font (pure; unit-tested). The user types the NAME of a font installed on their computer ("Fira Code",
 * "Cascadia Mono", "Comic Sans MS"); we never download a font, so the "no web fonts" speed rule still holds.
 *
 * How it reaches the screen: styles.css defines `--font` as `var(--font-user, var(--font-base))`. Setting `--font-user`
 * on <html> changes the font of every DOM panel at once, and canvas code (grids, charts) reads the same `--font`
 * variable, so one setting covers both. The built-in stack stays behind the chosen name as a fallback, so a font that
 * is missing on another computer (settings sync between browsers) degrades to the normal look instead of a serif page.
 */

import { FONT_PRESETS, GUI_FONTS, findPreset, type FontPreset } from "./fontPresets";

/** Letters, digits, space and `. _ + -` only: nothing that could break out of a quoted CSS font name. 1-60 characters. */
export const FONT_NAME_RE = /^[\p{L}\p{N}_][\p{L}\p{N}_ .+-]{0,59}$/u;

/** "" means "use the built-in font". */
export const isFontName = (v: unknown): v is string => typeof v === "string" && (v === "" || FONT_NAME_RE.test(v));

/** The CSS `font-family` value for a custom (non-preset) font: the name first, then the built-in stack. */
export const fontStack = (name: string): string => `"${name}", var(--font-base)`;

type Root = { style: { setProperty(k: string, v: string): void; removeProperty(k: string): void } };
function put(cssVar: string, name: string, list: readonly FontPreset[], base: string, root: Root): void {
  const preset = findPreset(name, list);
  if (!name || preset?.name === "") root.style.removeProperty(cssVar);
  else root.style.setProperty(cssVar, preset ? preset.stack : `"${name}", var(${base})`);
}
/** Sets or clears the terminal modes' font on the document. A preset uses its own stack; any other name is an installed font. */
export const applyFont = (name: string, root: Root): void => put("--font-user", name, FONT_PRESETS, "--font-base", root);
/** The same for GUI mode: studio.css reads `--font-gui-user`. */
export const applyGuiFont = (name: string, root: Root): void => put("--font-gui-user", name, GUI_FONTS, "--font-gui", root);

/**
 * Is this font on the computer? The browser does not say, so we measure: with a font that is missing the text falls back to
 * the second name and is exactly as wide as in that font. Two different fallbacks, because a font can match one by chance.
 */
export function fontInstalled(name: string): boolean {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx || !FONT_NAME_RE.test(name)) return false;
  const wide = (font: string) => { ctx.font = `72px ${font}`; return ctx.measureText("mmmiiiWWW 0123").width; };
  return ["monospace", "serif"].some((f) => wide(`"${name}", ${f}`) !== wide(f));
}
