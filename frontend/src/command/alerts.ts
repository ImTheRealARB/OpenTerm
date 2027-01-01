/**
 * Alerts (`ALRT`): stored in SQLite by the backend.
 *
 * Phase 20: the BACKEND fires real alerts (alerts_engine.py), so they also fire with every tab closed and can go to Telegram or
 * email; this file then only SHOWS state: it refreshes the lists when the server pushes an "A" frame. The one exception is
 * labelled test data: the server refuses SYNTHETIC ticks and everything in fixture mode, so for those (and only those) this tab
 * still evaluates ticks and headlines and fires in-app, which keeps the SYN instruments and recorded-data runs usable. Real data
 * never fires here, so nothing notifies twice (`browserFires` in alertArgs.ts is the rule).
 *
 * That tab-side path, when it runs: the monitor subscribes (through the shared refcounted socket) to the symbols of active alerts,
 * ticks are checked as they arrive (`onRawTicks`, not the animation-frame flush, so a hidden tab still fires), and an alert fires
 * once: marked triggered locally at once, then on the backend with the trigger price and time.
 */
import { fmtPrice } from "../format";
import { browserChecksNews } from "./newsAlertGate";
import { marketApi } from "../net/marketApi";
import { newsAlertsApi } from "../net/newsAlertsApi";
import { priceAlertsApi } from "../net/priceAlertsApi";
import { smartAlertsApi } from "../net/smartAlertsApi";
import type { Alert, AlertEngineState, NewsAlert, NewsItem, SmartAlert } from "../net/types";
import { onAlertFrame, subscribe } from "../net/socket";
import { createStore } from "../state/store";
import { symName } from "../state/symbols";
import { onRawTicks, orNull, type RawTicks } from "../state/ticks";
import { sendWithRetry } from "./triggerRetry";
import { alertMet, browserFires, describeRule, newsMatch, parseAlrt, viaText } from "./alertArgs";
import type { SecurityRef } from "./markets";
import { fail, info, statusMsg } from "./status";
import { errMessage } from "../net/errText";

export const alerts = createStore<Alert[] | null>(null);
export const alertsError = createStore<string | null>(null);
/** Same for the news keyword alerts list (ALRT shows it next to alertsError). */
export const newsAlertsError = createStore<string | null>(null);
/**
 * Passed to `.catch` after `refreshAlerts()` / `refreshNewsAlerts()`. Ignoring the rejection is correct HERE because each
 * refresh has already stored its failure (alertsError / newsAlertsError) and ALRT shows it as "STALE: <why>"; the list on
 * screen stays the last good one and is labelled as such. Anything else that fails must not use this.
 */
export const failureIsRecorded = (): void => {};
/** Indicator and drawing alerts, for the side panel of GUI mode: it loads them when it opens, and a fired one refreshes them. */
export const smartAlerts = createStore<SmartAlert[] | null>(null);
export const smartAlertsError = createStore<string | null>(null);
export async function refreshSmartAlerts(): Promise<SmartAlert[]> {
  try {
    const { indicator, drawing } = await smartAlertsApi.list();
    const list = [...indicator, ...drawing];
    smartAlerts.set(() => list);
    smartAlertsError.set(() => null);
    return list;
  } catch (e) {
    smartAlertsError.set(() => `INDICATOR AND DRAWING ALERTS: ${errMessage(e)}`);
    throw e;
  }
}
/** Runs one change of an indicator or drawing alert and loads the list again. */
const actSmart = async (what: string, call: () => Promise<unknown>, ok: string): Promise<boolean> => {
  const done = await act(what, call, ok);
  await refreshSmartAlerts().catch(failureIsRecorded);
  return done;
};
export const addIndicatorAlert = (symbol: string, rule: string) => actSmart(`INDICATOR ALERT ${symbol} ${rule} NOT SAVED`, () => smartAlertsApi.addIndicator(symbol, rule),
  `INDICATOR ALERT SET: ${symbol} ${rule} (COMPLETED DAILY BARS, CHECKED EVERY 15 MIN BY THE OPENTERM SERVER)`);
