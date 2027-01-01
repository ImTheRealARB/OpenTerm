import "./studio.css"; // with this chunk, so the other two shells never download it
import { useEffect, useLayoutEffect, useState, type ComponentType, type ReactNode } from "react";
import { Message } from "../components/TopBar";
import { Node } from "../components/Workspace";
import { useTabsOn } from "../gui/tabsState";
import { displayVersion } from "../settings/runtime";
import { useStore } from "../state/store";
import { currentView, focusPanel, historyStep, removeLeaf, workspace, type Layout } from "../state/workspace";
import { chartOverlay, guiViews } from "../chart/guiParts";
import type { FunctionProps } from "../functions/registry";
import { BottomBar } from "./BottomBar";
import { ChartOverlay } from "./ChartOverlay";
import { ChartGrid } from "./ChartGrid";
import { Dock } from "./Dock";
import { gridOf } from "./grids";
import { Icon } from "./icons";
import { AlertDialog } from "./AlertDialog";
import { IndicatorsDialog } from "./LazyIndicators";
import { Search } from "./Search";
import { LeftTools } from "./LeftTools";
import { NewTab } from "./NewTab";
import { RightRail } from "./RightRail";
import { isChart } from "./route";
import { Screen, useOnPage } from "./Screen";
import { ScreenHead, screenName } from "./ScreenHead";
import { ChartTabs, startLinks, SymbolMenu } from "./company";
import { Tips } from "./Tips";
import { ScreenerBar } from "./ScreenerBar";
import { SidePanel } from "./SidePanel";
import { openDialog } from "./Dialog";
import { SymbolChart } from "./SymbolChart";
import { closeDrawer, drawerToTab, mainId, startStudio, studio, useDockId, useDrawerId, useMainId } from "./state";
import { Tabs } from "./Tabs";
import { Tester } from "./Tester";
import { tour } from "./tour";
import { TopTools } from "./TopTools";
import { Trade } from "./Trade";

/** A part that loads when it is first shown. Not React.lazy: see FunctionHost in components/Panel.tsx (React holds a revealed Suspense back). */
function later<P extends object>(load: () => Promise<{ default: ComponentType<P> }>): (props: P) => ReactNode {
  let Ready: ComponentType<P> | undefined;
  return function Later(props: P) {
    const [, loaded] = useState(!!Ready);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (!Ready) load().then((m) => { Ready = m.default; loaded(true); }, () => setFailed(true));
    }, []);
    if (Ready) return <Ready {...props} />;
    return failed ? <div className="err">This page did not load. Close it and open it again.</div> : null;
  };
}
// The settings and the help are long and seldom open.
const Tour = later(() => import("./help/Tour"));
const Settings = later(() => import("./prefs"));
const pages = {
  settings: Settings,
  keys: ({ args }: FunctionProps) => <Settings key={args.join()} part="keys" want={args[0]} />,
  logins: ({ args }: FunctionProps) => <Settings key={args.join()} part="logins" login={args[0]?.toUpperCase() === "LOGIN"} />,
  help: later(() => import("./help")),
};

// Fill the slots of the other screens as this chunk loads, before any of them renders in this shell.
chartOverlay.set(() => ChartOverlay);
guiViews.set(() => ({ trade: Trade, tester: Tester, screener: ScreenerBar, symbolChart: SymbolChart, ...pages }));

/** The main area: one tab at full size, or every main panel side by side. The drawer's and the bottom panel's panels are never drawn here. */
function Main() {
  const id = useMainId();
  const aside = [useDrawerId(), useDockId()];
  const layout = useStore(workspace, (s) => s.layout);
  const maximized = useStore(workspace, (s) => s.maximized);
  const empty = useStore(workspace, (s) => !currentView(s.panels[id]).fn);
  const page = useOnPage(id);
  // The chart has the toolbars and a company page its own head; every other screen gets the common one.
  const headed = useStore(workspace, (s) => !isChart(currentView(s.panels[id]).fn)) && !page;
  const tabs = useTabsOn();
  const grid = useStore(workspace, (s) => gridOf(s, id).join(","));
  if (tabs && grid && maximized === null) return <ChartGrid ids={grid.split(",").map(Number)} />;
  if (tabs && empty) return <NewTab key={id} />;
  if (tabs || maximized === id) return <Screen key={id} id={id} head={headed ? <ScreenHead id={id} /> : !page && <ChartTabs />} />;
  return <Node node={aside.reduce<Layout>((l, x) => (x === null ? l : (removeLeaf(l, x) ?? l)), layout)} />;
}

/** Any screen that is not the chart, beside it. The chart gets narrower instead of being covered: its newest prices are at its right edge. */
function Drawer({ id }: { id: number }) {
  const fn = useStore(workspace, (s) => currentView(s.panels[id]).fn);
  // Only to a screen: a new panel starts with an empty view, and "back" to that showed a dead page.
  const back = useStore(workspace, (s) => !!s.panels[id].views[s.panels[id].pos - 1]?.fn);
  // The keyboard's Back (Alt+Left) can still get there: then there is nothing left to show, so the drawer closes.
  useEffect(() => {
    if (!fn) closeDrawer();
  }, [fn]);
  const page = useOnPage(id);
  const main = useMainId();
  // The chart next to it shows this company's price already.
  const same = useStore(workspace, (s) => currentView(s.panels[id]).security?.symbol === currentView(s.panels[main]).security?.symbol);
  const lead = back && <button type="button" className="st-i" aria-label="Back" title="Back to the screen before" onClick={() => { focusPanel(id); historyStep(-1); }}><Icon name="arrowLeft" size={22} /></button>;
  const ends = (
    <>
      <button type="button" className="st-i" aria-label="Open as a tab" title="Open as a tab" onClick={drawerToTab}><Icon name="tab" size={22} /></button>
      <button type="button" className="st-i" aria-label="Close" title="Close (Alt+W)" data-testid="drawer-close" onClick={closeDrawer}><Icon name="close" size={22} /></button>
    </>
  );
  // A company page has a head of its own (SymbolHead), so only the drawer's buttons stand above it.
  const head = page ? <header className="st-dh">{lead}<b>{screenName(fn)}</b><span className="st-fill" />{ends}</header> : <ScreenHead id={id} lead={lead}>{ends}</ScreenHead>;
  return (
    <section className={"st-drawer" + (same ? " same" : "")} aria-label={screenName(fn)} data-testid="studio-drawer">
      <Screen key={id} id={id} head={head} />
    </section>
  );
}

/** The chart-first shell: toolbars around one chart, a side panel, and a drawer for every other screen. Spec: docs/specs/GUI_CHART_FIRST.md (local). */
export function Studio({ children }: { children?: ReactNode }) {
  useLayoutEffect(startStudio, []);
  useLayoutEffect(startLinks, []);
  // Grids and charts cache their colours; this shell's arrive with its own stylesheet, so tell them once it is here.
  useEffect(() => displayVersion.set((v) => v + 1), []);
  const side = useStore(studio, (s) => s.side);
  const drawer = useDrawerId();
  const dock = useDockId();
  const id = useMainId();
  const dialog = useStore(openDialog, (d) => d);
  const touring = useStore(tour, (t) => t !== null);
  const drawing = useStore(workspace, (s) => currentView(s.panels[id]).fn === "GP");
  return (
    <div className={"st" + (side ? " has-side" : "") + (drawing ? " has-left" : "") + (drawer !== null ? " has-drawer" : "")} data-testid="studio">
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
      <SymbolMenu />
      <Message />
      {touring && <Tour />}
      <Tips />
    </div>
  );
}
