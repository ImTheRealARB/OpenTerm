/**
 * Settings in the running app. Cold start applies the localStorage mirror synchronously (before the first
 * render, so the theme never flashes); `settings/sync.ts` reconciles with the backend after the first paint,
 * the same way the live workspace works. No `net/core` (request layer) import here: Grid and charts read `displayVersion`.
 */
import { setNumberFormat, setSmallAges } from "../format";
import { setKeyOverrides } from "../keys/keys";
import { createStore, loadJSON, saveJSON, useStore } from "../state/store";
import { DEFAULTS, diffFromDefaults, effectiveTimes, normalize, reconcile, SHELLS, cycle, stampChanges, upgradeStored, type FieldTimes, type PollKey, type Settings, type Shell } from "./schema";
import { applyFont, applyGuiFont } from "./font";
import { parseFieldTimes, parseMirror, sameMirror, type Mirror } from "./mirror";
import { applyTheme } from "./themes";
import { rowNumbersEffective } from "../keys/rowJump";

const MIRROR = "openterm.settings";

const saved = loadJSON<Partial<Mirror> | null>(MIRROR, null);
// Settings saved before the shells were renamed are converted here, once, before anything reads them.
const old = upgradeStored(saved?.settings ?? {}, parseFieldTimes(saved?.fieldTimes));
const mirror: Mirror = {
  settings: old.settings,
  updatedAt: typeof saved?.updatedAt === "number" ? saved.updatedAt : 0,
  dirty: saved?.dirty === true,
  fieldTimes: old.times, // undefined for a mirror saved before per-field sync: schema.ts treats it as "all fields changed at updatedAt"
};

// No mirror in localStorage at all = a user who never changed a setting. Someone new gets the default shell (GUI): `undefined` makes
// `normalize` pick it. Someone who used the app while Terminal mode was the default keeps Terminal mode: its first start always left the
// "welcome card seen" flag (gui/onboarding.ts), and GUI mode never writes that flag.
// A mirror that exists (even an empty `{}`) is saved settings, and `normalize` reads a missing `shell` as keyboard.
export const settingsStore = createStore<Settings>(normalize(saved ? mirror.settings : loadJSON("openterm.welcomed", null) !== null ? { shell: "terminal" } : undefined).settings);
/** Bumped when anything canvas code caches changes (theme colours, number format). Grid/charts redraw on it. */
export const displayVersion = createStore(0);

let applied: Settings | null = null;
let onLocalChange: (() => void) | null = null;

function apply(next: Settings): void {
  const prev = applied;
  applied = next;
  let display = false;
  if (!prev || prev.theme !== next.theme) {
    if (typeof document !== "undefined") applyTheme(next.theme, document.documentElement);
    display = true;
  }
  if (!prev || prev.font !== next.font) {
    if (typeof document !== "undefined") applyFont(next.font, document.documentElement);
    display = true; // grids and charts cache the font string
  }
  if (!prev || prev.guiFont !== next.guiFont) {
    if (typeof document !== "undefined") applyGuiFont(next.guiFont, document.documentElement);
    display = true;
  }
  if (!prev || prev.numberFormat.thousands !== next.numberFormat.thousands || prev.numberFormat.decimal !== next.numberFormat.decimal) {
    setNumberFormat(next.numberFormat.thousands, next.numberFormat.decimal);
    display = true;
  }
  // The row-number gutter is drawn on the canvas, so grids must repaint when its effective state flips (setting or shell changed).
  if (prev && rowNumbersEffective(prev.rowNumbers, prev.shell) !== rowNumbersEffective(next.rowNumbers, next.shell)) display = true;
  setSmallAges(next.shell === "gui");
  // CSS scopes everything the keyboard only shell must not get with :root:not([data-shell="keyboard"]), so the attribute must always be present.
  if ((!prev || prev.shell !== next.shell) && typeof document !== "undefined") document.documentElement.dataset.shell = next.shell;
  if (!prev || JSON.stringify(prev.keys) !== JSON.stringify(next.keys)) setKeyOverrides(next.keys);
  if (display && prev) displayVersion.set((v) => v + 1);
}

/** Cold start: apply the mirror before React renders. */
export function initSettings(): void {
  apply(settingsStore.get());
  settingsStore.subscribe(() => apply(settingsStore.get()));
  // A bundled font downloads the first time something draws with it. DOM text swaps by itself, but canvas grids and charts
  // already drew with the fallback, so redraw them when any font finishes loading.
  if (typeof document !== "undefined" && document.fonts) document.fonts.addEventListener("loadingdone", () => displayVersion.set((v) => v + 1));
  // Another OpenTerm tab saved settings: take them, or this tab's next edit would overwrite them with its stale copy.
  if (typeof window !== "undefined") {
    window.addEventListener("storage", (e) => {
      if (e.key === MIRROR && e.storageArea === window.localStorage) adoptFromOtherTab(e.newValue);
    });
  }
}

