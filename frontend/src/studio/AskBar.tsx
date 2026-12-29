import { useEffect, useId, useState, type FormEvent } from "react";
import { execute } from "../command/execute";
import { portfolioList, refreshPortfolios } from "../command/portfolios";
import { refreshWatchlists, watchlistList } from "../command/watchlists";
import { useStore } from "../state/store";
import { currentView, focusPanel, workspace } from "../state/workspace";
import { keepKeys } from "./actions";
import { askCommand, ASKS, askValues, type Ask, type AskField } from "./asks";

/** Names of the reader's own lists, as an answer is typed: a watchlist is WL:NAME, except for the recorder, which wants the bare name. */
function useOwn(ask: Ask, fn: string): (f: AskField) => [string, string][] {
  const portfolios = useStore(portfolioList, (l) => l);
  const watchlists = useStore(watchlistList, (l) => l);
  const wants = (from: AskField["from"]) => ask.fields.some((f) => f.from === from);
  const [p, w] = [wants("portfolios") && !portfolios, wants("watchlists") && !watchlists];
  useEffect(() => {
    // Without the names the field still takes a typed one, so a failure here is not worth a message.
    if (p) refreshPortfolios().catch(() => {});
    if (w) refreshWatchlists().catch(() => {});
  }, [p, w]);
  return (f) =>
    f.from === "portfolios" ? (portfolios ?? []).map((x) => [x.name, x.name]) : f.from === "watchlists" ? (watchlists ?? []).map((x) => [x.name, fn === "OREC" ? x.name : `WL:${x.name}`]) : [];
}

function Form({ id, fn, ask, args }: { id: number; fn: string; ask: Ask; args: readonly string[] }) {
  const [values, setValues] = useState(() => askValues(ask, args));
  const [missing, setMissing] = useState<string | null>(null);
  const own = useOwn(ask, fn);
  const list = useId();
  const show = (v: string[]): boolean => {
    const c = askCommand(fn, ask, v);
    if ("missing" in c) {
      setMissing(c.missing);
      return false;
    }
    setMissing(null);
    focusPanel(id); // the answer belongs in this panel, wherever it stands
    execute(c.run, { keepFn: true });
    return true;
  };
  const set = (i: number, v: string) => values.map((x, n) => (n === i ? v : x));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    show(values);
  };
  // One open field with a few usual answers: those are buttons too, so the commonest question takes one click.
  const only = ask.fields.length === 1 && !ask.fields[0].only ? [...(ask.fields[0].picks ?? []), ...own(ask.fields[0])].slice(0, 8) : [];
  return (
    <form className={"st-ask" + (ask.fields.length === 1 ? " one" : "")} data-testid="studio-ask" onSubmit={submit} onKeyDown={keepKeys}>
      {ask.fields.map((f, i) => {
        const picks = [...(f.picks ?? []), ...own(f)];
        return (
          <label key={f.label} className={f.wide ? "wide" : undefined} data-missing={missing === f.label || undefined}>
            <span>{f.label}</span>
            {f.only ? (
              <select
                value={values[i] || (f.def ?? "")}
                onChange={(e) => {
                  const v = set(i, e.target.value);
                  setValues(v);
                  if (!("missing" in askCommand(fn, ask, v))) show(v);
                }}
              >
                {!f.def && (!f.needed || !values[i]) && <option value="">{f.hint ?? "Choose…"}</option>}
                {picks.map(([name, v]) => <option key={v} value={v}>{name}</option>)}
              </select>
            ) : (
              <>
                <input value={values[i]} placeholder={f.hint} list={picks.length ? `${list}${i}` : undefined} spellCheck={false} autoComplete="off" onChange={(e) => setValues(set(i, e.target.value))} />
                {picks.length > 0 && <datalist id={`${list}${i}`}>{picks.map(([name, v]) => <option key={v} value={v}>{name}</option>)}</datalist>}
              </>
            )}
          </label>
        );
      })}
      {ask.fields.some((f) => !f.only) && <button type="submit" className="st-pill">{ask.go ?? "Show"}</button>}
      {only.map(([name, v]) => <button key={v} type="button" className="st-chip" aria-pressed={v === values[0].toUpperCase()} onClick={() => show([v])}>{name}</button>)}
      {missing && <span className="err" role="alert">{`${missing} is missing.`}</span>}
    </form>
  );
}

/** The form of the screen in this panel, if it has one. */
export function AskBar({ id }: { id: number }) {
  const v = useStore(workspace, (s) => currentView(s.panels[id]));
  const ask = v.fn ? ASKS[v.fn] : undefined;
  // A new view (another tab, an answer, Back) starts the form again from what is on screen.
  return ask ? <Form key={`${v.fn} ${v.args.join(" ")}`} id={id} fn={v.fn!} ask={ask} args={v.args} /> : null;
}

/** True while a screen has nothing to show before its form is filled in. */
export const useIdle = (id: number): boolean => useStore(workspace, (s) => {
  const v = s.panels[id] && currentView(s.panels[id]);
  return !!v?.fn && !!ASKS[v.fn]?.idle && !v.args.length;
});
