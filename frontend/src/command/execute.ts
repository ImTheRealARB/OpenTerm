import { compCompanies } from "../functions/compArgs";
import { callCompany } from "../functions/aiArgs";
import { TWINS } from "../functions/aliases";
import { FUNCTIONS, isFunction } from "../functions/registry";
import { commandStart } from "../perf/metrics";
import { currentView, navigate, routePanel, setUsesSecurity, splitOrSay, workspace } from "../state/workspace";
import { bareSecurityFn } from "./bareSecurity";
import { history } from "./history";
import { layoutCommand } from "./layouts";
import { isFormulaArg, type SecurityRef } from "./markets";
import { modeWords } from "./modeWords";
import { parseCommand } from "./parser";
import { fail, info, statusMsg } from "./status";
import { deleteWatchlist, editWatchlist, editWatchlistMeta, parseWl } from "./watchlists";
import { alrtCommand } from "./alerts"; // Phase 8
import { portCommand } from "./portfolios"; // Phase 8
import { getSettings, setShell, updateSettings } from "../settings/runtime";
import { SHELL_LABELS } from "../settings/schema";
import { warmSymbol } from "../net/warmSymbol";

export { statusMsg, type StatusMsg } from "./status";

// Link groups (Phase 22) switch only panels whose function takes a security; the registry knows which ones do.
setUsesSecurity((v) => !!v.fn && FUNCTIONS.get(v.fn)?.needsSecurity === true);

// The THEME / SETTINGS argument parser is only needed by those two commands, so it lives in its own chunk (not the
// startup bundle). main.tsx asks for it while the browser is idle, so by the time anyone types THEME it is nearly
// always here and `execute` stays synchronous.
type SettingsCommands = typeof import("../settings/commands");
let settingsCommands: SettingsCommands | undefined;
export function preloadSettingsCommands(): Promise<unknown> {
  return import("../settings/commands").then((m) => (settingsCommands = m));
}

/**
 * Parses and runs a command. Returns true on success (command line clears).
 * `replay` is internal: the same input run a second time (see the THEME / SETTINGS case below), so it is not
 * written to the command history twice.
 * `keepFn` (Terminal mode only, passed by the command line): a bare ticker ("MSFT") keeps the panel's current function when it
 * takes a security, instead of opening DES. See `bareSecurity.ts`.
 */
