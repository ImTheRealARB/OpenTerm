import { useRef, type ReactNode } from "react";
import { Panel } from "../components/Panel";
import { useStore } from "../state/store";
import { currentView, workspace } from "../state/workspace";
import { AskBar, useIdle } from "./AskBar";
import { onPage } from "./pages";
import { usePlainText } from "./plainText";
import { SymbolHead } from "./SymbolHead";

/** Does this panel show a part of a symbol page now? */
export const useOnPage = (id: number): boolean =>
  useStore(workspace, (s) => {
    const p = s.panels[id];
    return !!p && !!currentView(p).security && onPage(p.views.slice(0, p.pos + 1).map((v) => v.fn));
  });

/** One panel of this shell. A symbol page gets the company's name, price and tabs above it, a screen that can be asked something its form; the panel below stays the same one throughout. `head` is drawn on top. */
export function Screen({ id, head }: { id: number; head?: ReactNode }) {
  const page = useOnPage(id);
  const idle = useIdle(id);
  const box = useRef<HTMLDivElement>(null);
  // The main chart writes its own words, and changes them with every move of the mouse: nothing to do there.
  const chart = useStore(workspace, (s) => { const p = s.panels[id]; const fn = p && currentView(p).fn; return fn === "GP"; });
  usePlainText(box, !chart);
  return (
    <div ref={box} className={"st-scr" + (page ? " page" : "") + (idle ? " idle" : "") + (head ? " head" : "")}>
      {head}
      {page && <SymbolHead id={id} />}
      <AskBar id={id} />
      <Panel id={id} quote={!page} />
    </div>
  );
}
