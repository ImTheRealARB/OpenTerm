import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { MAX_FORMULA_LENGTH, validateFormula } from "../chart/formula";
import { getChartIndicators, onChartIndicators, requestIndicator, requestKey } from "../chart/indicatorBus";
import { findIndicator, resolveParams } from "../chart/library/catalog";
import { fail } from "../command/status";
import { filterIndicators, parseQuery } from "../functions/indFilter";
import { errMessage } from "../net/errText";
import { scriptsApi, type ScriptCard } from "../net/scriptsApi";
import { MAX_SCRIPTS } from "../script/scriptToken";
import { useStore } from "../state/store";
import { currentView, focusPanel, workspace } from "../state/workspace";
import { chartArgs, editChart, run } from "./actions";
import { closeDialog, Dialog } from "./Dialog";
import { Icon } from "./icons";
import { GROUPS, ROWS, type GroupName, type IndicatorRow } from "./indicatorList";
import { mainId, useMainId } from "./state";

type Page = GroupName | "My scripts" | "Formula";

/** Search and switch indicators on the main chart. The window stays open, so several can be added in one go. */
export function IndicatorsDialog() {
  const id = useMainId();
  const v = useStore(workspace, (s) => currentView(s.panels[id]));
  const p = chartArgs(v.fn === "GP" ? v.args : []);
  const onChart = useSyncExternalStore(onChartIndicators, getChartIndicators);
  const [page, setPage] = useState<Page>("All");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null); // the row whose numbers are being set
  const [nums, setNums] = useState<string[]>([]);
  const [formula, setFormula] = useState("");
  const [scripts, setScripts] = useState<ScriptCard[] | { error: string } | null>(null);
  useEffect(() => {
    scriptsApi.list().then((r) => setScripts(r.scripts), (e) => setScripts({ error: errMessage(e) }));
  }, []);

  const parsed = parseQuery(query);
  const rows = useMemo(() => {
    const inPage = ROWS.filter((r) => page === "All" || r.group === page);
    return query.trim() ? (filterIndicators(inPage, query) as IndicatorRow[]) : inPage;
  }, [page, query]);
  /** Numbers typed after the name ("rsi 21") are the indicator's settings. */
  const paramsOf = (r: IndicatorRow, given?: number[]) => {
    const def = findIndicator(r.id);
    return def ? resolveParams(def, given ?? (parsed.params.length ? parsed.params : undefined)) : [];
  };
  const isOn = (r: IndicatorRow, params?: number[]) => (r.builtin ? p.indicators.includes(r.builtin) : onChart.includes(requestKey({ id: r.id, params: paramsOf(r, params) })));
  const toggle = (r: IndicatorRow, params?: number[]) => {
    if (r.builtin) {
      const name = r.builtin;
      return editChart((q) => ({ ...q, indicators: q.indicators.includes(name) ? q.indicators.filter((n) => n !== name) : [...q.indicators, name] }));
    }
    focusPanel(mainId()); // the focused chart answers the request
    if (!requestIndicator({ id: r.id, params: paramsOf(r, params), label: r.name, op: "toggle" })) fail("OPEN A CHART FIRST");
  };
  const check = formula.trim() ? validateFormula(formula) : null;
  const addFormula = () => {
    if (!check?.ok) return;
    focusPanel(mainId());
    if (requestIndicator({ formula: formula.trim(), op: "add" })) setFormula("");
    else fail("OPEN A CHART FIRST");
  };
  const nav = (name: Page) => <button key={name} type="button" aria-current={page === name} onClick={() => setPage(name)}>{name}</button>;

  return (
    <Dialog title="Indicators" testid="indicators-dialog" onClose={closeDialog}>
      <div className="st-dlg-q"><Icon name="search" size={24} /><input data-autofocus aria-label="Search indicators" placeholder="Search, e.g. rsi 21" value={query} onChange={(e) => { setQuery(e.target.value); if (page === "My scripts" || page === "Formula") setPage("All"); }} /></div>
      <div className="st-dlg-m">
        <nav className="st-dlg-t" aria-label="Kinds of indicators"><h3>Personal</h3>{nav("My scripts")}{nav("Formula")}<h3>Built-in</h3>{GROUPS.filter((g) => g === "All" || ROWS.some((r) => r.group === g)).map(nav)}</nav>
        <div className="st-dlg-p">
          {page === "Formula" ? (
            <form onSubmit={(e) => { e.preventDefault(); addFormula(); }}>
              <h3>Your own line</h3>
              <input className="st-in" aria-label="Formula" maxLength={MAX_FORMULA_LENGTH} placeholder="close / sma(close, 50)" value={formula} onChange={(e) => setFormula(e.target.value)} />
              <p className={check && !check.ok ? "err" : "st-dim"}>{check && !check.ok ? check.error : "Write a formula with open, high, low, close and volume."}</p>
              <button type="submit" className="st-btn pri" disabled={!check?.ok}>Add to chart</button>
            </form>
          ) : page === "My scripts" ? (
            <>
              {!scripts ? <div className="st-empty">Loading…</div> : "error" in scripts ? <div className="st-empty err">{scripts.error}</div> : !scripts.length ? <div className="st-empty">You have no scripts yet.</div> : scripts.map((s) => {
                const on = p.scripts.some((x) => x.name === s.name);
                return (
                  <button
                    key={s.name} type="button" className={"st-ind" + (on ? " on" : "")} aria-pressed={on} data-ind={s.name}
                    onClick={() => (!on && p.scripts.length >= MAX_SCRIPTS ? void fail(`AT MOST ${MAX_SCRIPTS} SCRIPTS ON ONE CHART`) : editChart((q) => ({ ...q, scripts: on ? q.scripts.filter((x) => x.name !== s.name) : [...q.scripts, { name: s.name, inputs: [] }] })))}
                  >
                    <b>{s.title || s.name}</b><span>{s.name}</span>
                  </button>
                );
              })}
              <button type="button" className="st-btn" onClick={() => { closeDialog(); run("SCRIPT"); }}>Open the script editor</button>
            </>
          ) : (
            <>
              {rows.map((r) => {
                const def = r.builtin ? undefined : findIndicator(r.id);
                const params = paramsOf(r);
                const on = isOn(r);
                return (
                  <div key={r.group + r.id} className="st-ind-w">
                    <button type="button" className={"st-ind" + (on ? " on" : "")} aria-pressed={on} data-ind={r.id} onClick={() => toggle(r)}><b>{r.name}{params.length > 0 && <small> {params.join(", ")}</small>}</b><span>{r.plain}</span></button>
                    {!!def?.params.length && <button type="button" className="st-i" aria-label={`Settings of ${r.name}`} aria-expanded={open === r.id} title="Set its numbers" onClick={() => { setOpen(open === r.id ? null : r.id); setNums(params.map(String)); }}><Icon name="gear" size={22} /></button>}
                    {open === r.id && def && (
                      <form className="st-ind-p" onSubmit={(e) => { e.preventDefault(); toggle(r, nums.map(Number)); }}>
                        {def.params.map((x, i) => <label key={x.name}>{x.name} <input type="number" step="any" min={x.min} max={x.max} required value={nums[i] ?? ""} onChange={(e) => setNums(nums.map((n, j) => (j === i ? e.target.value : n)))} /></label>)}
                        <button type="submit" className="st-btn pri">{isOn(r, nums.map(Number)) ? "Remove" : "Add"}</button>
                      </form>
                    )}
                  </div>
                );
              })}
              {!rows.length && <div className="st-empty">Nothing matches. Try another word.</div>}
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
