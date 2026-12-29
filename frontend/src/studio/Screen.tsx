import { Panel } from "../components/Panel";
import { runItem } from "../components/windowMenuRun";
import { useStore } from "../state/store";
import { currentView, workspace } from "../state/workspace";
import { AskBar, useIdle } from "./AskBar";
import { Icon } from "./icons";
import { onPage } from "./pages";
import { SymbolHead } from "./SymbolHead";

/** Does this panel show a part of a symbol page now? */
export const useOnPage = (id: number): boolean =>
  useStore(workspace, (s) => {
    const p = s.panels[id];
    return !!p && !!currentView(p).security && onPage(p.views.slice(0, p.pos + 1).map((v) => v.fn));
  });

/** What every screen can do, for the headers of this shell (the panel's own button row is hidden there). */
export function ScreenButtons({ id }: { id: number }) {
  return (
    <>
      <button type="button" className="st-i" aria-label="Download as CSV" title="Download the table as CSV (Alt+X)" onClick={() => runItem(id, { kind: "action", action: "exportCsv", label: "EXPORT CSV" })}><Icon name="download" size={24} /></button>
      <button type="button" className="st-i" aria-label="Refresh" title="Load the data again (F5)" onClick={() => runItem(id, { kind: "action", action: "refresh", label: "REFRESH" })}><Icon name="refresh" size={24} /></button>
    </>
  );
}

/** One panel of this shell. A symbol page gets the company's name, price and tabs above it, a screen that can be asked something its form; the panel below stays the same one throughout. */
export function Screen({ id }: { id: number }) {
  const page = useOnPage(id);
  const idle = useIdle(id);
  return (
    <div className={"st-scr" + (page ? " page" : "") + (idle ? " idle" : "")}>
      {page && <SymbolHead id={id} />}
      <AskBar id={id} />
      <Panel id={id} />
    </div>
  );
}