export const addDrawingAlert = (symbol: string, which: { n?: number; id?: string; name?: string } = {}) => actSmart(`DRAWING ALERT ${symbol} NOT SAVED`, () => smartAlertsApi.addDrawing(symbol, which.id ? { id: which.id } : which.n ? { n: which.n } : {}),
  `DRAWING ALERT SET: ${symbol} ${which.name?.toUpperCase() ?? (which.n ? `DRAWING ${which.n}` : "NEWEST LINE")} (CHECKED ON EVERY LIVE TICK BY THE OPENTERM SERVER)`);
export const deleteSmartAlert = (id: string) => actSmart(`ALERT S${id} NOT DELETED`, () => smartAlertsApi.delete(id), `ALERT S${id} DELETED`);
/** The last alert that fired, for the status bar flash. */
export const lastFired = createStore<{ text: string; at: number } | null>(null);

/** The backend alert engine's state (running, watched symbols, last tick age, refused matches with reasons). null = not known. */
export const engineState = createStore<AlertEngineState | null>(null);
export const refreshEngine = (): Promise<void> =>
  priceAlertsApi.alertEngine().then(
    (s) => engineState.set(() => s),
    () => engineState.set(() => null), // an unreachable backend shows as "ENGINE STATE UNKNOWN" in ALRT; it is not guessed
  );

export type NotifyState = "granted" | "denied" | "default" | "unsupported";
const notifySupported = () => typeof Notification !== "undefined";
const readNotify = (): NotifyState => (notifySupported() ? (Notification.permission as NotifyState) : "unsupported");
export const notifyState = createStore<NotifyState>(readNotify());
/** The user may change the permission in the browser at any time: re-read it when the ALRT panel opens. */
export const refreshNotifyState = () => notifyState.set(() => readNotify());

export const alertText = (a: Pick<Alert, "symbol" | "op" | "unit" | "value">) => `${a.symbol} ${describeRule(a)}`;

/** Alerts this tab fired whose backend update is pending (or failed): never fire twice. */
const firing = new Set<number>();
let unsub: (() => void) | null = null;
let subKey = "";

/** Keeps exactly one subscription set for the symbols of active alerts (new set first, so shared symbols never drop). */
function syncSubscriptions(list: Alert[]): void {
  const syms = [...new Set(list.filter((a) => a.status === "active").map((a) => a.symbol))].sort();
  const key = syms.join(",");
  if (key === subKey) return;
  const old = unsub;
  unsub = syms.length ? subscribe(syms) : null;
  subKey = key;
  old?.();
}

function setAlerts(list: Alert[]): void {
  alerts.set(() => list);
  syncSubscriptions(list);
}

export async function refreshAlerts(): Promise<Alert[]> {
  void refreshEngine(); // independent of the list: ALRT shows the engine even when the list call fails
  try {
    const { alerts: list } = await priceAlertsApi.alerts();
    // An alert this tab already fired stays triggered even if the backend has not stored it yet.
    const local = new Map((alerts.get() ?? []).map((a) => [a.id, a]));
    const merged = list.map((a) => (a.status === "active" && local.get(a.id)?.status === "triggered" && firing.has(a.id) ? local.get(a.id)! : a));
    setAlerts(merged);
    alertsError.set(() => null);
    return merged;
  } catch (e) {
    alertsError.set(() => errMessage(e));
    throw e;
  }
}

/** Asks once for desktop notifications. Must run inside the user's keypress (the ALRT command). */
export function askNotifyPermission(): void {
  if (!notifySupported() || Notification.permission !== "default") return;
  try {
    void Notification.requestPermission().then((p) => notifyState.set(() => p as NotifyState), () => notifyState.set(() => "denied"));
  } catch {
    notifyState.set(() => "denied");
  }
}

function desktopNotify(title: string, body: string, tag: string): void {
  if (!notifySupported() || Notification.permission !== "granted") return;
  try {
    new Notification(title, { body, tag });
  } catch {
    /* some browsers only allow notifications from a service worker: the in-app flash still shows */
  }
}

const srcLabelChar = (code: number): string => String.fromCharCode(code);

