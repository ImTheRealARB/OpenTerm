import { useStore } from "../state/store";
import { currentView, workspace } from "../state/workspace";
import { run } from "./actions";
import { Apps } from "./Apps";
import { Icon, type IconName } from "./icons";
import { MenuButton } from "./Menu";
import { familyOf } from "./families";
import { closeDrawer, openSide, studio, toggleSide, useDrawerId, type Side } from "./state";

/** Rail buttons that open the side panel: [panel, name, the word under the icon, icon]. */
const PANELS: [Side, string, string, IconName][] = [["watch", "Watchlist and details", "Watchlist", "watchlist"], ["alerts", "Alerts", "Alerts", "alert"], ["objects", "Objects on the chart and data window", "Objects", "objects"]];

/** Rail buttons that open a screen in the drawer: [function, name, the word under the icon, icon]. The most used come first. */
const SCREENS: [string, string, string, IconName][] = [
  ["N TOP", "News", "News", "news"], ["CAL", "Calendar", "Calendar", "calendar"], ["EQS", "Screener: find stocks by rules", "Screener", "radar"], ["PORT", "Portfolio and journal", "Portfolio", "portfolio"],
  ["AI", "Ask AI", "Ask AI", "spark"], ["SCRIPT", "Scripts", "Scripts", "code"],
];

export function RightRail() {
  const side = useStore(studio, (s) => s.side);
  const drawer = useDrawerId();
  const shown = drawer === null ? side : null; // the drawer stands in the place of the side panel
  const open = useStore(workspace, (s) => (drawer === null ? undefined : currentView(s.panels[drawer]).fn));
  // A button stays lit while the drawer shows any screen of its family (Economic calendar -> Calendar).
  const isOpen = (fn: string) => !!open && (open === fn.split(" ")[0] || familyOf(open) === familyOf(fn.split(" ")[0]) && !!familyOf(open));
  // A screen that no button here stands for lights the apps button: it was opened there.
  const elsewhere = !!open && ![...SCREENS.map(([fn]) => fn), "HELP"].some(isOpen);
  const button = (fn: string, name: string, word: string, icon: IconName) => (
    <button key={fn} type="button" className={"st-r" + (isOpen(fn) ? " on" : "")} aria-label={name} aria-pressed={isOpen(fn)} title={name} data-testid={`rail-${fn.split(" ")[0]}`} onClick={() => (isOpen(fn) ? closeDrawer() : run(fn))}>
      <Icon name={icon} size={24} /><span>{word}</span>
    </button>
  );
  return (
    <div className="st-rail" role="toolbar" aria-label="Panels" aria-orientation="vertical" data-testid="studio-rail">
      {PANELS.map(([id, name, word, icon]) => (
        <button key={id} type="button" className={"st-r" + (shown === id ? " on" : "")} aria-label={name} aria-pressed={shown === id} title={name} data-testid={`rail-${id}`} onClick={() => (drawer === null ? toggleSide(id) : openSide(id))}><Icon name={icon} size={24} /><span>{word}</span></button>
      ))}
      <span className="st-hr" />
      {SCREENS.map((s) => button(...s))}
      <MenuButton label="All apps" className={"st-r st-apps" + (elsewhere ? " on" : "")} side="left" testid="rail-all" body={(close) => <Apps close={close} />}><Icon name="grid" size={24} /><span>All apps</span></MenuButton>
      <span className="st-fill" />
      {button("HELP", "Help", "Help", "help")}
    </div>
  );
}
