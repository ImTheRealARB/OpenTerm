/** API keys as cards: what a key gives, where to get it, a field to paste it in. A typed value stays in the field: never in React state, never shown, gone when saved. */
import { useContext, useEffect, useRef, useState, type FormEvent } from "react";
import { apiKeysSignup } from "../../functions/apikeysSignup";
import { SECTIONS, sectionOf } from "../../functions/apikeysSections";
import { openUrl } from "../../functions/secPanel";
import type { ApiError } from "../../net/core";
import { keysApi } from "../../net/keysApi";
import type { KeyRow, KeysPayload } from "../../net/types";
import { fmtAge } from "../../format";
import { createStore, useStore } from "../../state/store";
import { fieldWords, KEY_INFO, keyState, origin, tally } from "./keyInfo";
import { Do, Find, State, useFits } from "./parts";

/** One copy of the key states for the whole page: the AI part and the list of keys show the same card. */
const keysStore = createStore<{ data: KeysPayload | null; error: string | null }>({ data: null, error: null });
export const loadKeys = (): Promise<void> =>
  keysApi.keys().then((data) => keysStore.set(() => ({ data, error: null })), (e: ApiError) => keysStore.set((s) => ({ ...s, error: e.message })));
const patch = (row: KeyRow) => keysStore.set((s) => (s.data ? { ...s, data: { ...s.data, keys: s.data.keys.map((k) => (k.name === row.name ? row : k)) } } : s));
export const setSpend = (spend: KeysPayload["spend"]) => keysStore.set((s) => (s.data ? { ...s, data: { ...s.data, spend } } : s));
export function useKeys() {
  useEffect(() => void loadKeys(), []);
  return useStore(keysStore, (s) => s);
}

/** The keys that are being tested now. */
const testing = createStore<ReadonlySet<string>>(new Set());
/** Asks each service whether it takes its key. */
export function checkKeys(rows: readonly KeyRow[]): void {
  const names = rows.filter((r) => r.present && !testing.get().has(r.name)).map((r) => r.name);
  testing.set((t) => new Set([...t, ...names]));
  for (const n of names)
    void keysApi.testKey(n).then(patch, () => {}).finally(() => testing.set((t) => new Set([...t].filter((x) => x !== n))));
}

/** OpenTerm forgets the states when it stops: a key nobody tested since is tested when its page opens, once. */
export function useFresh(data: KeysPayload | null, only?: readonly string[]): void {
  useEffect(() => {
    if (data) checkKeys(data.keys.filter((k) => k.state === "UNTESTED" && !k.checked_at && (!only || only.includes(k.name))));
  }, [data, only]);
}

/** Keys that no test can prove: what does. */
const PROOF: Record<string, string> = {
  kite: "Only a login proves this key. Log in under Logins.",
  webhook: "The address looks right. Send a test message to be sure.",
};
const WHY: Record<string, string> = {
  INVALID: "The service refused this key. Copy it again, or make a new one.",
  QUOTA: "The key is right, but its free calls are used up. They come back later.",
  ERROR: "The key is saved. The service did not answer, so test it again later.",
};

const ago = (t: number) => { const s = Math.max(0, Date.now() / 1000 - t); return s < 60 ? "just now" : `${fmtAge(s).toLowerCase()} ago`; };

