/**
 * OpenTerm Script storage (SCRIPT panel): the user's saved scripts and the read-only starter examples.
 * The server only stores text. Checking and running a script happens in the browser (`script/` engine).
 * Types live here (type-only exports are erased at build time, so a pure helper may import them without pulling in the request layer).
 */
import { send } from "./core";

/** One row of the saved list: the title is read from the script's `indicator("...")` line (empty when there is none). */
export interface ScriptCard {
  name: string;
  title: string;
  updated_at: number;
}

/** A saved script with its text. */
export interface ScriptRec extends ScriptCard {
  source: string;
  created_at: number;
}

/** One of the 20 starter scripts shipped with OpenTerm. `about` is the one-sentence comment the file starts with. */
export interface ScriptExample {
  name: string;
  title: string;
  about: string;
  source: string;
}

/**
 * A script alert (`ALRT AAPL SCRIPT=NAME [COND="title"] [ON=BROWSER]`), stored on the server.
 * `cond` = the title of one of the script's `alertcondition(...)` calls, or null = fire on the script's own `alert(...)` calls.
 * `side` (Phase 25 part 2): `server` = checked by the backend on complete daily bars, also with OpenTerm closed
 * (`backend/openterm/script_alerts.py`); `browser` = run on live ticks in this tab while OpenTerm is open (`script/liveAlerts.ts`).
 */
export interface ScriptAlert {
  id: number;
  symbol: string;
  script: string;
  cond: string | null;
  side: ScriptAlertSide;
  created_at: number;
  /** The server's last check of a `server` alert (absent until its first check). */
  server?: ScriptAlertServer;
  /** Only on the create answer: why the alert went to the browser (a script that uses `lib.*`). */
  side_note?: string;
}
export type ScriptAlertSide = "server" | "browser";
export interface ScriptAlertServer {
  /** Epoch seconds of the last check. */
  checked?: number;
  /** The newest complete daily bar it checked (YYYY-MM-DD). */
  bar?: string;
  /** What happened, in words ("WATCHING FROM ...", "FIRED ON ...", "NOT CHECKED: ..."). */
  note?: string;
  fired_at?: number;
  fired_bar?: string;
  values?: Record<string, number | null>;
  /** Provider of the daily bars the last check ran on, and when they were fetched (epoch seconds). */
  source?: string | null;
  as_of?: number | null;
}

export const scriptsApi = {
  list: () => send<{ scripts: ScriptCard[] }>("GET", "/api/scripts"),
  examples: () => send<{ examples: ScriptExample[] }>("GET", "/api/scripts/examples"),
  get: (name: string) => send<ScriptRec>("GET", `/api/scripts/${encodeURIComponent(name)}`),
  /** Creates or replaces. The name is stored in capitals. */
  put: (name: string, source: string) => send<ScriptCard>("PUT", `/api/scripts/${encodeURIComponent(name)}`, { source }),
  remove: (name: string) => send<{ deleted: string }>("DELETE", `/api/scripts/${encodeURIComponent(name)}`),
  /** `every_min`: how often the server checks its side's alerts. */
  alerts: () => send<{ alerts: ScriptAlert[]; every_min: number }>("GET", "/api/scripts/alerts"),
  /** `side` left out = the server picks (server, or browser for a script that uses `lib.*`). */
  addAlert: (a: { symbol: string; script: string; cond: string | null; side?: ScriptAlertSide }) =>
    send<ScriptAlert>("POST", "/api/scripts/alerts", a),
  removeAlert: (id: number) => send<{ deleted: number }>("DELETE", `/api/scripts/alerts/${id}`),
};
