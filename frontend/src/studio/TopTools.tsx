import { CHART_TYPE_LABELS, CHART_TYPES, type ChartType } from "../chart/chartTypes";
import { saveLayout } from "../command/layouts";
import type { Dir } from "../chart/undo";
import { openCharts } from "./charts";
import { GridMenu } from "./ChartGrid";
import { INTERVAL_CHOICES, intervalToken, withInterval } from "../functions/gpArgs";
import { showsSecurity } from "../functions/registry";
import { setShell, settingsStore, updateSettings } from "../settings/runtime";
import { useStore } from "../state/store";
import { currentView, historyStep, replaceView, workspace } from "../state/workspace";
import { chartArgs, editChart, openSearch, run } from "./actions";
import { openDialog } from "./Dialog";
import { Icon, type IconName } from "./icons";
import { MenuButton, type MenuSection } from "./Menu";
import { intervalLabel, TYPE_GROUPS } from "./labels";
import { isChart } from "./route";
import { settingsFor, useMainId } from "./state";
import { openTicket } from "./ticketStore";

const typeIcon = (t: ChartType): IconName => (t === "LINE" || t === "STEP" ? "trend" : t === "AREA" || t === "BASELINE" ? "curve" : t === "COLUMNS" || t === "HIGHLOW" ? "indicators" : "candles");

function mainMenu(light: boolean, chartId: number | null): MenuSection[] {
  return [
    { items: [{ label: "Home", icon: "news", run: () => run("HOME") }, { label: "Help", icon: "help", run: () => run("HELP") }] },
    {
      items: [
        { label: "Quick search", icon: "search", hint: "Ctrl + K", run: () => openSearch() },
        ...(chartId === null ? [] : [{ label: "Chart settings", icon: "candles" as const, run: () => settingsFor.set(() => chartId) }]),
        { label: "App settings", icon: "options", run: () => run("SETTINGS") },
        { label: "Light theme", on: light, icon: "spark", run: () => updateSettings((s) => ({ ...s, theme: light ? "amber" : "light" })) },
        { label: "Keyboard shortcuts", icon: "code", hint: "?", run: () => run("SHORTCUTS") },
        { label: "API keys", icon: "portfolio", run: () => run("APIKEYS") },
        { label: "Data sources", icon: "objects", run: () => run("SOURCES") },
      ],
    },
    { items: [{ label: "Terminal mode", icon: "panel", hint: "Alt + G", run: () => setShell("terminal") }, { label: "Keyboard only mode", icon: "watchlist", run: () => setShell("keyboard") }] },
  ];
}