export function KeyCard({ row: r, open: start = false }: { row: KeyRow; open?: boolean }) {
  const [open, setOpen] = useState(start);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState("");
  const now = useStore(testing, (t) => t.has(r.name));
  const box = useRef<HTMLDivElement>(null);
  const info = KEY_INFO[r.name] ?? { title: r.name, gives: r.purpose };
  useEffect(() => {
    setOpen(start);
    if (start) box.current?.scrollIntoView({ block: "nearest" });
  }, [start]);
  if (!useFits(info.title, info.gives, r.name, r.fields.join(" "), "api key")) return null;
  const state = now ? { kind: "" as const, text: "Checking…" } : keyState(r);
  const why = r.state === "INVALID" && r.source === "env" ? "The service refused this key. It is set on this computer, outside OpenTerm, and goes before a key saved here. Change or remove it there." : WHY[r.state] ?? (r.state === "UNTESTED" ? PROOF[r.name] : undefined);
  const link = apiKeysSignup(r.signup);
  const act = (what: Promise<KeyRow>, done: (row: KeyRow) => string) => {
    setBusy(true);
    setNote("");
    what.then((row) => { patch(row); setNote(done(row)); if (row.state === "OK") setOpen(false); }, (e: ApiError) => setNote(e.message.charAt(0) + e.message.slice(1).toLowerCase())).finally(() => setBusy(false));
  };
  const result = (row: KeyRow) => (row.state === "OK" ? "" : (WHY[row.state] ?? "Saved."));
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fields: Record<string, string> = {};
    for (const f of r.fields) {
      const v = (form.elements.namedItem(f) as HTMLInputElement).value.trim();
      if (v) fields[f] = v;
    }
    if (!r.present && Object.keys(fields).length < r.fields.length) return setNote("Fill in every field first.");
    if (!Object.keys(fields).length) return setNote("Paste the key first.");
    form.reset();
    act(keysApi.putKey(r.name, fields), result);
  };
  return (
    <div ref={box} className="st-key" data-key={r.name}>
      <div className="st-row">
        <div><b>{info.title}{info.cost && <i>{info.cost}</i>}</b><span>{info.gives}</span>{r.present && <small>{r.fields.join(", ")} · {origin(r)}{r.checked_at ? ` · checked ${ago(r.checked_at)}` : ""}</small>}</div>
        <State kind={state.kind}>{state.text}</State>
        <button type="button" className="st-pill" aria-expanded={open} aria-label={`${r.present ? "Change" : "Add"} ${info.title}`} onClick={() => setOpen(!open)}>{r.present ? "Change" : "Add"}</button>
      </div>
      {open && (r.source === "env" ? <p>This key is set on the computer itself (in the environment or an .env file). Change it there.</p> : (
        <form className="st-key-f" autoComplete="off" onSubmit={save}>
          {link && <p>No key yet? <button type="button" className="st-link" onClick={() => openUrl(link)}>Get one on {new URL(link).hostname.replace(/^www\./, "")}</button>, copy it and paste it here.</p>}
          {r.fields.map((f) => <label key={f}><span>{fieldWords(f)}</span><input name={f} type={/HOST$|PORT$|USER$/.test(f) ? "text" : "password"} autoComplete="new-password" spellCheck={false} /></label>)}
          <div>
            <Do main disabled={busy}>{busy ? "Testing…" : "Save and test"}</Do>
            {r.present && <Do disabled={busy} onClick={() => act(keysApi.testKey(r.name), result)}>Test again</Do>}
            {r.present && <Do disabled={busy} onClick={() => (sure ? act(keysApi.deleteKey(r.name), () => "Removed.") : setSure(true))}>{sure ? "Yes, remove it" : "Remove"}</Do>}
          </div>
        </form>
      ))}
      {(note || (r.present && why)) && <p role="status">{note || why}</p>}
    </div>
  );
}

const TITLES: Record<string, string> = { India: "Indian market", "Alerts and delivery": "Alerts on your phone", "Trading accounts (ORD)": "Practice trading", "AI web search (opt-in)": "Web search for the AI" };

/** The keys that are there, with their state, then what else a key can add. `want` is the key another screen asked for: its card is open. */
export function KeysPart({ want }: { want?: string }) {
  const { data, error } = useKeys();
  const busy = useStore(testing, (t) => t.size > 0);
  const searching = !!useContext(Find);
  const asked = want?.toLowerCase();
  useFresh(data);
  if (!data) return <section><h2>Keys</h2><p role="status">{error ? "OpenTerm's server does not answer. Press F5 to try again." : "Loading…"}</p></section>;
  const mine = data.keys.filter((k) => k.present);
  const card = (r: KeyRow) => <KeyCard key={r.name} row={r} open={!!asked && (r.name === asked || r.fields.some((f) => f.toLowerCase() === asked))} />;
  return (
    <>
      {!searching && (
        <section className="st-keys-top" data-testid="key-summary">
          <div>
            <b>{mine.length ? `${mine.length} of ${data.keys.length} services have a key` : "No keys yet"}</b>
            <span>{!mine.length ? "OpenTerm works without any. A key is a password that a data service gives you, so it knows who asks." : busy ? "Checking…" : tally(mine)}</span>
          </div>
          {mine.length > 0 && <Do disabled={busy} onClick={() => checkKeys(mine)}>Check all now</Do>}
        </section>
      )}
      {mine.length > 0 && <section data-testid="keys-mine"><h2>Your keys</h2>{mine.map(card)}</section>}
      {[...SECTIONS.map((s) => s.title), "Other"].map((title) => {
        const rows = data.keys.filter((k) => !k.present && sectionOf(k.name) === title);
        return rows.length > 0 && <section key={title}><h2>{TITLES[title] ?? title}</h2>{rows.map(card)}</section>;
      })}
      {!searching && <section className="st-intro"><p>Keys stay on this computer, in its own password store. OpenTerm never shows one again.</p></section>}
    </>
  );
}
