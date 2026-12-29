import { useEffect, useState } from "react";
import { execute } from "../command/execute";
import { fmtChg, fmtPct, priceOf } from "../format";
import { chg, pct, price } from "../functions/quoteRows";
import { dispatchPanelKey } from "../keys/panelKeys";
import { useStore } from "../state/store";
import { currentView, focusPanel, workspace } from "../state/workspace";
import { keepKeys } from "./actions";
import { openDialog } from "./Dialog";
import { Icon } from "./icons";
import { canPaperTrade } from "./labels";
import { PAGE, pageGroup, type PageGroup } from "./pages";
import { ScreenButtons } from "./ScreenHead";
import { Source } from "./SidePanel";
import { dir } from "./Tabs";
import { openTicket } from "./ticketStore";
import { useLive } from "./useLive";

/** The top of a symbol page: who it is, what it costs now, and the tabs of everything known about it. */
export function SymbolHead({ id }: { id: number }) {
  const v = useStore(workspace, (s) => currentView(s.panels[id]));
  const symbol = v.security!.symbol;
  const row = useLive([symbol]).get(symbol);
  const q = row && !row.error ? row.q : undefined;
  const now = pageGroup(v.fn);
  // Coming back to a group shows the screen one left it on.
  const [seen, setSeen] = useState<Record<string, string>>({});
  useEffect(() => {
    if (now && v.fn) setSeen((s) => ({ ...s, [now.name]: v.fn! }));
  }, [now, v.fn]);
  const open = (fn: string) => {
    focusPanel(id); // the command runs in this page, also when the page is in the drawer
    execute(`${symbol} ${fn}`, { keepFn: true });
  };
  const tab = (g: PageGroup) => (
    <button key={g.name} type="button" role="tab" aria-selected={g === now} onClick={() => open(seen[g.name] ?? g.tabs[0].fn)}>{g.name}</button>
  );
  return (
    <header className="st-page" data-testid="symbol-head" onKeyDown={keepKeys}>
      <div className="st-page-h">
        <div className="st-page-n">
          <h1>{q?.name ?? symbol}</h1>
          <span className="st-chip">{symbol}</span>{q?.exchange && <span className="st-chip">{q.exchange}</span>}{v.fn && <i className="st-code">{v.fn}</i>}
        </div>
        <span className="st-fill" />
        {v.fn === "DES" && <button type="button" className="st-i" aria-label="Save as PDF" title="Save this page as a PDF" onClick={() => dispatchPanelKey(id, new KeyboardEvent("keydown", { key: "p" }))}><Icon name="filing" size={22} /></button>}
        <ScreenButtons id={id} />
        {canPaperTrade(symbol, q?.currency) && <button type="button" className="st-pill" onClick={() => openTicket({ symbol })}>Paper trade</button>}
        <button type="button" className="st-pill" onClick={() => openDialog.set(() => ({ kind: "alert", symbol }))}>Set alert</button>
        <button type="button" className="st-btn pri" onClick={() => open("GP")}>See the chart</button>
      </div>
      {row && q && (
        <div className="st-page-p">
          <b>{priceOf(symbol)(price(row))}</b> <small>{q.currency}</small> <span className={dir(chg(row))}>{fmtChg(chg(row), price(row), symbol)} {fmtPct(pct(row))}</span>
        </div>
      )}
      <div className="st-src">{row ? <Source row={row} /> : "Loading…"}</div>
      <div className="st-page-t" role="tablist" aria-label={`About ${symbol}`}>{PAGE.map(tab)}</div>
      {now && now.tabs.length > 1 && (
        <div className="st-sub" role="group" aria-label={now.name}>
          {now.tabs.map((t) => <button key={t.fn} type="button" aria-pressed={t.fn === v.fn} onClick={() => open(t.fn)}>{t.label}</button>)}
        </div>
      )}
    </header>
  );
}
