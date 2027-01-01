/**
 * Font presets (pure; unit-tested). `Settings.font` stores a preset `name` (or any other installed font's name for a custom
 * choice); "" is the default, JetBrains Mono. Bundled presets ship as files in public/fonts and are declared in fonts.css;
 * "system" presets use a font the computer must already have (Monaco and Menlo ship with macOS, Consolas with Windows).
 */
export interface FontPreset {
  /** What is stored in settings and what `SETTINGS FONT <name>` takes. */
  name: string;
  /** Shown in menus and the SETTINGS panel. */
  label: string;
  /** CSS `font-family` value. */
  stack: string;
  /** True when the font is not bundled, so it can be missing on this computer (checked, and a warning is shown). */
  system: boolean;
  /** Extra words accepted on the command line, besides the name: `SETTINGS FONT github`. */
  aliases?: string[];
}

const NAMED = (n: string) => `"${n}", var(--font-base)`;

export const FONT_PRESETS: readonly FontPreset[] = [
  { name: "", label: "JetBrains Mono (default)", stack: "var(--font-base)", system: false, aliases: ["default", "jetbrains", "jetbrainsmono"] },
  {
    name: "GitHub Mono", label: "GitHub Mono", system: false, aliases: ["github"],
    stack: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
  },
  { name: "Geist Mono", label: "Geist Mono", stack: NAMED("Geist Mono"), system: false, aliases: ["geist"] },
  { name: "Fira Code", label: "Fira Code", stack: NAMED("Fira Code"), system: false, aliases: ["fira"] },
  { name: "Mononoki", label: "Mononoki", stack: NAMED("Mononoki"), system: false },
  { name: "Hack", label: "Hack", stack: NAMED("Hack"), system: false },
  { name: "Monaco", label: "Monaco (macOS)", stack: NAMED("Monaco"), system: true },
  { name: "DejaVu Sans Mono", label: "DejaVu Sans Mono", stack: NAMED("DejaVu Sans Mono"), system: false, aliases: ["dejavu"] },
  { name: "Menlo", label: "Menlo (macOS)", stack: NAMED("Menlo"), system: true },
  { name: "Consolas", label: "Consolas (Windows)", stack: NAMED("Consolas"), system: true },
  { name: "Comic Sans MS", label: "Comic Sans", stack: NAMED("Comic Sans MS"), system: true, aliases: ["comicsans", "comic"] },
];

/**
 * The fonts of GUI mode, kept apart from the terminal modes' font (`Settings.guiFont`): words read best in a proportional
 * face, a terminal needs a fixed one. "" is the default, Geist. San Francisco, Apple's font, may not be shipped with other
 * software; "System" shows it on a Mac. The terminal fonts are on offer too.
 */
const GUI = (n: string) => `"${n}", var(--font-gui)`;
export const GUI_FONTS: readonly FontPreset[] = [
  { name: "", label: "Geist (standard)", stack: "var(--font-gui)", system: false, aliases: ["default", "geist", "standard"] },
  { name: "Inter", label: "Inter", stack: GUI("Inter"), system: false },
  { name: "DM Sans", label: "DM Sans", stack: GUI("DM Sans"), system: false, aliases: ["dm"] },
  { name: "System", label: "This computer's own font", system: true, aliases: ["apple", "sanfrancisco", "segoe"],
    stack: 'system-ui, -apple-system, "Segoe UI Variable Text", "Segoe UI", Roboto, sans-serif' },
  { ...FONT_PRESETS[0], name: "JetBrains Mono", label: "JetBrains Mono" },
  ...FONT_PRESETS.slice(1),
];

/** Lower-case letters and digits only, so "Geist Mono", "geist-mono" and "GEISTMONO" all match. */
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The preset a typed name or stored setting refers to, if any. */
export function findPreset(input: string, list = FONT_PRESETS): FontPreset | undefined {
  const k = key(input);
  if (!k) return undefined;
  return list.find((p) => key(p.name) === k || (p.aliases ?? []).some((a) => key(a) === k));
}

/** Next or previous preset (wrapping). A custom, non-preset font starts the cycle from the default. */
export function cyclePreset(current: string, dir: 1 | -1, list = FONT_PRESETS): FontPreset {
  const found = current === "" ? list[0] : findPreset(current, list);
  const from = found ? list.indexOf(found) : 0;
  return list[(from + dir + list.length) % list.length];
}

/** Menu text for a stored font: a preset's label, or the custom name itself. */
export const fontLabel = (name: string): string => (name === "" ? FONT_PRESETS[0].label : (findPreset(name)?.label ?? name));