export function execute(input: string, opts: { newPanel?: boolean; replay?: boolean; keepFn?: boolean } = {}): boolean {
  // "GUI", "MODE GUI", "switch to terminal mode": before the parser, which would read the words as a ticker or an unknown function.
  const mode = modeWords(input);
  if (mode === "?") return fail("MODE GUI | TERMINAL | KEYBOARD (ALT+G = NEXT MODE)");
  if (mode) {
    history.push(input.trim().toUpperCase());
    setShell(mode);
    info(`MODE ${SHELL_LABELS[mode]}`);
    return true;
  }
  const parsed = parseCommand(input, isFunction);
  if (!parsed.ok) return fail(parsed.error);
  if (!opts.replay) history.push(parsed.raw.toUpperCase());
  // An alias (MOST, PRTU ...) runs its canonical function, so panels and saved layouts only ever hold canonical codes.
  if (parsed.fn) parsed.fn = FUNCTIONS.get(parsed.fn)?.code ?? parsed.fn;

  // LAYOUT and its twin (MONITOR, see TWINS) share the layout command handling.
  if (parsed.fn && (TWINS[parsed.fn] ?? parsed.fn) === "LAYOUT") {
    statusMsg.set(() => null);
    const done = layoutCommand(parsed.args);
    if (done !== null) return done;
  }

  // TAPE edits a setting and answers on the status line; it never opens a panel (bare TAPE just lists the symbols).
  // Its parser is its own small chunk (kept out of the startup bundle), so the answer arrives a moment after Enter.
  if (parsed.fn === "TAPE") {
    statusMsg.set(() => null);
    const targs = parsed.args;
    void import("../home/tapeArgs").then(({ tapeCommand }) => {
      const t = tapeCommand(targs, getSettings());
      if (!t.ok) return void fail(t.error);
      if (t.next !== getSettings()) updateSettings(() => t.next);
      info(t.message);
    });
    return true;
  }

  // Phase 22: LINK (colour group of the focused or named panel) and GRAB (picture of it) act on a panel and never open one.
  // Both live in small lazy chunks, like TAPE, so the startup bundle does not grow.
  if (parsed.fn === "LINK" || parsed.fn === "GRAB") {
    statusMsg.set(() => null);
    const id = parsed.target ?? workspace.get().focus;
    const largs = parsed.args;
    if (parsed.fn === "LINK") void import("./linkCmd").then(({ linkCommand }) => linkCommand(largs, id));
    else void import("../grab/grab").then(({ grabCommand }) => grabCommand(id, largs));
    return true;
  }

  let args = parsed.args;
  // Phase 10: THEME name / SETTINGS key value apply at once and stay on the current panel;
  // bare THEME or SETTINGS opens the SETTINGS panel.
  let fnOverride: string | undefined;
  // Phase 11: SETTINGS APIKEYS [PROVIDER] is the APIKEYS panel.
  if (parsed.fn === "SETTINGS" && args[0]?.toUpperCase() === "APIKEYS") {
    fnOverride = "APIKEYS";
    args = args.slice(1);
  } else if (parsed.fn === "THEME" || parsed.fn === "SETTINGS") {
    if (!settingsCommands) {
      // Chunk not downloaded yet (only in the first moments after startup): fetch it, then run this same command again.
      void preloadSettingsCommands().then(() => execute(input, { ...opts, replay: true }));
      return true;
    }
    const cmd = (parsed.fn === "THEME" ? settingsCommands.themeArgs : settingsCommands.settingsArgs)(args, getSettings());
    if (cmd && !cmd.ok) return fail(cmd.error);
    if (cmd) {
      updateSettings(() => cmd.next);
      info(cmd.message);
      return true;
    }
    fnOverride = "SETTINGS";
  }
  // Phase 15: PORT OPT / PORT ATTR are the OPT / ATTR panels; every other PORT argument stays with the PORT panel below.
  if (parsed.fn === "PORT" && (args[0]?.toUpperCase() === "OPT" || args[0]?.toUpperCase() === "ATTR" || args[0]?.toUpperCase() === "SYNC")) {
    fnOverride = args[0].toUpperCase();
    args = args.slice(1);
  }
  // Phase 15: CORR REGIME is the REGIME panel; every other CORR argument stays with the CORR panel.
  if (parsed.fn === "CORR" && args[0]?.toUpperCase() === "REGIME") {
    fnOverride = "REGIME";
    args = args.slice(1);
  }
  if (parsed.fn === "WL") {
    const act = parseWl(args, parsed.security);
    if (act.kind === "error") return fail(act.message);
    if (act.kind === "delete") {
      statusMsg.set(() => null);
      void deleteWatchlist(act.name);
      return true;
    }
    if (act.kind === "meta") {
      void editWatchlistMeta(act.name, act.change);
      args = [act.name]; // then show the list
    }
    if (act.kind === "edit") {
      void editWatchlist(act.name, act.add, act.remove);
      args = [act.name]; // then show the list
    }
  }

  // --- Phase 8: PORT / ALRT edit first, then show the panel ---
  if ((parsed.fn === "PORT" && !fnOverride) || parsed.fn === "ALRT") {
    const r = parsed.fn === "PORT" ? portCommand(args, parsed.security) : alrtCommand(args, parsed.security);
    if (typeof r === "boolean") return r;
    args = r;
  }

  // Phase 22: `GP AAPL/MSFT` puts the formula where `AAPL/MSFT GP` would: it becomes the panel's security.
  let typedSec: SecurityRef | undefined;
  if (!parsed.security && args[0] && FUNCTIONS.get(fnOverride ?? parsed.fn ?? "")?.needsSecurity && isFormulaArg(args[0])) {
    typedSec = { symbol: args[0].toUpperCase() };
    args = args.slice(1);
  }
  // `COMP TCS.NS INFY.NS` names every company itself, so the company the panel showed before must not join them.
  if (!parsed.security && (fnOverride ?? parsed.fn) === "COMP") {
    const typed = compCompanies(args);
    if (typed.length > 1) {
      typedSec = { symbol: typed[0] };
      args = typed.slice(1);
    }
  }

  if (!parsed.security && parsed.fn === "AI") args = callCompany(args);

  const s = workspace.get();
  let panelId = parsed.target ?? s.focus;
  if (parsed.target && !s.panels[parsed.target]) return fail(`NO PANEL ${parsed.target}`);
  if (opts.newPanel && !parsed.target) {
    const id = splitOrSay("v", fail);
    if (id === null) return false;
    panelId = id;
  }

  let cur = currentView(workspace.get().panels[panelId]);
  const sticky = cur.security;
  // No function in the text means a bare security: the function this panel already shows (`keepFn`), else DES, or the chart in GUI mode.
  const guiMode = getSettings().shell === "gui";
  const fn = fnOverride ?? parsed.fn ?? bareSecurityFn(opts.keepFn, cur.fn, (code) => FUNCTIONS.get(code)?.needsSecurity === true, guiMode ? "GP" : "DES");
  const def = FUNCTIONS.get(fn)!;
  // Security context is sticky per panel, even across functions that don't use it.
  const security = parsed.security ?? typedSec ?? sticky;
  if (def.needsSecurity && !security) return fail(`${fn} NEEDS A SECURITY, E.G. AAPL ${fn}`);
  if (parsed.security ?? typedSec) history.addRecentSecurity((parsed.security ?? typedSec)!.symbol);

  statusMsg.set(() => null);
  // The GUI shell may send this function to another panel (see `routePanel`). A panel named by the user is never changed.
  if (!parsed.target && !opts.newPanel) {
    const to = routePanel(panelId, fn);
    if (to === null) return false;
    panelId = to;
    cur = currentView(workspace.get().panels[panelId]);
  }
  // GUI shell: a bare security changes only the chart's symbol, so its range, type and indicators stay (they are the view's args).
  // After the routing above, because a ticker typed while the news drawer has the focus goes to the chart behind it.
  if (opts.keepFn && !fnOverride && !parsed.fn && !args.length && fn === cur.fn && guiMode) args = cur.args;
  // Editing the list a panel already shows: it refetches by itself, no new history entry.
  if (fn === "WL" && cur.fn === "WL" && args.length && cur.args[0]?.toUpperCase() === args[0]) return true;
  if ((fn === "PORT" || fn === "ALRT") && cur.fn === fn && (cur.args[0] ?? "").toUpperCase() === (args[0] ?? "")) return true; // Phase 8
  commandStart(panelId, parsed.raw);
  navigate(panelId, { fn, security, args, ...(parsed.source ? { source: parsed.source } : {}) }, true);
  if (def.needsSecurity && security) warmSymbol(security.symbol); // its other screens are fetched quietly, so the next command is instant
  return true;
}
