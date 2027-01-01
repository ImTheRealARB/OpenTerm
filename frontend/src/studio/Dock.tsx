import { useRef } from "react";
import { Panel } from "../components/Panel";
import { showsSecurity } from "../functions/registry";
import { useStore } from "../state/store";
import { currentView, workspace } from "../state/workspace";
import { keepKeys, run } from "./actions";
import { Icon } from "./icons";
import { usePlainText } from "./plainText";
import { closeDock, DOCK_HEIGHT, dockToTab, mainId, setDockHeight, showDock, studio } from "./state";
import { openTicket } from "./ticketStore";

/** The screens of the bottom panel: [function, name]. */
export const DOCK_TABS: [string, string][] = [["BT", "Strategy tester"], ["ORD", "Paper trading"]];

/** Opens one of them. The tester starts with the chart's symbol, because that is what one wants to test. */
export function openDock(fn: string): void {
  const v = currentView(workspace.get().panels[mainId()]);
  const symbol = showsSecurity(v) ? v.security?.symbol : undefined;
  showDock(fn, () => run(fn === "BT" && symbol ? `${symbol} BT` : fn));
}

/** The bottom panel: the strategy tester and the paper account, under the chart. Drag its top edge (or use the arrow keys) to size it. */
export function Dock({ id }: { id: number }) {
  const height = useStore(studio, (s) => s.dockHeight);
  const fn = useStore(workspace, (s) => currentView(s.panels[id]).fn);
  const box = useRef<HTMLElement>(null);
  usePlainText(box, true);
  return (
    <section ref={box} className="st-dock" aria-label="Bottom panel" data-testid="studio-dock" style={{ height }}>
      <div
        className="st-rzh" role="separator" aria-orientation="horizontal" aria-label="Panel height" tabIndex={0}
        aria-valuenow={height} aria-valuemin={DOCK_HEIGHT.min} aria-valuemax={DOCK_HEIGHT.max}
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.stopPropagation(); // the arrows would also move the table below
          setDockHeight(height + (e.key === "ArrowUp" ? 20 : -20));
        }}
        onPointerDown={(e) => {
          const [y, el] = [e.clientY, e.currentTarget];
          el.setPointerCapture(e.pointerId);
          el.onpointermove = (m) => setDockHeight(height + y - m.clientY);
          el.onpointerup = () => (el.onpointermove = null);
        }}
      />
      <header className="st-dk" onKeyDown={keepKeys}>
        <div className="st-dk-t" role="tablist" aria-label="Bottom panel">
          {DOCK_TABS.map(([code, name]) => <button key={code} type="button" role="tab" aria-selected={fn === code} onClick={() => openDock(code)}>{name}</button>)}
        </div>
        <span className="st-fill" />
        {fn === "BT" && (
          <>
            <button type="button" className="st-pill" onClick={() => run("BT")}>New test</button>
            <button type="button" className="st-pill" onClick={() => run("BT RUNS")}>Earlier runs</button>
            <button type="button" className="st-pill" onClick={() => run("BT EDIT")}>Write a strategy</button>
            <button type="button" className="st-pill" title="Load your own daily prices from a CSV file" onClick={() => run("IMPORT")}>My own data</button>
          </>
        )}
        {fn === "ORD" && <button type="button" className="st-pill" onClick={() => openTicket({})}>New order</button>}
        <button type="button" className="st-i" aria-label="Open as a tab" title="Open as a tab" onClick={dockToTab}><Icon name="tab" size={24} /></button>
        <button type="button" className="st-i" aria-label="Close the bottom panel" title="Close (Alt+W)" data-testid="dock-close" onClick={closeDock}><Icon name="close" size={24} /></button>
      </header>
      <Panel key={id} id={id} />
    </section>
  );
}
