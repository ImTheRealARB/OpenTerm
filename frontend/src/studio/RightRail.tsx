import { useStore } from "../state/store";
import { currentView, workspace } from "../state/workspace";
import { run } from "./actions";
import { Apps } from "./Apps";
import { Icon, type IconName } from "./icons";
import { MenuButton } from "./Menu";
import { familyOf } from "./families";
import { closeDrawer, studio, toggleSide, useDrawerId, type Side } from "./state";

/** Rail buttons that open the side panel. */
const PANELS: [Side, string, IconName][] = [["watch", "Watchlist and details", "watchlist"], ["alerts", "Alerts", "alert"], ["objects", "Object tree and data window", "objects"]];

/** Rail buttons that open a screen in the drawer: [function, name, icon]. */
const SCREENS: [string, string, IconName][] = [
  ["AI", "AI research", "spark"], ["EQS", "Stock screener", "radar"], ["SCRIPT", "Scripts", "code"], ["CAL", "Calendar", "calendar"],
  ["PORT", "Portfolio and journal", "portfolio"], ["N TOP", "News", "news"],
];

export function RightRail() {
  const side = useStore(studio, (s) => s.side);
  const drawer = useDrawerId();
  const open = useStore(workspace, (s) => (drawer === null ? undefined : currentView(s.panels[drawer]).fn));
  // A button stays lit while the drawer shows any screen of its family (Economic calendar -> Calendar).
  const isOpen = (fn: string) => !!open && (open === fn.split(" ")[0] || familyOf(open) === familyOf(fn.split(" ")[0]) && !!familyOf(open));
  // A screen that no button here stands for lights the apps button: it was opened there.
  const elsewhere = !!open && ![...SCREENS.map(([fn]) => fn), "HELP"].some(isOpen);
  const button = (fn: string, name: string, icon: IconName) => (
    <button key={fn} type="button" className={"st-r" + (isOpen(fn) ? " on" : "")} aria-label={name} aria-pressed={isOpen(fn)} title={name} data-testid={`rail-${fn.split(" ")[0]}`} onClick={() => (isOpen(fn) ? closeDrawer() : run(fn))}>
      <Icon name={icon} />
    </button>
  );
  return (
    <div className="st-rail" role="toolbar" aria-label="Panels" aria-orientation="vertical" data-testid="studio-rail">
      {PANELS.map(([id, name, icon]) => (
        <button key={id} type="button" className={"st-r" + (side === id ? " on" : "")} aria-label={name} aria-pressed={side === id} title={name} data-testid={`rail-${id}`} onClick={() => toggleSide(id)}><Icon name={icon} /></button>
      ))}
      <span className="st-fill" />
      {SCREENS.map((s) => button(...s))}
      <MenuButton label="All apps" className={"st-r st-apps" + (elsewhere ? " on" : "")} side="left" testid="rail-all" body={(close) => <Apps close={close} />}><Icon name="grid" /></MenuButton>
      <span className="st-hr" />
      {button("HELP", "Help", "help")}
    </div>
  );
}