/** Status-bar flash, message line and desktop notification for a price alert that just fired (here or on the server). */
function announcePrice(a: Alert, price: number, synthetic: boolean): void {
  const tag = synthetic ? " (SYNTHETIC)" : "";
  const text = `ALERT ${a.id} ${alertText(a)} HIT ${fmtPrice(price)}${tag}`;
  lastFired.set(() => ({ text, at: Date.now() }));
  info(text);
  desktopNotify(`ALERT ${alertText(a)}`, `${a.symbol} ${fmtPrice(price)}${tag}`, `openterm-alert-${a.id}`);
}

function announceSmart(s: SmartAlert): void {
  const what = `${s.symbol} ${s.type === "ind" ? s.rule : `${s.kind} DRAWING`}`;
  const text = `ALERT S${s.id} ${what} HIT: ${s.note}`;
  lastFired.set(() => ({ text, at: Date.now() }));
  info(text);
  desktopNotify(`ALERT ${what}`, s.note, `openterm-smart-alert-${s.id}`);
}

function announceNews(a: NewsAlert, headline: string): void {
  const where = a.symbol ?? "MARKET";
  const text = `NEWS ALERT N${a.id} ${where} "${a.word}": ${headline}`;
  lastFired.set(() => ({ text, at: Date.now() }));
  info(text);
  desktopNotify(`NEWS ${where} ${a.word}`, headline, `openterm-news-alert-${a.id}`);
}

/**
 * Script alerts (Phase 25): `alert(...)` on a script's newest bar, or a condition attached with `ALRT ... SCRIPT=`.
 * Same path as a price alert (status-bar flash, message line, desktop notification), once per bar per message: a live
 * tick re-runs the newest bar many times, so (symbol, script, bar time, message) is remembered and a repeat is ignored.
 * `synthetic` labels test data on screen (never fake data).
 */
const scriptFired = new Set<string>();
export function fireScriptAlert(p: { symbol: string; script: string; message: string; barTime: number; synthetic?: boolean }): boolean {
  const key = `${p.symbol}|${p.script}|${p.barTime}|${p.message}`;
  if (scriptFired.has(key)) return false;
  if (scriptFired.size > 5000) scriptFired.clear(); // bounded memory; old bars never fire again anyway
  scriptFired.add(key);
  const tag = p.synthetic ? " (SYNTHETIC)" : "";
  const text = `SCRIPT ALERT ${p.symbol} ${p.script}: ${p.message}${tag}`;
  lastFired.set(() => ({ text, at: Date.now() }));
  info(text);
  desktopNotify(`SCRIPT ${p.script} ${p.symbol}`, `${p.message}${tag}`, `openterm-script-${key}`);
  return true;
}

function fire(a: Alert, price: number, src: string): void {
  firing.add(a.id);
  const at = Date.now() / 1000;
  setAlerts((alerts.get() ?? []).map((x) => (x.id === a.id ? { ...x, status: "triggered", trigger_price: price, triggered_at: at } : x)));
  announcePrice(a, price, src === "s");
  // The id stays in `firing` until the backend accepts the report, so the tick check cannot fire it twice; a failed POST
  // is retried with backoff while the alert is still firing and still exists (re-arm or delete ends the retries).
  sendWithRetry(() => priceAlertsApi.triggerAlert(a.id, price, at, src === "s"), {
    stillWanted: () => firing.has(a.id) && (alerts.get() ?? []).some((x) => x.id === a.id),
    onDone: () => firing.delete(a.id),
    onFail: (e, n) => {
      if (n === 1) fail(`ALERT ${a.id} FIRED BUT NOT SAVED, RETRYING: ${errMessage(e)}`);
    },
  });
}

/**
 * Raw ticks arrive as parallel typed arrays (`RawTicks`, one slot per tick). A missing pct/change is NaN there; `orNull` turns it
 * back into the null `alertMet` expects. The symbol is an integer id; `symName(id)` is a flat-array read, compared with the alert's string.
 */
