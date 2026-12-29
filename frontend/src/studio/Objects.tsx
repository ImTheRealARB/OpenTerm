import { useEffect, useState } from "react";
import type { ChartOverlayProps } from "../chart/guiParts";
import { fmtBig, fmtChg, fmtPct, priceOf } from "../format";
import { useStore } from "../state/store";
import { patchDrawing, plainKind, removeDrawing } from "./ChartOverlay";
import { bars, openCharts, watchBars } from "./charts";
import { Icon, type IconName } from "./icons";
import { TOOL_ICON } from "./tools";

function Tree({ c }: { c: ChartOverlayProps }) {
  const act = (label: string, icon: IconName, run: () => void, disabled = false) => <button type="button" className="st-i" aria-label={label} title={label} disabled={disabled} onClick={run}><Icon name={icon} size={20} /></button>;
  return (
    <div className="st-tree" role="list">
      {c.drawings.map((d) => {
        const name = d.label && d.kind !== "LONG" && d.kind !== "SHORT" ? d.label : plainKind(d);
        return (
          <div key={d.id} role="listitem" className={"st-tree-r" + (c.selected?.id === d.id ? " on" : "") + (d.hidden ? " off" : "")} data-object={d.id}>
            <button type="button" className="st-tree-n" title={d.hidden ? "Hidden: show it to select it" : "Select it on the chart"} disabled={d.hidden} onClick={() => c.select(c.selected?.id === d.id ? null : d.id)}><Icon name={TOOL_ICON[d.kind]} size={22} /><span>{name}</span></button>
            {act(`${d.hidden ? "Show" : "Hide"} ${name}`, d.hidden ? "eyeOff" : "eye", () => patchDrawing(c, d.id, { hidden: d.hidden ? undefined : true }))}
            {act(`${d.locked ? "Unlock" : "Lock"} ${name}`, d.locked ? "lock" : "unlock", () => patchDrawing(c, d.id, { locked: d.locked ? undefined : true }))}
            {act(`Remove ${name}`, "trash", () => removeDrawing(c, d), d.locked)}
          </div>
        );
      })}
      <div role="listitem" className="st-tree-r"><span className="st-tree-n"><Icon name="candles" size={22} /><b>{c.symbol}</b></span></div>
      {c.studies.map((s) => (
        <div key={s.key} role="listitem" className={"st-tree-r" + (s.hidden ? " off" : "")} data-object={s.key}>
          <span className="st-tree-n"><Icon name="indicators" size={22} /><span>{s.label}</span></span>
          {act(`${s.hidden ? "Show" : "Hide"} ${s.label}`, s.hidden ? "eyeOff" : "eye", () => c.hideStudy(s.key))}
          {act(`Remove ${s.label}`, "trash", () => c.removeStudies([s.key]))}
        </div>
      ))}
    </div>
  );
}

/** The numbers of the bar under the pointer (or the newest bar), one per line. */
function DataWindow({ c }: { c: ChartOverlayProps }) {
  useEffect(watchBars, []);
  const b = useStore(bars, (m) => m.get(c.panelId));
  if (!b) return <div className="st-empty">Move the pointer over the chart.</div>;
  const px = priceOf(c.symbol);
  const rows: [string, string, string?][] = [["Date", b.date]];
  if (b.brick) rows.push(["Brick", b.brick.text, b.brick.up ? "up" : "down"]);
  else {
    rows.push(["Open", px(b.o)], ["High", px(b.h)], ["Low", px(b.l)], ["Close", px(b.c)]);
    if (Number.isFinite(b.chg)) rows.push(["Change", `${fmtChg(b.chg, b.c, c.symbol)} (${fmtPct(b.pct)})`, b.chg > 0 ? "up" : b.chg < 0 ? "down" : ""]);
    if (Number.isFinite(b.v)) rows.push(["Volume", fmtBig(b.v)]);
    if (b.event.trim()) rows.push(["Event", b.event.trim()]);
  }
  for (const s of c.studies) if (!s.hidden) rows.push([s.label, (b.studies[s.key] ?? []).map((x) => (x.v === null ? "–" : px(x.v))).join("  ") || "–"]);
  return <div className="st-stats st-data">{rows.map(([k, v, tone]) => <div key={k}><span>{k}</span><b className={tone}>{v}</b></div>)}</div>;
}

/** Everything on the chart of the main tab, and its numbers. */
export function Objects({ panelId }: { panelId: number }) {
  const c = useStore(openCharts, (m) => m.get(panelId));
  const [tab, setTab] = useState<"tree" | "data">("tree");
  return (
    <section className="st-one" aria-label="Object tree and data window" data-testid="studio-objects">
      <div className="st-two" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "tree"} onClick={() => setTab("tree")}>Object tree</button>
        <button type="button" role="tab" aria-selected={tab === "data"} onClick={() => setTab("data")}>Data window</button>
      </div>
      {!c ? <div className="st-empty">Open a chart to see what is on it.</div> : tab === "tree" ? <Tree c={c} /> : <DataWindow c={c} />}
    </section>
  );
}
