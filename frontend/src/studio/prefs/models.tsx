/** The AI model picker: every model one can use now, under the service, the key or the subscription it comes from. */
import { useEffect, useState, type ReactNode } from "react";
import { aiApi } from "../../net/aiApi";
import type { ApiError } from "../../net/core";
import type { KeyRow } from "../../net/types";
import { AI_MODEL_RE, AI_PROVIDERS } from "../../settings/schema";
import { createStore, useStore } from "../../state/store";
import { moveFocus } from "../../gui/chrome";
import { Dialog } from "../Dialog";
import { Icon } from "../icons";
import { KEY_INFO, keyState, origin } from "./keyInfo";
import { connected, costOf, fitting, offerOf, OLD_SERVER, PLAN, serviceName, type Offer, type Provider } from "./modelInfo";
import { Do, State } from "./parts";

const offers = createStore<Partial<Record<Provider, Offer>>>({});
const stampOf = (k?: KeyRow) => (k ? `${k.present} ${k.state === "UNTESTED" ? "" : k.state}` : "");

function ask(p: Provider, stamp: string): void {
  const put = (o: Partial<Offer>) => offers.set((all) => ({ ...all, [p]: { rows: null, plan: null, error: null, ...o, stamp } }));
  put({});
  const mine = () => offers.get()[p]?.stamp === stamp;
  aiApi.models(p).then((r) => { if (mine()) put(offerOf(r)); }, (e: ApiError) => { if (mine()) put({ error: e.message }); });
}

/** The lists of these services. Each is asked for once; one that is slow or down does not hold up the others. */
export function useOffers(of: readonly Provider[], keys: readonly KeyRow[] | undefined) {
  const all = useStore(offers, (o) => o);
  const want = keys ? of.map((p) => `${p}=${stampOf(keys.find((k) => k.name === p))}`).join("|") : "";
  useEffect(() => {
    for (const w of want ? want.split("|") : []) {
      const [p, stamp] = w.split("=") as [Provider, string];
      const had = offers.get()[p];
      if (had?.stamp !== stamp || had.error) ask(p, stamp);
    }
  }, [want]);
  return all;
}

const FEW = 8;

export function ModelPicker({ title, provider, model, good, only, sees, keys, onPick, onAdd, onClose }: {
  title: string; provider: Provider; model: string; good: readonly string[]; keys: readonly KeyRow[];
  /** One service only: the model for pictures comes from the service that answers. */
  only?: Provider;
  /** Leave out the models that are known not to read pictures. */
  sees?: boolean;
  onPick: (p: Provider, id: string) => void; onAdd: (p: Provider) => void; onClose: () => void;
}) {
  const got = useOffers(only ? [only] : AI_PROVIDERS, keys);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Provider | null>(only ?? null);
  const ready = connected(keys, got);
  // The service in use stands first.
  const mine = only ? [only] : [...ready].sort((a, b) => Number(b === provider) - Number(a === provider));
  const shown = tab ? [tab] : mine;
  const typed = q.trim();
  const to = tab ?? provider;
  const known = (p: Provider, id: string) => got[p]?.rows?.some((m) => m.id === id);
  const pick = (p: Provider, id: string) => { onPick(p, id); onClose(); };

  const head = (p: Provider): ReactNode => {
    const key = keys.find((k) => k.name === p);
    const state = key && keyState(key);
    const plan = got[p]?.plan;
    return (
      <h3>
        <b>{serviceName(p)}</b>{plan && <i>{PLAN[plan]}</i>}
        <span>{key ? `${key.fields.join(", ")}, ${origin(key)}` : "No key needed"}</span>
        {state && <State kind={state.kind}>{state.text}</State>}
      </h3>
    );
  };
  const list = (p: Provider): ReactNode => {
    const o = got[p];
    if (o?.error === OLD_SERVER) return <p role="status">{OLD_SERVER}</p>;
    if (o?.error) return <p role="status">{serviceName(p)} gave no list of models. Its key may be refused, or it is down. You can still type the name of a model above.</p>;
    if (!o?.rows || !o.plan) return <p role="status">Loading…</p>;
    const plan = o.plan;
    const fits = fitting(sees ? o.rows.filter((m) => m.sees !== false) : o.rows, typed, good);
    if (!fits.length) return <p role="status">{typed ? "No model fits." : "It offers no model."}</p>;
    const part = tab || typed ? fits : fits.slice(0, FEW);
    return (
      <>
        {part.map((m) => {
          const cost = costOf(m, plan);
          const on = p === provider && m.id === model;
          return (
            <button key={m.id} type="button" className={"st-mo" + (on ? " on" : "")} aria-pressed={on} onClick={() => pick(p, m.id)}>
              <span>{m.name}{m.name !== m.id && <small>{m.id}</small>}</span>
              {good.includes(m.id) && <i>Good start</i>}
              <em className={m.free || cost.text === "Included" ? "free" : cost.blocked ? "no" : ""} title={cost.title}>{cost.text}</em>
              {on && <Icon name="check" size={18} />}
            </button>
          );
        })}
        {part.length < fits.length && <button type="button" className="st-mo more" onClick={() => setTab(p)}>Show all {fits.length}</button>}
      </>
    );
  };

  return (
    <Dialog title={title} testid="model-picker" onClose={onClose}>
      <label className="st-dlg-q"><Icon name="search" size={20} /><input data-autofocus type="search" aria-label="Search models" placeholder="Search models, such as claude or free" value={q} onChange={(e) => setQ(e.target.value)} spellCheck={false} autoFocus
        onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); (e.currentTarget.closest("[role=dialog]")!.querySelector(".st-mo") as HTMLElement | null)?.focus(); } }} /></label>
      {!only && mine.length > 1 && (
        <div className="st-mo-tabs" role="group" aria-label="Service">
          <button type="button" aria-pressed={!tab} onClick={() => setTab(null)}>All</button>
          {mine.map((p) => <button key={p} type="button" aria-pressed={tab === p} onClick={() => setTab(p)}>{serviceName(p)}</button>)}
        </div>
      )}
      <div className="st-mo-list" onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        moveFocus(e.currentTarget, ".st-mo", e.key === "ArrowDown" ? 1 : -1);
      }}>
        {shown.map((p) => <section key={p} data-service={p}>{head(p)}{list(p)}</section>)}
        {AI_MODEL_RE.test(typed) && /[-/:.]/.test(typed) && !known(to, typed) && <section><button type="button" className="st-mo" onClick={() => pick(to, typed)}><span>Use “{typed}”</span><em>from {serviceName(to)}</em></button></section>}
        {!only && !tab && !typed && (
          <section>
            <h3><b>{mine.length ? "Add another service" : "Add a service first"}</b></h3>
            {AI_PROVIDERS.filter((p) => !ready.includes(p)).map((p) => (
              <div key={p} className="st-mo-add">
                <span>{serviceName(p)}<small>{p === "ollama" ? "Free models that run on this computer. Install it from ollama.com and start it." : KEY_INFO[p].gives}</small></span>
                {p !== "ollama" && <Do onClick={() => { onAdd(p); onClose(); }}>Add key</Do>}
              </div>
            ))}
          </section>
        )}
      </div>
    </Dialog>
  );
}