function onTicksForAlerts(t: RawTicks): void {
  const list = alerts.get();
  if (!list?.length) return;
  const fixtures = engineState.get()?.fixtures;
  for (let i = 0; i < t.n; i++) {
    // real data is the backend engine's job (see the header); only labelled test data is checked here
    if (!browserFires(t.src[i], fixtures)) continue;
    const sym = symName(t.id[i]);
    for (let j = 0; j < list.length; j++) {
      const a = list[j];
      if (a.status !== "active" || a.symbol !== sym || firing.has(a.id)) continue;
      if (alertMet(a, t.price[i], orNull(t.pct[i]), orNull(t.change[i]))) fire(a, t.price[i], srcLabelChar(t.src[i]));
    }
  }
}

// --- Phase 13: news keyword alerts (ALRT NEWS WORD [SYM]) --------------------------------------------------------------
// Checked whenever a news answer arrives: the N panel reports its items (`checkNewsItems`), and a background poll fetches
// the headlines of each watched symbol (or the market top stories) every 2 minutes while an alert is active. A headline
// fires an alert only if it was published after the alert was created or re-armed, so old news never fires.
export const newsAlerts = createStore<NewsAlert[] | null>(null);
const newsFiring = new Set<number>();
export const NEWS_POLL_MS = 120_000;

/** Loads the news alerts. A failure throws and leaves the list as it was: an outage already shows through `refreshAlerts`. */
export async function refreshNewsAlerts(): Promise<NewsAlert[]> {
  try {
    const { alerts: list } = await newsAlertsApi.list();
    const local = new Map((newsAlerts.get() ?? []).map((a) => [a.id, a]));
    newsAlerts.set(() => list.map((a) => (a.status === "active" && newsFiring.has(a.id) && local.get(a.id) ? local.get(a.id)! : a)));
    newsAlertsError.set(() => null);
    return list;
  } catch (e) {
    newsAlertsError.set(() => `NEWS ALERTS: ${errMessage(e)}`);
    throw e;
  }
}

function fireNews(a: NewsAlert, item: NewsItem): void {
  newsFiring.add(a.id);
  const at = Date.now() / 1000;
  newsAlerts.set((cur) =>
    (cur ?? []).map((x) => (x.id === a.id ? { ...x, status: "triggered", triggered_at: at, headline: item.title, url: item.url } : x)),
  );
  announceNews(a, item.title);
  // Same retry as price alerts: keep the id in `newsFiring` until the backend accepts the report.
  sendWithRetry(() => newsAlertsApi.trigger(a.id, item.title, item.url, at), {
    stillWanted: () => newsFiring.has(a.id) && (newsAlerts.get() ?? []).some((x) => x.id === a.id),
    onDone: () => newsFiring.delete(a.id),
    onFail: (e, n) => {
      if (n === 1) fail(`NEWS ALERT N${a.id} FIRED BUT NOT SAVED, RETRYING: ${errMessage(e)}`);
    },
  });
}

/** Checks fetched headlines against the active news alerts for `symbol` (null = market top stories). */
export function checkNewsItems(symbol: string | null, items: readonly NewsItem[]): void {
  const list = newsAlerts.get();
  if (!list?.length) return;
  if (!browserChecksNews(engineState.get())) return; // live news is checked by the backend; only fixture-mode (recorded) news fires here
  for (const a of list) {
    if (a.status !== "active" || newsFiring.has(a.id) || (a.symbol ?? null) !== symbol) continue;
    const hit = items.find((i) => i.published != null && i.published > a.created_at && newsMatch(a.word, i.title));
    if (hit) fireNews(a, hit);
  }
}

let newsPolling = false;

/** Fetches the headlines every active news alert watches (one request per distinct symbol) and checks them. */
export async function pollNewsAlerts(): Promise<void> {
  if (newsPolling) return;
  const active = (newsAlerts.get() ?? []).filter((a) => a.status === "active");
  if (!active.length) return;
  if (!browserChecksNews(engineState.get())) return; // the backend polls live news: do not download headlines just to discard them
  newsPolling = true;
  try {
    for (const symbol of [...new Set(active.map((a) => a.symbol))]) {
      try {
        const env = await marketApi.news(symbol ? { symbol } : {});
        checkNewsItems(symbol, env.data.items);
      } catch {
        /* a news outage is shown by N; the alert simply waits for the next poll */
      }
    }
  } finally {
    newsPolling = false;
  }
}

let started = false;

