import { fmtPct, priceOf } from "../format";
import { FUNCTIONS, showsSecurity } from "../functions/registry";
import { pct, price } from "../functions/quoteRows";
import { shortTitle } from "../gui/titleText";
import { fail } from "../command/status";
import { closePanel, currentView, focusPanel, splitOrSay, workspace } from "../state/workspace";
import { useStore } from "../state/store";
import { closeDrawer, drawerId, mainPanels, studio, useMainId } from "./state";
import { Icon } from "./icons";
import { gridOf } from "./grids";
import { pageGroup } from "./pages";
import { isChart } from "./route";
import { useLive } from "./useLive";

/** Up / down class of a change. */
export const dir = (v: number | null | undefined): string => ((v ?? 0) > 0 ? "up" : (v ?? 0) < 0 ? "down" : "");

/** `ids`: the panels behind this tab, more than one for a multi-chart layout. `id` is the one it names. */
function Tab({ id, ids, on }: { id: number; ids: number[]; on: boolean }) {
  const v = useStore(workspace, (s) => currentView(s.panels[id]));
  const symbol = showsSecurity(v) ? v.security?.symbol : undefined;
  const q = useLive(symbol ? [symbol] : []).get(symbol ?? "");
  const name = symbol ?? (v.fn === "HELP" ? "Help" : v.fn ? shortTitle(FUNCTIONS.get(v.fn)?.title ?? v.fn) : "New tab");
  // Plain words tell two tabs of one company apart: "TCS.NS" with its price is the chart, "TCS.NS Financials" its page. The code is
  // beside the title of the screen itself, and here in the tooltip.
  const part = symbol && !isChart(v.fn) ? pageGroup(v.fn)?.name ?? shortTitle(FUNCTIONS.get(v.fn!)?.title ?? v.fn!) : undefined;
  const p = q && !q.error && !part ? price(q) : null;
  return (
    <span className={"st-tab" + (on ? " on" : "")} data-panel-tab={id}>
      <button type="button" role="tab" aria-selected={on} className="st-tab-n" title={[symbol, v.fn].filter(Boolean).join(" ") || undefined} onClick={() => focusPanel(id)}>
        <b>{name}</b>
        {part && <span>{part}</span>}
        {symbol && p !== null && <span className={dir(pct(q!))}>{priceOf(symbol)(p)} {fmtPct(pct(q!))}</span>}
        {ids.length > 1 && <span className="st-dim">{ids.length} charts</span>}
      </button>
      <button type="button" className="st-tab-x" aria-label={`Close tab ${part ? `${name} ${part}` : name}`} onClick={() => ids.forEach((x) => closePanel(x))}>
        <Icon name="close" size={18} />
      </button>
    </span>
  );
}

/** The strip at the very top: one tab per main panel (the drawer and the bottom panel are not tabs), then "+" for the new-tab page. */
export function Tabs() {
  const places = useStore(studio, (s) => s);
  const main = useMainId();
  // One entry per tab: a panel, or the charts of a layout together at the place of the first one.
  const order = useStore(workspace, (s) => {
    const all = mainPanels(s, places);
    return all.map((id) => gridOf(s, id)).map((g, i) => (g.length ? (g[0] === all[i] ? g.join("+") : "") : String(all[i]))).filter(Boolean).join(",");
  }).split(",").map((t) => t.split("+").map(Number));
  return (
    <div className="st-tabs" role="tablist" aria-label="Open tabs" data-testid="studio-tabs">
      {order.map((ids) => <Tab key={ids[0]} id={ids.includes(main) ? main : ids[0]} ids={ids} on={ids.includes(main)} />)}
      <button
        type="button"
        className="st-tab-new"
        aria-label="New tab"
        title="New tab"
        onClick={() => {
          if (drawerId() !== null) closeDrawer(); // the new page would open under it
          const id = splitOrSay("v", fail);
          if (id !== null) studio.set((s) => ({ ...s, main: id }));
        }}
      >
        <Icon name="plus" size={20} />
      </button>
    </div>
  );
}
