/**
 * The ONE place that words a panel's data status and its failures (it replaces the old macro/SEC copies in
 * the former macroUi.tsx and secPanel.tsx, which used different wording for the same state).
 *
 *   EnvStatus  " · SOURCE · AGE 2S" / " · SOURCE · STALE 10M" / " · X DOWN, VIA FALLBACK" / " · LOADING…"
 *   ErrorLine  KEY REQUIRED / PROVIDER DOWN: … / the error text, plus "SHOWING STALE DATA" when older data is on screen
 *
 * Keep the visible text here only: e2e specs match it (STALE 10M, AGE 2S, X DOWN, VIA FALLBACK, PROVIDER DOWN: ...).
 */
import type { ReactNode } from "react";
import { fmtAge } from "../format";
import { PanelNote } from "../components/PanelNote";
import type { ApiError } from "../net/core";
import type { Envelope } from "../net/types";
import { settingsStore, updateSettings } from "../settings/runtime";
import { usePanelId } from "../state/panelContext";
import { useStore } from "../state/store";
import { isKeyRequired, KeyRequiredLine } from "./KeyRequiredLine";
import { refreshPanel, useStaleFollowUp } from "./panelRefresh";

// ---- SEC states that ErrorLine explains in more detail (the SEC panels FA, FIL, OWN, HDS ... share them) ----

export const US_ONLY = "SEC DATA COVERS US FILERS ONLY";
/** SEC answers 403 when no contact User-Agent is set: the error detail mentions it, and the fix is the same everywhere. */
export const SEC_UA_RE = /SEC_USER_AGENT|403 from SEC/;
export const SEC_UA_HINT = 'SEC REJECTED THE REQUEST: SET SEC_USER_AGENT="Your Name you@yourdomain" IN .env AND RESTART THE BACKEND';

// Providers whose raw id is not what a reader should see. Everything else is just upper-cased.
const SOURCE_NAMES: Record<string, string> = { sec: "SEC EDGAR", yahoo_own: "YAHOO FINANCE", fixtures: "FIXTURES" };
export const sourceName = (s: string | null | undefined) => SOURCE_NAMES[s ?? ""] ?? (s ?? "").toUpperCase();

/**
 * The status tail of a panel title line: source, age (or STALE age), fallback note, then LOADING.
 * `extra` is for a panel's own bit that belongs before LOADING (the SEC Header puts its filing date there).
 */
export function EnvStatus({ env, loading, extra }: { env: Envelope<unknown> | null; loading: boolean; extra?: ReactNode }) {
  const panelId = usePanelId();
  useStaleFollowUp(env, !!env?.stale, () => refreshPanel(panelId));
  return (
    <>
      {env && ` · ${sourceName(env.source)}`}
      {env && <span className={env.stale ? "warn" : "dim"}> · {env.stale ? "STALE " : "AGE "}{fmtAge(env.age_s)}</span>}
      {env && env.fallback_from.length > 0 && <span className="warn"> · {env.fallback_from.join(",").toUpperCase()} DOWN, VIA FALLBACK</span>}
      {extra}
      {loading && <span className="dim"> · LOADING…</span>}
    </>
  );
}

/** The server's message when the user has not switched NSE's website on (providers/nse_site.py `OFF`). */
const NSE_OFF = "NSE WEBSITE DATA IS OFF";

/** Not a failure: a choice nobody has made yet. Says what it means and offers the switch, on by one click or by command. */
function NseOff({ onDone }: { onDone: () => void }) {
  return (
    <PanelNote
      kind="empty"
      hint="OpenTerm then reads NSE pages only when you open an Indian screen, at most one a second. NSE's terms of use do not allow automated reading, so the choice is yours. You can turn it off again in SETTINGS."
      actions={[
        {
          label: "Turn on",
          onClick: () => {
            updateSettings((s) => ({ ...s, nse: true }));
            void import("../settings/sync").then((m) => m.pushNow()).then(onDone);
          },
        },
      ]}
    >
      This screen needs data from the NSE website, which is off. Turn it on here or type SETTINGS NSE ON.
    </PanelNote>
  );
}

/**
 * A failed load. When older data is still on screen it is said to be STALE rather than hidden.
 * `usage` (optional) is the command's syntax, shown only for a bad-request error.
 */
export function ErrorLine({ error, hasData, usage }: { error: ApiError | null; hasData: boolean; usage?: string }) {
  const gui = useStore(settingsStore, (s) => s.mode === "gui");
  const panelId = usePanelId();
  if (!error) return null;
  if (isKeyRequired(error)) return <KeyRequiredLine error={error} />;
  if (error.message.startsWith(NSE_OFF)) return <NseOff onDone={() => refreshPanel(panelId)} />;
  // "US filers only" is a coverage state, not a failure, so it is shown in the warning colour.
  if (error.message === US_ONLY)
    return (
      <div className="warn">
        {US_ONLY} <span className="dim">(NON-US LISTINGS, INDICES, FX, FUNDS WITHOUT 10-K/10-Q{error.detail ? ` · ${error.detail}` : ""})</span>
      </div>
    );
  const down = error.status !== 0 && error.kind === "unavailable";
  // GUI, and nothing else to show: the same note every empty or failed panel uses, with a sentence in plain words and a Retry button.
  if (gui && !hasData && error.kind !== "bad_request" && !SEC_UA_RE.test(error.detail ?? ""))
    return (
      <PanelNote kind="error" hint={error.detail || undefined} onRetry={() => refreshPanel(panelId)}>
        {down && !/^PROVIDER DOWN/i.test(error.message) ? `PROVIDER DOWN: ${error.message}` : error.message}
      </PanelNote>
    );
  return (
    <div className="err">
      {down && !/^PROVIDER DOWN/i.test(error.message) ? `PROVIDER DOWN: ${error.message}` : error.message}
      {error.detail && <span className="dim"> ({error.detail})</span>}
      {hasData && <span className="warn"> · SHOWING STALE DATA · F5 RETRY</span>}
      {error.kind === "bad_request" && usage && <span className="dim"> · USAGE: {usage}</span>}
      {SEC_UA_RE.test(error.detail ?? "") && <div className="warn">{SEC_UA_HINT}</div>}
    </div>
  );
}
