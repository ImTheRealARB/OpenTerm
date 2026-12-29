import { useEffect, useState } from "react";
import { layoutList, loadLayout, refreshLayouts } from "../command/layouts";
import { errMessage } from "../net/errText";
import { useStore } from "../state/store";
import { openSearch, run } from "./actions";
import { Icon, type IconName } from "./icons";

/** The ten big cards: [command, name, icon]. Any other screen is in the rail's "All screens" or the search box. */
const CARDS: [string, string, IconName][] = [
  ["EQS", "Screener", "radar"], ["SECT", "Sectors", "heatmap"], ["CAL", "Calendars", "calendar"], ["N", "News", "news"], ["PORT", "Portfolios", "portfolio"],
  ["RATES", "Yield curves", "curve"], ["SPY OMON", "Options", "options"], ["WEI", "Markets", "globe"], ["SCRIPT", "Scripts", "code"], ["MAP", "World map", "map"],
];

/** What a new, empty tab shows: saved layouts on top, then the main screens as cards. */
export function NewTab() {
  const layouts = useStore(layoutList, (l) => l);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    refreshLayouts().catch((e) => setError(errMessage(e)));
  }, []);
  const shown = (layouts ?? []).filter((l) => l.name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="st-new" data-testid="studio-new">
      <div className="st-new-in">
        <header>
          <h1>Charts</h1>
          <span className="st-fill" />
          <label className="st-find"><Icon name="search" size={24} /><input aria-label="Search layouts" placeholder="Search" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => !e.ctrlKey && !e.altKey && e.stopPropagation()} /></label>
        </header>
        <div className="st-lay">
          <button type="button" className="st-lay-new" onClick={() => openSearch()}><Icon name="plus" /> <b>Open a chart</b></button>
          {shown.map((l) => (
            <button key={l.name} type="button" className="st-lay-c" onClick={() => void loadLayout(l.name)}>
              <b>{l.name}</b>
              <span>{l.panels} {l.panels === 1 ? "tab" : "tabs"} · {new Date(l.updated_at * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
            </button>
          ))}
        </div>
        {error && <div className="err">{error}</div>}
      </div>
      <div className="st-new-in st-cards">
        {CARDS.map(([cmd, name, icon]) => (
          <button key={cmd} type="button" className="st-card" onClick={() => run(cmd)}>
            <Icon name={icon} />{name}<i className="st-code">{cmd.split(" ").pop()}</i>
          </button>
        ))}
      </div>
    </div>
  );
}
