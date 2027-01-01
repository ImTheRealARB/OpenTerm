import { useMemo, useState } from "react";
import type { ColumnSet, ScreenerBarProps } from "../chart/guiParts";
import { fmtAge } from "../format";
import { chipForm, chipText, FIELD, fieldsOf, isText, PRESETS, presetOf, termValue, toArgs, toMarket, withTerm, without } from "../functions/eqsEdit";
import { compileFilter, type Clause } from "../functions/eqsFilter";
import { replaceView } from "../state/workspace";
import { keepKeys } from "./actions";
import { Icon } from "./icons";
import { calm } from "./labels";
import { MenuButton } from "./Menu";

const COLS: [ColumnSet, string][] = [["overview", "Overview"], ["ratios", "Ratios"]];
const OPS: [string, string][] = [[">", "above"], [">=", "at least"], ["<", "below"], ["<=", "at most"]];

/** One condition: field, comparison, value. Lists come from the data itself, so only sectors and countries that exist can be picked. */
function FilterForm({ bar, clause, done }: { bar: ScreenerBarProps; clause?: Clause; done: (term: string) => void }) {
  const [form, setForm] = useState(() => (clause ? chipForm(clause) : { field: "MCAP", op: ">", value: "" }));
  const { field, op, value } = form;
  const d = bar.env?.data;
  const list = field === "SECTOR" ? d?.sectors : field === "INDUSTRY" ? d?.industries : field === "COUNTRY" ? d?.countries : undefined;
  const names = useMemo(() => [...(list ?? [])].filter(Boolean).sort(), [list]);
  const text = isText(field);
  const cmp = text ? (op === "!=" ? "!=" : "=") : OPS.some(([o]) => o === op) || op === "=" || op === "!=" ? op : ">";
  const picked = names.find((n) => n.toLowerCase().startsWith(value.replace(/_/g, " ").toLowerCase()) && value) ?? "";
  const term = `${field}${cmp}${list ? termValue(picked) : termValue(value)}`;
  // The same reader the screen uses says whether the condition is one.
  const bad = list ? !picked : !value.trim() || (d ? compileFilter({ ...bar.filter, clauses: [], sort: null, errors: [] }, d).errors.length > 0 : false) || (!text && !/^\$?-?\d*\.?\d+(CR|[KMBT])?%?$/i.test(value.trim()));
  return (
    <form
      className="st-form st-ff" onSubmit={(e) => { e.preventDefault(); if (!bad) done(term); }}
      onKeyDown={(e) => { if (e.key.startsWith("Arrow")) e.stopPropagation(); }} // the menu around the form would move its own cursor
    >
      <label>What <select value={field} onChange={(e) => setForm({ field: e.target.value, op: isText(e.target.value) ? "=" : ">", value: "" })}>{fieldsOf(bar.filter.market).map((f) => <option key={f} value={f}>{FIELD[f]}</option>)}</select></label>
      <label>Is <select value={cmp} onChange={(e) => setForm({ ...form, op: e.target.value })}>{(text ? [["=", field === "NAME" ? "yes" : "one of"], ["!=", field === "NAME" ? "no" : "not"]] : [...OPS, ["=", "exactly"]]).map(([o, name]) => <option key={o} value={o}>{name}</option>)}</select></label>
      <label>Value {list
        ? <select value={picked} onChange={(e) => setForm({ ...form, value: e.target.value })}><option value="">Choose…</option>{names.map((n) => <option key={n}>{n}</option>)}</select>
        : <input value={value} placeholder={text ? "" : "50, 2.5M, 10B"} onChange={(e) => setForm({ ...form, value: e.target.value })} />}</label>
      <div><button type="submit" className="st-btn pri" disabled={bad}>{clause ? "Change" : "Add"}</button></div>
    </form>
  );
}

/** The head of the screener page: ready-made screens, the market, and one chip per condition. Every button only rewrites the filter's text. */
export function ScreenerBar(bar: ScreenerBarProps) {
  const { panelId, filter, env, matches } = bar;
  const set = (args: string[]) => replaceView(panelId, (v) => ({ ...v, args }));
  const preset = presetOf(filter);
  return (
    <div className="st-sc" data-testid="screener-bar" onKeyDown={keepKeys}>
      <div className="st-sc-h">
        <MenuButton label="Ready-made screens" className="st-name" sections={() => [{ items: PRESETS.map((p) => ({ label: p.name, on: p.name === preset, run: () => set(p.args.split(" ").filter(Boolean)) })) }]}>
          <b>{preset ?? "My screen"}</b> <Icon name="caret" size={18} />
        </MenuButton>
        <div className="st-seg" role="group" aria-label="Market">
          {(["US", "IN"] as const).map((m) => <button key={m} type="button" aria-pressed={filter.market === m} onClick={() => set(toMarket(filter, m))}>{m === "US" ? "US" : "India"}</button>)}
        </div>
        <span className="st-src">
          {bar.loading && !env ? "Loading…" : env && <><b>{matches.toLocaleString("en-US")}</b> of {env.data.count.toLocaleString("en-US")} stocks · {calm(env.source ?? "")} · <span className={env.stale ? "warn" : ""}>{env.stale ? "old data, " : ""}{fmtAge(env.age_s).toLowerCase()} ago</span></>}
          {bar.note && ` · ${bar.note}`}
        </span>
      </div>
      <div className="st-chips">
        {filter.clauses.map((c, i) => (
          <span key={i} className="st-fchip" data-term={c.text}>
            <MenuButton label={`Change ${chipText(c)}`} className="st-fchip-n" body={(close) => <FilterForm bar={bar} clause={c} done={(t) => { close(); set(withTerm(filter, t, i)); }} />}>{chipText(c)}</MenuButton>
            <button type="button" aria-label={`Remove ${chipText(c)}`} onClick={() => set(without(filter, i))}><Icon name="close" size={16} /></button>
          </span>
        ))}
        <MenuButton label="Add a filter" className="st-pill" testid="screener-add" body={(close) => <FilterForm bar={bar} done={(t) => { close(); set(withTerm(filter, t)); }} />}>+ Filter</MenuButton>
        {filter.clauses.length > 0 && <button type="button" className="st-link" onClick={() => set(toArgs({ market: filter.market, clauses: [], sort: null }))}>Clear</button>}
      </div>
      <div className="st-sub" role="tablist" aria-label="Columns">
        {COLS.map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={bar.cols === id} onClick={() => bar.onCols(id)}>{name}</button>)}
        <span className="st-fill" /><span className="st-src">Click a name for its page, right-click for more. Click a column title to sort.</span>
      </div>
    </div>
  );
}