export const getSettings = (): Settings => settingsStore.get();
export const pollMs = (key: PollKey): number => settingsStore.get().poll[key] * 1000;

function persist(): void {
  saveJSON(MIRROR, mirror);
}

/** A user edit: applies at once, mirrors locally, and asks sync.ts to store it on the backend. */
export function updateSettings(fn: (s: Settings) => Settings): Settings {
  const next = normalize(diffFromDefaults(fn(settingsStore.get()))).settings;
  const now = Date.now() / 1000;
  const after = diffFromDefaults(next);
  // Only the fields this edit changed get a new time (compared with what was saved, not with the running settings: a brand-new
  // user's `shell: "gui"` is not in the mirror yet, and must be stamped now or it would never reach the backend). A field reset to
  // its default is absent from `after` but changed, so it is stamped too: that is how a reset syncs.
  mirror.fieldTimes = stampChanges(mirror.settings, after, effectiveTimes(mirror.fieldTimes, mirror.updatedAt), now);
  mirror.settings = after;
  mirror.updatedAt = now;
  mirror.dirty = true;
  persist();
  settingsStore.set(() => next);
  onLocalChange?.();
  return next;
}

/** Reset everything except the shell: a reset must not throw a keyboard only user into Terminal mode (or the reverse). */
export function resetSettings(): Settings {
  return updateSettings((cur) => ({ ...DEFAULTS, shell: cur.shell, keys: {} }));
}

/** Switches the shell and saves it like any other setting. */
export function setShell(shell: Shell): void {
  updateSettings((s) => ({ ...s, shell }));
}

/** True in every shell that has buttons and menus (all but "keyboard"). Panels use it to add plain words, toolbars and tips. */
/** Is this GUI mode? (`useGuiShell` is true in Terminal mode too.) */
export const useStudio = (): boolean => useStore(settingsStore, (s) => s.shell === "gui");
export const useGuiShell = (): boolean => useStore(settingsStore, (s) => s.shell !== "keyboard");

/** Alt+G: the next shell in the list. */
export function toggleMode(): void {
  setShell(cycle(SHELLS, settingsStore.get().shell, 1));
}

// --- used by sync.ts ---------------------------------------------------------------------
export const mirrorState = (): Readonly<Mirror> => mirror;

export function setLocalChangeListener(fn: () => void): void {
  onLocalChange = fn;
}

/** What sync.ts sends: our settings (stored form) and the change time of every field. */
export function pushPayload(): { settings: Record<string, unknown>; fieldTimes: FieldTimes } {
  return { settings: { ...mirror.settings }, fieldTimes: effectiveTimes(mirror.fieldTimes, mirror.updatedAt) };
}

/** What the backend holds: its settings (null = nothing saved yet), the time it stored them and, per field, its change time. */
export interface RemoteDoc {
  settings: Record<string, unknown> | null;
  updated_at: number | null;
  field_times?: FieldTimes;
}

/**
 * Merges the backend copy into the mirror field by field (schema.ts `reconcile`): the later change wins for each field, so edits
 * made on another device to OTHER fields are kept along with ours. Used at startup (GET) and on the answer to every PUT (the answer
 * is the merged document, so a field another device changed meanwhile arrives here). Returns true when we hold a newer change
 * than the backend (the caller should push); nothing is touched when there is nothing to merge, so a brand-new user's mirror stays absent.
 */
export function mergeRemote(remote: RemoteDoc): boolean {
  const r = reconcile(mirror, remote);
  const timesChanged = JSON.stringify(effectiveTimes(mirror.fieldTimes, mirror.updatedAt)) !== JSON.stringify(r.times);
  if (!r.changed && !r.push && !timesChanged && !mirror.dirty) return false;
  mirror.settings = r.settings;
  mirror.fieldTimes = r.times;
  mirror.dirty = r.push;
  // `updatedAt` is only the legacy whole-document time now. Synced = the backend's time; still ahead of the backend = keep ours.
  mirror.updatedAt = r.push ? Math.max(mirror.updatedAt, remote.updated_at ?? 0) : (remote.updated_at ?? mirror.updatedAt);
  persist();
  if (r.changed) settingsStore.set(() => normalize(r.settings).settings);
  return r.push;
}

/**
 * Another tab wrote the mirror (the browser's `storage` event only fires in the OTHER tabs). Take its settings, time and dirty flag
 * as they are. No echo: nothing is written back to localStorage (the value is already there, and a write would fire the event in
 * the other tab again) and no server push is scheduled (the tab that made the edit pushes it).
 */
export function adoptFromOtherTab(raw: string | null): void {
  const other = parseMirror(raw);
  if (!other || sameMirror(mirror, other)) return;
  mirror.settings = other.settings;
  mirror.updatedAt = other.updatedAt;
  mirror.dirty = other.dirty;
  mirror.fieldTimes = other.fieldTimes;
  settingsStore.set(() => normalize(other.settings).settings);
}
