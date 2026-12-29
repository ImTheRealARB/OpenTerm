/** What the charts of a multi-chart layout (`WorkspaceState.grid`) share. One choice per browser, like the layout's own look. */
import { createStore, loadJSON, saveJSON } from "./store";

export interface GridSync {
  symbol: boolean;
  interval: boolean;
  crosshair: boolean;
  range: boolean;
}
/** The crosshair only shows the same day on each chart, so it is on. The others change a chart, so they wait for the user's choice. */
const DEFAULT: GridSync = { symbol: false, interval: false, crosshair: true, range: false };
const KEY = "openterm.gridSync";

export function cleanSync(raw: unknown): GridSync {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const on = (k: keyof GridSync) => (typeof r[k] === "boolean" ? (r[k] as boolean) : DEFAULT[k]);
  return { symbol: on("symbol"), interval: on("interval"), crosshair: on("crosshair"), range: on("range") };
}
export const gridSync = createStore<GridSync>(cleanSync(loadJSON<unknown>(KEY, null)));
gridSync.subscribe(() => saveJSON(KEY, gridSync.get()));
