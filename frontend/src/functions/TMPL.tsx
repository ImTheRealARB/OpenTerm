/**
 * TMPL [NAME]: workspace templates (Long-term investor, Day trader, Macro, India). With a name it applies that template;
 * with none it lists them (J/K move, Enter applies). Replacing a customised workspace asks once: Enter / Y = replace, Esc = keep.
 * The untouched starter layout or a lone HELP panel is replaced without asking.
 */
import { useEffect, useRef, useState } from "react";
import { isReplaceable, TEMPLATES, templateById, templateWorkspace, type Template } from "../gui/templates";
import { registerPanelKeys } from "../keys/panelKeys";
import { useStudio } from "../settings/runtime";
import { applyLayout, workspace } from "../state/workspace";
import type { FunctionProps } from "./registry";
import { listNav } from "./listNav";

/** What stands in a panel of the small picture, in one word. */
const SCREEN: Record<string, string> = {
  DES: "Company", FA: "Financials", GP: "Chart", N: "News", Q: "Quotes", MOV: "Movers", ECO: "Calendar", MACRO: "Economy", WEI: "Indices", FX: "Currencies", CMDTY: "Commodities", KITE: "Kite",
};

/** GUI mode: one layout as a button, with a small picture of its panels. Same two columns as templateWorkspace builds. */
function Card({ t, on, pick }: { t: Template; on: boolean; pick: () => void }) {
  const half = Math.ceil(t.views.length / 2);
  return (
    <button type="button" className={"st-tpl" + (on ? " on" : "")} aria-pressed={on} onClick={pick}>
      <span className="st-tpl-p" aria-hidden="true">
        {[t.views.slice(0, half), t.views.slice(half)].map((col, k) => <span key={k}>{col.map((v, n) => <i key={n}>{SCREEN[v.fn ?? ""] ?? v.fn}</i>)}</span>)}
      </span>
      <b>{t.label}</b>
      <span className="dim">{t.about}</span>
    </button>
  );
}

export default function TMPL({ panelId, args }: FunctionProps) {
  const studio = useStudio();
  const [sel, setSel] = useState(0);
  const [confirm, setConfirm] = useState<Template | null>(null);
  const [unknown, setUnknown] = useState<string | null>(null);
  const state = useRef({ sel, confirm });
  state.current = { sel, confirm };

  const request = (t: Template) => {
    if (isReplaceable(workspace.get())) applyLayout(templateWorkspace(t));
    else setConfirm(t);
  };

  const wanted = args[0];
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!wanted || done.current === wanted) return;
    done.current = wanted;
    const t = templateById(wanted);
    if (!t) setUnknown(wanted.toUpperCase());
    else request(t);
  }, [wanted]);

  useEffect(
    () =>
      registerPanelKeys(panelId, (e) => {
        const { sel: i, confirm: c } = state.current;
        if (c) {
          if (e.key === "Enter" || e.key === "y" || e.key === "Y") {
            applyLayout(templateWorkspace(c));
            return true;
          }
          if (e.key === "Escape" || e.key === "n" || e.key === "N") {
            setConfirm(null);
            return true;
          }
          return true;
        }
        const to = listNav(e.key, i, TEMPLATES.length);
        if (to !== null) {
          setSel(to);
          return true;
        }
        if (e.key === "Enter") {
          request(TEMPLATES[i]);
          return true;
        }
        return false;
      }),
    [panelId],
  );

  return (
    <div className="fn" data-testid="tmpl">
      {!studio && <h2>WORKSPACE TEMPLATES</h2>}
      {unknown && <div className="err">NO TEMPLATE {unknown} · CHOOSE ONE BELOW</div>}
      {confirm && (
        <div className="warn" role="alertdialog" aria-label="Replace current panels?" data-testid="tmpl-confirm">
          {studio ? `Replace what is open now with "${confirm.label}"?` : `REPLACE CURRENT PANELS WITH ${confirm.label.toUpperCase()}? ENTER OR Y = REPLACE · ESC OR N = KEEP`}{" "}
          <button type="button" onClick={() => applyLayout(templateWorkspace(confirm))}>Replace</button>{" "}
          <button type="button" onClick={() => setConfirm(null)}>Keep</button>
        </div>
      )}
      {studio && <div className="st-tpls">{TEMPLATES.map((t, k) => <Card key={t.id} t={t} on={k === sel} pick={() => { setSel(k); request(t); }} />)}</div>}
      {!studio && <table className="t">
        {/* `ch` = one character: marker, name and title take what they need, the last column the rest. */}
        <colgroup>{["3ch", "12ch", "24ch", "34ch", undefined].map((width, i) => <col key={i} style={{ width }} />)}</colgroup>
        <tbody>
          {TEMPLATES.map((t, k) => (
            <tr key={t.id} className={k === sel ? "on" : ""} aria-selected={k === sel} onClick={() => { setSel(k); request(t); }}>
              <td className="acc">{k === sel ? ">" : ""}</td>
              <td className="acc">{t.id}</td>
              <td>{t.label}</td>
              <td className="dim">{t.views.map((v) => v.fn).join(" · ")}</td>
              <td className="dim">{t.about}</td>
            </tr>
          ))}
        </tbody>
      </table>}
      <div className="dim legend">J/K MOVE · ENTER APPLIES · TMPL NAME APPLIES DIRECTLY</div>
    </div>
  );
}
