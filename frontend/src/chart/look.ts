/**
 * How the chart looks in the GUI shell: what its settings window changes. The other shells pass no look, so they draw as they always did.
 * Kept in this browser (localStorage), like the other per-viewer switches: it is not part of the settings that sync between devices.
 */
import { createStore, loadJSON, saveJSON } from "../state/store";
import type { ThemeColors } from "./chartBase";

export const CROSS_STYLES = ["dashed", "dotted", "solid"] as const;
export interface ChartLook {
  /** Candle colours as #rrggbb; "" = the theme's own. */
  up: string;
  down: string;
  body: boolean;
  borders: boolean;
  wick: boolean;
  volume: boolean;
  /** Status line (the legend, top left). */
  title: boolean;
  ohlc: boolean;
  change: boolean;
  volumeValue: boolean;
  studies: boolean;
  /** The paper Sell and Buy boxes under the title. */
  trade: boolean;
  /** Price scale. */
  lastLine: boolean;
  lastLabel: boolean;
  highLow: boolean;
  textSize: number;
  /** The price scale on the left side of the chart instead of the right. */
  leftScale: boolean;
  /** Canvas. "" = the theme's ground. */
  background: string;
  gridV: boolean;
  gridH: boolean;
  cross: (typeof CROSS_STYLES)[number];
  watermark: boolean;
  /** Empty space: percent of the pane above and below the bars, and bars to the right of the last one. */
  top: number;
  bottom: number;
  right: number;
  /** Lines of the active price alerts. */
  alerts: boolean;
}

export const DEFAULT_LOOK: ChartLook = {
  up: "", down: "", body: true, borders: true, wick: true, volume: true,
  title: true, ohlc: true, change: true, volumeValue: true, studies: true, trade: true,
  lastLine: true, lastLabel: true, highLow: false, textSize: 12, leftScale: false,
  background: "", gridV: true, gridH: true, cross: "dashed", watermark: false,
  top: 10, bottom: 8, right: 10, alerts: true,
};
/** Lowest and highest value of each number field; the settings window uses the same limits. */
export const LOOK_BOUNDS = { textSize: [10, 20], top: [0, 40], bottom: [0, 40], right: [0, 100] } as const;
type NumKey = keyof typeof LOOK_BOUNDS;

const HEX = /^#[0-9a-f]{6}$/i;

/** Saved text can be old or damaged: every field that is not valid falls back to its default. */
export function normalizeLook(raw: unknown): ChartLook {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...DEFAULT_LOOK };
  for (const [k, d] of Object.entries(DEFAULT_LOOK)) {
    const v = r[k];
    if (typeof d === "boolean") {
      if (typeof v === "boolean") out[k] = v;
    } else if (typeof d === "number") {
      const [lo, hi] = LOOK_BOUNDS[k as NumKey];
      if (typeof v === "number" && Number.isFinite(v)) out[k] = Math.min(hi, Math.max(lo, Math.round(v)));
    } else if (k === "cross") {
      if ((CROSS_STYLES as readonly unknown[]).includes(v)) out[k] = v;
    } else if (typeof v === "string" && (v === "" || HEX.test(v))) out[k] = v;
  }
  return out as unknown as ChartLook;
}

const KEY = "openterm.chartLook";
export const chartLook = createStore<ChartLook>(normalizeLook(loadJSON<unknown>(KEY, null)));
export function setLook(next: ChartLook): void {
  const clean = normalizeLook(next);
  saveJSON(KEY, clean);
  chartLook.set(() => clean);
}

/** The theme's colours with the look's own on top. Volume bars take the candle colours at half strength, so they stay in the background. */
export function withLook(c: ThemeColors, look: ChartLook | undefined): ThemeColors {
  if (!look) return c;
  const cup = look.up || c.cup;
  const cdown = look.down || c.cdown;
  const faint = (x: string) => (HEX.test(x) ? x + "80" : x);
  return { ...c, cup, cdown, vup: faint(cup), vdown: faint(cdown), bg: look.background || c.bg };
}
