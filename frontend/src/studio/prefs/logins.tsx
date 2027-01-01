/** Logins. The user signs in on the broker's own page or in its own window: OpenTerm has no field for a password, and can send no order. */
import { useCallback, useEffect, useRef, useState } from "react";
import { openKiteLogin } from "../../functions/KITE";
import type { ApiError } from "../../net/core";
import { kite, refreshKite } from "../../net/kite";
import { kiteApi } from "../../net/kiteApi";
import type { KiteCliStatus } from "../../net/types";
import { useStore } from "../../state/store";
import { run } from "../actions";
import { KeyCard, useKeys } from "./keys";
import { change, Do, Line, State, useSettings } from "./parts";

/** After "Sign in", look this often and this long whether it worked, so nobody has to come back and press a button. */
const LOOK_MS = 3000;
const LOOKS = 100;
function useLook(look: () => Promise<boolean>) {
  const [left, setLeft] = useState(0);
  const fn = useRef(look);
  fn.current = look;
  useEffect(() => {
    if (!left) return;
    const t = setTimeout(() => void fn.current().then((done) => setLeft(done ? 0 : left - 1), () => setLeft(left - 1)), LOOK_MS);
    return () => clearTimeout(t);
  }, [left]);
  return { waiting: left > 0, start: () => setLeft(LOOKS), stop: () => setLeft(0) };
}

const SIGN_IN_NOTE = "You type your user ID and password in Zerodha's own window. OpenTerm never sees them and can never place an order.";

/** Zerodha through its own program. */
function KiteProgram({ now }: { now: boolean }) {
  const on = useSettings().kiteCli;
  const [st, setSt] = useState<KiteCliStatus | null>(null);
  const [note, setNote] = useState("");
  const check = useCallback(async () => {
    const s = await kiteApi.cli(true);
    setSt(s);
    return s.state === "OK";
  }, []);
  const look = useLook(check);
  // The switch is saved a moment after it is pressed, so ask until the server has it.
  useEffect(() => {
    let alive = true;
    const ask = (tries: number) => void kiteApi.cli(true).then((s) => {
      if (!alive) return;
      if (s.enabled === on || tries === 0) setSt(s);
      else setTimeout(() => ask(tries - 1), 500);
    }, (e: ApiError) => alive && setNote(e.message));
    ask(10);
    return () => void (alive = false);
  }, [on]);
  const signIn = useCallback(() => {
    setNote("");
    kiteApi.cliLogin().then(look.start, (e: ApiError) => setNote(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- look.start only sets state
  }, []);
  // "Log in" on a chart leads here and means: start it. Once, and only when it can work.
  const begun = useRef(false);
  useEffect(() => {
    if (!now || begun.current || !st?.enabled || !["SIGNED OUT", "LOGIN EXPIRED"].includes(st.state)) return;
    begun.current = true;
    signIn();
  }, [now, st, signIn]);

  const state = !on ? "OFF" : (st?.state ?? "");
  const words: Record<string, string> = {
    OFF: "Indian prices, charts and options straight from Zerodha, with your normal login. Free. Needs Zerodha's kite program on this computer.",
    "NOT INSTALLED": "Zerodha's kite program is not on this computer. Get it from github.com/zerodha/kite-cli, then press Check again.",
    "SIGNED OUT": SIGN_IN_NOTE,
    "LOGIN EXPIRED": `Zerodha ends every login once a day. ${SIGN_IN_NOTE}`,
    OK: "You are signed in. Indian prices come from Zerodha. The login ends once a day.",
  };
  return (
    <>
      <Line name="Zerodha Kite" words="kite cli india login sign in broker nse bse" note={look.waiting ? "A window has opened. Sign in there. This page notices when you are done." : (words[state] ?? "OpenTerm is asking Zerodha…")}>
        {state === "OK" && <State kind="ok">Signed in</State>}
        {state === "LOGIN EXPIRED" && !look.waiting && <State kind="wait">Login ended</State>}
        {state === "OFF" && <Do main onClick={() => change({ kiteCli: true })}>Turn on</Do>}
        {(state === "SIGNED OUT" || state === "LOGIN EXPIRED") && <Do main onClick={signIn}>{look.waiting ? "Open it again" : "Sign in"}</Do>}
        {(state === "NOT INSTALLED" || state === "UNCHECKED") && <Do onClick={() => void check()}>Check again</Do>}
        {on && <Do onClick={() => { look.stop(); change({ kiteCli: false }); }}>Turn off</Do>}
      </Line>
      {(note || (state === "UNCHECKED" && st?.message)) && <p role="status">{note || st?.message}</p>}
    </>
  );
}

/** Zerodha through a developer app of the user's own (Kite Connect). */
function KiteConnect({ now }: { now: boolean }) {
  const st = useStore(kite, (s) => s);
  const row = useKeys().data?.keys.find((k) => k.name === "kite");
  const [note, setNote] = useState("");
  const look = useLook(async () => (await refreshKite())?.state === "OK");
  useEffect(() => void refreshKite(), [row?.present]);
  const signIn = () => (openKiteLogin() ? (setNote(""), look.start()) : setNote("The browser blocked the new tab. Press Log in again."));
  const begun = useRef(false);
  useEffect(() => {
    if (!now || begun.current || !st || st.state === "OK" || st.state === "NO KEY") return;
    begun.current = true;
    signIn();
  });
  if (!row) return null;
  return (
    <>
      <KeyCard row={row} />
      {row.present && (
        <Line name="Kite Connect login" words="kite india sign in" note={look.waiting && st?.state !== "OK" ? "A tab has opened. Sign in there. This page notices when you are done." : st?.state === "OK" ? `Logged in${st.user ? ` as ${st.user}` : ""}. The login ends once a day.` : "You log in on Zerodha's own page. The login ends once a day."}>
          {st?.state === "OK" && <State kind="ok">Logged in</State>}
          {st?.state === "OK" ? <Do onClick={() => void kiteApi.logout().then(refreshKite)}>Log out</Do> : <Do main onClick={signIn}>Log in</Do>}
        </Line>
      )}
      {note && <p role="status">{note}</p>}
    </>
  );
}

export function LoginsPart({ now = false }: { now?: boolean }) {
  const paper = useKeys().data?.keys.find((k) => k.name === "alpaca_paper");
  const cli = useSettings().kiteCli;
  return (
    <>
      <section><h2>Zerodha</h2><KiteProgram now={now && cli} /><KiteConnect now={now && !cli} /></section>
      <section>
        <h2>Your holdings</h2>
        <Line name="Copy my Zerodha holdings" words="portfolio broker sync" note="Needs the Kite Connect login. It only reads."><Do onClick={() => run("SYNC KITE")}>Open</Do></Line>
        <Line name="Copy my Interactive Brokers holdings" words="ibkr portfolio broker sync" note="Needs the IBKR gateway program on this computer. It only reads."><Do onClick={() => run("SYNC IBKR")}>Open</Do></Line>
      </section>
      <section><h2>Practice trading</h2>{paper && <KeyCard row={paper} />}</section>
    </>
  );
}
