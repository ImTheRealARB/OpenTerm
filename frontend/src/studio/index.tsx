import "./studio.css"; // with this chunk, so the other two shells never download it
import { useEffect, useLayoutEffect, type ReactNode } from "react";
import { Message } from "../components/TopBar";
import { Node } from "../components/Workspace";
import { FUNCTIONS } from "../functions/registry";
import { useTabsOn } from "../gui/tabsState";
import { shortTitle } from "../gui/titleText";
import { displayVersion } from "../settings/runtime";
import { useStore } from "../state/store";
import { currentView, focusPanel, historyStep, removeLeaf, workspace, type Layout } from "../state/workspace";
import { chartOverlay, guiViews } from "../chart/guiParts";
import { BottomBar } from "./BottomBar";
import { ChartOverlay } from "./ChartOverlay";
import { run } from "./actions";
import { ChartGrid } from "./ChartGrid";
import { Dock } from "./Dock";
import { gridOf } from "./grids";
import { familyOf, tabOf } from "./families";
import { Icon } from "./icons";
import { AlertDialog } from "./AlertDialog";
import { IndicatorsDialog } from "./IndicatorsDialog";
import { Search } from "./Search";
import { LeftTools } from "./LeftTools";
import { NewTab } from "./NewTab";
import { RightRail } from "./RightRail";
import { Screen, ScreenButtons, useOnPage } from "./Screen";
import { ScreenerBar } from "./ScreenerBar";
import { SidePanel } from "./SidePanel";
import { openDialog } from "./Dialog";
import { SymbolChart } from "./SymbolChart";
import { closeDrawer, drawerToTab, mainId, startStudio, studio, useDockId, useDrawerId, useMainId } from "./state";
import { Tabs } from "./Tabs";
import { Tester } from "./Tester";
import { TopTools } from "./TopTools";
import { Trade } from "./Trade";

// Fill the slots of the other screens as this chunk loads, before any of them renders in this shell.
chartOverlay.set(() => ChartOverlay);
guiViews.set(() => ({ trade: Trade, tester: Tester, screener: ScreenerBar, symbolChart: SymbolChart }));

/** The main area: one tab at full size, or every main panel side by side. The drawer's and the bottom panel's panels are never drawn here. */
function Main() {
  const id = useMainId();
  const aside = [useDrawerId(), useDockId()];
  const layout = useStore(workspace, (s) => s.layout);
  const maximized = useStore(workspace, (s) => s.maximized);
  const empty = useStore(workspace, (s) => !currentView(s.panels[id]).fn);
  const tabs = useTabsOn();
  const grid = useStore(workspace, (s) => gridOf(s, id).join(","));
  if (tabs && grid && maximized === null) return <ChartGrid ids={grid.split(",").map(Number)} />;
  if (tabs && empty) return <NewTab key={id} />;
  if (tabs || maximized === id) return <Screen key={id} id={id} />;
  return <Node node={aside.reduce<Layout>((l, x) => (x === null ? l : (removeLeaf(l, x) ?? l)), layout)} />;
}

/** Any screen that is not the chart, over the right half of the window. */
function Drawer({ id }: { id: number }) {
  const v = useStore(workspace, (s) => currentView(s.panels[id]));
  const page = useOnPage(id);
  const back = useStore(workspace, (s) => s.panels[id].pos > 0);
  const family = page ? undefined : familyOf(v.fn);
  const tab = family && tabOf(family, v.fn, v.args);
  const main = useMainId();
  const symbol = useStore(workspace, (s) => currentView(s.panels[main]).security?.symbol);
  // The app's name: the lit tab below says which of its screens this is.
  const title = family?.name ?? (v.fn ? shortTitle(FUNCTIONS.get(v.fn)?.title ?? v.fn) : "");
  return (
    <section className="st-drawer" aria-label={title} data-testid="studio-drawer">
      <header className="st-dh">
        {back && <button type="button" className="st-i" aria-label="Back" title="Back to the screen before" onClick={() => { focusPanel(id); historyStep(-1); }}><Icon name="back" size={24} /></button>}
        <b>{title}</b>
        <i className="st-code">{v.fn}</i>
        <span className="st-fill" />
        {!page && <ScreenButtons id={id} />}
        <button type="button" className="st-i" aria-label="Open as a tab" title="Open as a tab" onClick={drawerToTab}><Icon name="tab" size={24} /></button>
        <button type="button" className="st-i" aria-label="Close" title="Close (Alt+W)" data-testid="drawer-close" onClick={closeDrawer}><Icon name="close" size={24} /></button>
      </header>
      {family && (
        <div className="st-fam" role="tablist" aria-label={family.name}>
          {family.tabs.map((t) => (
            <button key={t.label} type="button" role="tab" aria-selected={t === tab} disabled={t.needsSymbol && !symbol} title={t.needsSymbol && !symbol ? "Open a chart of a company first" : undefined} onClick={() => run(t.run)}>{t.label}</button>
          ))}
        </div>
      )}
      <Screen key={id} id={id} />
    </section>
  );
}

/** The chart-first shell: toolbars around one chart, a side panel, and a drawer for every other screen. Spec: docs/specs/GUI_CHART_FIRST.md (local). */
export function Studio({ children }: { children?: ReactNode }) {
  useLayoutEffect(startStudio, []);
  // Grids and charts cache their colours; this shell's arrive with its own stylesheet, so tell them once it is here.
  useEffect(() => displayVersion.set((v) => v + 1), []);
  const side = useStore(studio, (s) => s.side);
  const drawer = useDrawerId();
  const dock = useDockId();
  const id = useMainId();
  const dialog = useStore(openDialog, (d) => d);
  const drawing = useStore(workspace, (s) => currentView(s.panels[id]).fn === "GP");
  return (
    <div className={"st" + (side ? " has-side" : "") + (drawing ? " has-left" : "")} data-testid="studio">
      <Tabs />
      <TopTools />
      {drawing && <LeftTools />}
      <main className="ws st-main"><Main />{children}</main>
      {side && <SidePanel side={side} />}
      <RightRail />
      <BottomBar />
      {dock !== null && <Dock id={dock} />}
      {drawer !== null && <Drawer id={drawer} />}
      {/* The command line, as a search box: it shows while its input has the focus. Commands always start from the main area. */}
      <div className="st-search" data-testid="studio-search" onFocus={() => focusPanel(mainId())}
        // One Esc closes the box. The command line alone would need two: the first only closes its suggestion list.
        onKeyDownCapture={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          (e.target as HTMLElement).blur();
        }}
      >
        <Search />
      </div>
      {dialog?.kind === "alert" && <AlertDialog key={dialog.symbol} symbol={dialog.symbol} price={dialog.price} />}
      {dialog?.kind === "indicators" && <IndicatorsDialog />}
      <Message />
    </div>
  );
}
