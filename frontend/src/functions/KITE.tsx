/**
 * KITE (Phase 15): login state of the read-only Kite Connect data source. L opens the backend's `/api/kite/login` in a new tab (the backend
 * redirects to Kite; this app never sees the api key or secret), X logs out, R refreshes. There is nothing else here: no trading of any kind.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { registerPanelKeys } from "../keys/panelKeys";
import { usePanelRefresh } from "./panelRefresh";
import { useGuiView } from "../chart/guiParts";
import type { ApiError } from "../net/core";
import { kiteApi } from "../net/kiteApi";
import type { KiteStatus } from "../net/types";
import { kite, refreshKite } from "../net/kite";
import { useGuiShell } from "../settings/runtime";
import { useStore } from "../state/store";
import { replaceView } from "../state/workspace";
import { kiteArgs } from "./quantArgs";
import { PanelNote } from "../components/PanelNote";
import { KeyNeeded } from "./KeyRequiredLine";
import type { FunctionProps } from "./registry";

const USAGE = "USAGE: KITE [LOGIN|STATUS|LOGOUT]";
const CLS: Record<string, string> = { OK: "up", "LOGGED OUT": "warn", "KITE LOGIN EXPIRED": "err", "NO KEY": "dim" };

export function openKiteLogin(): boolean {
  // The route answers with a redirect to Kite. "noopener" would make window.open return null even on success, so the
  // popup-blocked check needs the handle: keep it, then cut the new tab's link back to this window (audit C-05).
  const w = window.open(kiteApi.loginUrl, "_blank");
  if (w) w.opener = null;
  return w !== null;
}

/** GUI mode shows its settings page here, at the logins (studio/prefs). */
export default function KITE(props: FunctionProps) {
  const Page = useGuiView("logins");
  return Page ? <Page {...props} /> : <KitePanel {...props} />;
}

function KitePanel({ panelId, args }: FunctionProps) {
  const st = useStore(kite, (s) => s);
  const gui = useGuiShell();
  const [loaded, setLoaded] = useState(false);
  const [msg, setMsg] = useState<{ text: string; cls: string } | null>(null);
  const { params, bad } = kiteArgs(args);
  const action = bad.length ? "bad" : params.action;

  const refresh = useCallback(async () => {
    await refreshKite();
    setLoaded(true);
  }, []);

  const login = useCallback(() => {
    if (openKiteLogin()) setMsg({ text: "LOGIN OPENED IN A NEW TAB: SIGN IN THERE, THEN PRESS R", cls: "dim" });
    else setMsg({ text: "THE BROWSER BLOCKED THE NEW TAB: PRESS L", cls: "warn" });
  }, []);

  const logout = useCallback(async () => {
    try {
      const s: KiteStatus = await kiteApi.logout();
      setMsg({ text: `KITE LOGGED OUT${s.state ? `: ${s.state}` : ""}`, cls: "dim" });
    } catch (e) {
      setMsg({ text: `LOGOUT FAILED: ${(e as ApiError).message}`, cls: "err" });
    }
    await refresh();
  }, [refresh]);

  // `KITE LOGIN` / `KITE LOGOUT` act once, then the view goes back to plain status so a remount does not repeat them.
  // Remember the args array we acted on, not a boolean: a boolean ignored every later `KITE LOGOUT` typed
  // into this same instance (audit M-13). The args are cleared below, so a new array is a new command.
  const acted = useRef<readonly string[] | null>(null);
  useEffect(() => {
    void refresh();
    if (acted.current === args) return;
    if (action === "login" || action === "logout") {
      acted.current = args;
      if (action === "login") login();
      else void logout();
      replaceView(panelId, (v) => ({ ...v, args: [] }));
    }
  }, [action, args, panelId, refresh, login, logout]);

  usePanelRefresh(panelId, () => {
    setMsg(null);
    void refresh();
  });
  useEffect(
    () =>
      registerPanelKeys(panelId, (e) => {
        switch (e.key) {
          case "l":
            login();
            return true;
          case "x":
            void logout();
            return true;
          case "r":
            setMsg(null);
            void refresh();
            return true;
        }
        return false;
      }),
    [panelId, login, logout, refresh],
  );

  if (action === "bad") {
    return (
      <div className="fn">
        <div className="line err">{USAGE}</div>
      </div>
    );
  }
  return (
    <div className="fn" data-testid="kite-panel">
      <div className="line">
        <span className="acc">KITE CONNECT</span> READ-ONLY DATA SOURCE
        {!loaded && <span className="dim"> · LOADING…</span>}
        <span className="dim legend"> · L LOGIN · X LOGOUT · R REFRESH</span>
      </div>
      {st ? (
        <>
          {/* GUI: with no key the KEY REQUIRED note says it all; the raw STATE / USER lines would repeat it. */}
          {!(gui && st.state === "NO KEY") && (
            <>
          <div>
            STATE <span className={CLS[st.state] ?? "warn"}>{st.state}</span>
          </div>
          {/* With a mouse: the reason and a button, instead of "run KITE LOGIN". */}
          {gui && st.state !== "OK" && <PanelNote kind="empty" plain={st.state === "KITE LOGIN EXPIRED" ? "Your Kite login has expired. It lasts one trading day." : "You are not logged in to Kite."} actions={[{ label: "Log in to Kite", onClick: login }]}>{st.state}</PanelNote>}
          {gui && st.state === "OK" && <div className="pnote-actions"><button type="button" onClick={() => void logout()}>Log out</button></div>}
          {st.message && !(gui && st.state !== "OK") && <div className={st.state === "OK" ? "dim" : "warn"}>{st.message}</div>}
          <div>
            USER <span className="acc">{st.user || "-"}</span>
            {st.logged_in_at && <span className="dim"> · LOGGED IN {st.logged_in_at}</span>}
          </div>
          {st.expires_note && <div className="dim">{st.expires_note}</div>}
            </>
          )}
          {st.state === "NO KEY" && <KeyNeeded text="KEY REQUIRED: set KITE_API_KEY in APIKEYS" keyName="KITE_API_KEY" />}
        </>
      ) : (
        loaded && <div className="err">STATE UNKNOWN: KITE STATUS UNAVAILABLE (BACKEND DOWN?)</div>
      )}
      {msg && <div className={msg.cls}>{msg.text}</div>}
    </div>
  );
}
