import type { ReactNode } from "react";
import { FUNCTIONS } from "../functions/registry";
import { shortTitle } from "../gui/titleText";
import { runItem } from "../components/windowMenuRun";
import { useStore } from "../state/store";
import { currentView, workspace } from "../state/workspace";
import { run } from "./actions";
import { familyOf, tabOf } from "./families";
import { Icon } from "./icons";
import { useMainId } from "./state";

/** Screens without data: there is nothing to download or to load again. */
const NO_DATA = new Set(["HELP", "SETTINGS", "SHORTCUTS", "AI", "FUNC"]);

/** What every screen can do, for the headers of this shell (the panel's own button row is hidden there). */
export function ScreenButtons({ id }: { id: number }) {
  return (
    <>
      <button type="button" className="st-i" aria-label="Download as CSV" title="Download the table as CSV (Alt+X)" onClick={() => runItem(id, { kind: "action", action: "exportCsv", label: "EXPORT CSV" })}><Icon name="download" size={22} /></button>
      <button type="button" className="st-i" aria-label="Refresh" title="Load the data again (F5)" onClick={() => runItem(id, { kind: "action", action: "refresh", label: "REFRESH" })}><Icon name="refresh" size={22} /></button>
    </>
  );
}

/** The name a screen goes by here: its app's name, else its own. */
export const screenName = (fn: string | undefined): string => familyOf(fn)?.name ?? (fn ? shortTitle(FUNCTIONS.get(fn)?.title ?? fn) : "");

/**
 * The head of every screen that is not a chart or a company page: its app, its code, its buttons, and the app's other screens as tabs.
 * The same head stands in a tab and in the drawer (which adds its own buttons as `children` and "back" as `lead`), so a screen looks the same in both.
 */
export function ScreenHead({ id, lead, children }: { id: number; lead?: ReactNode; children?: ReactNode }) {
  const v = useStore(workspace, (s) => currentView(s.panels[id]));
  const main = useMainId();
  const symbol = useStore(workspace, (s) => currentView(s.panels[main]).security?.symbol);
  const family = familyOf(v.fn);
  const tab = family && tabOf(family, v.fn, v.args, v.security?.symbol);
  const title = screenName(v.fn);
  return (
    <>
      <header className="st-dh">
        {lead}
        <b>{title}</b>
        {v.fn && v.fn !== title.toUpperCase() && <i className="st-code">{v.fn}</i>}
        <span className="st-fill" />
        {!NO_DATA.has(v.fn ?? "") && <ScreenButtons id={id} />}
        {children}
      </header>
      {family && !family.onePage && (
        <div className="st-fam" role="tablist" aria-label={family.name}>
          {family.tabs.map((t) => (
            <button key={t.label} type="button" role="tab" aria-selected={t === tab} disabled={t.needsSymbol && !symbol} title={t.needsSymbol && !symbol ? "Open a chart of a company first" : undefined} onClick={() => run(t.run)}>{t.label}</button>
          ))}
        </div>
      )}
    </>
  );
}
