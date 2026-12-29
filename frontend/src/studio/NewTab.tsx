import { useEffect, useState } from "react";
import { history } from "../command/history";
import { layoutList, loadLayout, refreshLayouts } from "../command/layouts";
import { errMessage } from "../net/errText";
import { useStore } from "../state/store";
import { openSearch, run } from "./actions";
import { AppTiles, screenButton } from "./Apps";
import { Icon } from "./icons";

/** What a new, empty tab shows, in the order one needs it: the search, the companies seen last, the saved layouts, then every app. */
export function NewTab() {
  const layouts = useStore(layoutList, (l) => l);
  const [recent] = useState(() => history.recentSecurities().slice(0, 8));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    refreshLayouts().catch((e) => setError(errMessage(e)));
  }, []);
  return (
    <div className="st-new" data-testid="studio-new">
      <div className="st-new-in">
        <button type="button" className="st-find" data-testid="new-search" onClick={() => openSearch()}><Icon name="search" size={24} /><span>Search a company, a screen or a question</span><kbd>Ctrl+K</kbd></button>
        {recent.length > 0 && (
          <section aria-label="Recent companies">
            <div className="st-sec-t">Recent</div>
            <div className="st-recent">{recent.map((s) => <button key={s} type="button" className="st-pill" onClick={() => run(`${s} GP`)}>{s}</button>)}</div>
          </section>
        )}
        {!!layouts?.length && (
          <section aria-label="Saved layouts">
            <div className="st-sec-t">Saved layouts</div>
            <div className="st-lay">
              {layouts.map((l) => (
                <button key={l.name} type="button" onClick={() => void loadLayout(l.name)}>
                  <b>{l.name}</b>
                  <span>{l.panels} {l.panels === 1 ? "tab" : "tabs"} · {new Date(l.updated_at * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        {error && <div className="err">{error}</div>}
        {/* No company is open here, so a screen about one asks for it first. */}
        <AppTiles button={(x) => (x.needsSymbol ? { ...screenButton(x, "", () => openSearch()), disabled: false, title: "Pick a company first" } : screenButton(x, undefined, (y) => run(y.run)))} />
      </div>
    </div>
  );
}