/** The toolbar over the chart. The chart's own buttons are there only while the main tab shows a chart. */
export function TopTools() {
  const id = useMainId();
  const v = useStore(workspace, (s) => currentView(s.panels[id]));
  const steps = useStore(workspace, (s) => `${s.panels[id].pos}/${s.panels[id].views.length}`).split("/").map(Number);
  const layoutName = useStore(workspace, (s) => s.name);
  const light = useStore(settingsStore, (s) => s.theme === "light");
  const defaults = useStore(settingsStore, (s) => s.chart);
  const chart = v.fn === "GP" ? chartArgs(v.args) : null;
  const interval = chart?.interval ? intervalToken(chart.interval) : "";
  const symbol = showsSecurity(v) ? v.security?.symbol : undefined;
  // How many steps can be undone and redone; -1 = no chart here, then the two arrows walk the tab's history instead.
  const undo = useStore(openCharts, (m) => m.get(id)?.steps.undo ?? -1);
  const redo = useStore(openCharts, (m) => m.get(id)?.steps.redo ?? -1);
  const step = (dir: Dir) => openCharts.get().get(id)?.step(dir);
  return (
    <div className="st-top" role="toolbar" aria-label="Chart toolbar" data-testid="studio-top">
      <MenuButton label="Main menu" className="st-b st-ham" testid="studio-main-menu" sections={() => mainMenu(light, chart ? id : null)}><Icon name="menu" /></MenuButton>
      <div className="st-top-main">
        <button type="button" className="st-sym" data-testid="studio-symbol" title="Search a symbol or any screen (just start typing)" onClick={() => openSearch()}>
          <Icon name="search" size={20} />
          <b>{symbol ?? "Search"}</b>
        </button>
        {symbol && chart && (
          <button type="button" className="st-b" aria-label="Compare symbols" title="Compare or add a symbol" onClick={() => openSearch(`${symbol} GP VS `)}><Icon name="plusCircle" /></button>
        )}
        {chart && (
          <>
            <span className="st-sep" />
            <MenuButton
              label="Chart interval" className="st-b st-txt" testid="studio-interval" dense
              sections={() => [{ title: "Candle length", items: INTERVAL_CHOICES.map(([label, token]) => ({ label, on: token === interval, run: () => replaceView(id, (x) => ({ ...x, args: withInterval(x.args, token, defaults) })) })) }]}
            >
              {interval ? intervalLabel(interval) : "Auto"}
            </MenuButton>
            <span className="st-sep" />
            <MenuButton
              label="Chart type" testid="studio-type"
              sections={() => TYPE_GROUPS.map((g) => ({ items: g.filter((t) => CHART_TYPES.includes(t)).map((t) => ({ label: CHART_TYPE_LABELS[t], icon: typeIcon(t), on: chart.type === t, run: () => editChart((p) => ({ ...p, type: t })) })) }))}
            >
              <Icon name={typeIcon(chart.type)} />
            </MenuButton>
            <span className="st-sep" />
            <button type="button" className="st-b st-lab" title="Indicators and formulas" onClick={() => openDialog.set(() => ({ kind: "indicators" }))}><Icon name="indicators" /><span>Indicators</span></button>
            <span className="st-sep" />
            <button type="button" className="st-b st-lab" title="Create an alert (right-click the chart to set one at a price)" onClick={() => openDialog.set(() => ({ kind: "alert", symbol }))}><Icon name="alert" /><span>Alert</span></button>
            <button type="button" className={"st-b st-lab" + (chart.replay ? " on" : "")} aria-pressed={!!chart.replay} title="Replay the chart bar by bar" onClick={() => editChart((p) => ({ ...p, replay: p.replay ? undefined : { start: null } }))}><Icon name="replay" /><span>Replay</span></button>
          </>
        )}
        <span className="st-sep" />
        {undo >= 0 ? (
          <>
            <button type="button" className="st-b" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!undo} onClick={() => step("undo")}><Icon name="back" /></button>
            <button type="button" className="st-b" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!redo} onClick={() => step("redo")}><Icon name="forward" /></button>
          </>
        ) : (
          <>
        <button type="button" className="st-b" aria-label="Back" title="Back to the previous view of this tab" disabled={steps[0] <= 0} onClick={() => historyStep(-1)}><Icon name="back" /></button>
        <button type="button" className="st-b" aria-label="Forward" title="Forward" disabled={steps[0] >= steps[1] - 1} onClick={() => historyStep(1)}><Icon name="forward" /></button>
          </>
        )}
        <span className="st-fill" />
        <GridMenu id={id} chart={!!chart} />
        <MenuButton
          label="Manage layouts" className="st-b st-txt"
          sections={() => [
            { items: [{ label: "Save layout", hint: "Ctrl + S", run: () => (layoutName ? void saveLayout(layoutName) : openSearch("LAYOUT SAVE ")) }, { label: "Save as…", run: () => openSearch("LAYOUT SAVE ") }] },
            { items: [{ label: "Open layout…", hint: "Ctrl + O", run: () => openSearch("LAYOUT LOAD ") }] },
          ]}
        >
          {layoutName ?? "Save"} <Icon name="caret" size={16} />
        </MenuButton>
        <span className="st-sep" />
        <button type="button" className="st-b" aria-label="Take a snapshot" title="Copy a picture of this tab" onClick={() => run("GRAB")}><Icon name="camera" /></button>
        {isChart(v.fn) && symbol && (
          <button type="button" className="st-pill" title="Practice trading with simulated money. OpenTerm never sends a real order." onClick={() => openTicket({ symbol })}>Paper trade</button>
        )}
      </div>
    </div>
  );
}