/**
 * Phase 25: live script alerts (`ALRT AAPL SCRIPT=NAME`). They RUN WHILE OPENTERM IS OPEN, in this tab. Everything lives in
 * `script/liveAlert*.ts`, reached with `import()` so the startup bundle only carries this one-line door: the list is read through
 * a tiny chunk, and the runner (with the script engine) loads only when at least one script alert exists.
 */
export const refreshScriptAlerts = (): Promise<void> => import("../script/liveAlertSync").then((m) => m.refreshScriptAlerts());
const scriptAlertsFailed = (e: unknown): void => void fail(`SCRIPT ALERTS: ${errMessage(e)}`); // a chunk that did not load: said, not swallowed

/** The server fired script alert `id`: reload the list (both modules are small lazy chunks) and announce what its note says. */
async function announceServerScript(id: number): Promise<void> {
  await refreshScriptAlerts();
  const { scriptAlerts } = await import("../script/liveAlertState");
  const a = scriptAlerts.get()?.find((x) => x.id === id);
  const sv = a?.server;
  if (!a || !sv?.fired_at || !sv.note) return; // deleted meanwhile, or an older list: nothing to announce
  fireScriptAlert({ symbol: a.symbol, script: a.script, message: `${sv.note} (SERVER)`, barTime: sv.fired_at });
}

/** Boot: load alerts, subscribe their symbols, watch ticks. Re-syncs every minute (other tabs, restarts). */
export function startAlerts(): void {
  if (started) return;
  started = true;
  onRawTicks(onTicksForAlerts);
  onAlertFrame((kind, id) => {
    // The server fired an alert: show the new state here, and flash / notify as the browser did when it fired alerts itself.
    // (Desktop notifications carry a tag per alert, so several open tabs show one pop-up, not one each.)
    if (kind === "script") {
      // A server-side script alert fired (Phase 25 part 2): refresh the list, then flash / notify like a browser-run one.
      void announceServerScript(id).catch(scriptAlertsFailed);
    } else if (kind === "news") {
      void refreshNewsAlerts().then((list) => {
        const n = list.find((x) => x.id === id);
        if (n?.status === "triggered") announceNews(n, n.headline ?? "");
      }, failureIsRecorded);
    } else if (kind === "smart") {
      // An indicator or drawing alert. Its id is text; until 2027-01-01 it was looked for among the price alerts, so nothing was shown.
      void refreshSmartAlerts().then((list) => {
        const s = list.find((x) => x.id === String(id));
        if (s?.status === "triggered") announceSmart(s);
      }, failureIsRecorded);
    } else {
      void refreshAlerts().then((list) => {
        const a = list.find((x) => x.id === id);
        if (a?.status === "triggered") announcePrice(a, a.trigger_price ?? NaN, false);
      }, failureIsRecorded);
    }
  });
  void refreshAlerts().catch(failureIsRecorded);
  void refreshNewsAlerts().then(() => pollNewsAlerts()).catch(failureIsRecorded);
  setInterval(() => void refreshAlerts().catch(failureIsRecorded), 60_000);
  setInterval(() => void refreshNewsAlerts().catch(failureIsRecorded), 60_000);
  void refreshScriptAlerts().catch(scriptAlertsFailed);
  setInterval(() => void refreshScriptAlerts().catch(scriptAlertsFailed), 60_000);
  setInterval(() => void pollNewsAlerts(), NEWS_POLL_MS);
}

export async function act(what: string, call: () => Promise<unknown>, ok: string): Promise<boolean> {
  try {
    await call();
  } catch (e) {
    void refreshAlerts().catch(failureIsRecorded);
    return fail(`${what}: ${errMessage(e)}`);
  }
  info(ok);
  await refreshAlerts().catch(failureIsRecorded);
  return true;
}

export const deleteAlert = (id: number) => act(`ALERT ${id} NOT DELETED`, () => priceAlertsApi.deleteAlert(id), `ALERT ${id} DELETED`);
export const rearmAlert = (id: number) => {
  firing.delete(id);
  return act(`ALERT ${id} NOT REARMED`, () => priceAlertsApi.rearmAlert(id), `ALERT ${id} REARMED`);
};
export const clearAlerts = () =>
  act("ALERTS NOT CLEARED", () => priceAlertsApi.clearAlerts(), "TRIGGERED ALERTS CLEARED").then(async (ok) => {
    // Triggered news keyword alerts go with them. If that call fails, say so (the price alerts above did clear).
    if (ok) await newsAlertsApi.clear().catch((e) => void fail(`NEWS ALERTS NOT CLEARED: ${errMessage(e)}`));
    void refreshNewsAlerts().catch(failureIsRecorded);
    return ok;
  });

/** News keyword alerts (ids shown as N<id>). */
export const deleteNewsAlert = (id: number) =>
  act(`NEWS ALERT N${id} NOT DELETED`, () => newsAlertsApi.delete(id), `NEWS ALERT N${id} DELETED`).then((ok) => (void refreshNewsAlerts().catch(failureIsRecorded), ok));
export const rearmNewsAlert = (id: number) => {
  newsFiring.delete(id);
  return act(`NEWS ALERT N${id} NOT REARMED`, () => newsAlertsApi.rearm(id), `NEWS ALERT N${id} REARMED`).then((ok) => (void refreshNewsAlerts().catch(failureIsRecorded), ok));
};

/** `ALRT SYM SCRIPT=NAME [COND="title"]` and `ALRT DEL SC<id>`: the (lazily loaded) script-alert modules read and run these. */
const isScriptAlertForm = (a: string[]): boolean =>
  a[0]?.toUpperCase() !== "NEWS" && (a.some((t) => /^(SCRIPT|COND)=/i.test(t)) || (/^(DEL|DELETE|RM)$/i.test(a[0]) && /^SC\d+$/i.test(a[1] ?? "")));

/** Runs an `ALRT ...` command. true/false = finished here; string[] = show `ALRT <args>`. */
export function alrtCommand(args: string[], security?: SecurityRef): boolean | string[] {
  if (isScriptAlertForm(args)) {
    askNotifyPermission(); // synchronously, inside the keypress that ran the command
    void import("../script/liveAlertSync").then((m) => m.scriptAlertCommand(args, security), scriptAlertsFailed);
    return [];
  }
  const a = parseAlrt(args, security);
  switch (a.kind) {
    case "error":
      return fail(a.message);
    case "list":
      return [];
    case "delete":
      statusMsg.set(() => null);
      void (a.news ? deleteNewsAlert(a.id) : deleteAlert(a.id));
      return [];
    case "rearm":
      void (a.news ? rearmNewsAlert(a.id) : rearmAlert(a.id));
      return [];
    case "createNews": {
      askNotifyPermission();
      const where = a.symbol ?? "MARKET";
      void act(
        `NEWS ALERT ${where} "${a.word}" NOT SAVED`,
        () => newsAlertsApi.create({ word: a.word, symbol: a.symbol, ...(a.channels ? { channels: a.channels } : {}) }),
        `NEWS ALERT SET: ${where} HEADLINE CONTAINS "${a.word}"${a.channels ? ` ${viaText(a.channels)}` : ""} (CHECKED EVERY 2 MIN BY THE OPENTERM SERVER)`,
      ).then(() => refreshNewsAlerts().catch(failureIsRecorded));
      return [];
    }
    case "clear":
      void clearAlerts();
      return [];
    // Phase 27: indicator and drawing alerts live on the server (checked there, fired once, sent through DELIVERY).
    case "createInd":
      void addIndicatorAlert(a.symbol, a.rule);
      return [];
    case "createDraw":
      void addDrawingAlert(a.symbol, { n: a.n });
      return [];
    case "deleteSmart":
      void deleteSmartAlert(a.id);
      return [];
    case "create": {
      askNotifyPermission(); // synchronously, inside the keypress that ran the command
      const text = alertText({ symbol: a.symbol, ...a.rule });
      void act(`ALERT ${text} NOT SAVED`, () => priceAlertsApi.createAlert({ symbol: a.symbol, ...a.rule, ...(a.channels ? { channels: a.channels } : {}) }), `ALERT SET: ${text}${a.channels ? ` ${viaText(a.channels)}` : ""}`);
      return [];
    }
  }
}
