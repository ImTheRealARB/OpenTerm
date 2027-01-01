/** Everything about one company, one click away: the tabs over the chart, and what a click on its name does anywhere in this shell. */
import { useEffect, useRef, useState } from "react";
import { execute } from "../command/execute";
import { editWatchlist, watchlistList } from "../command/watchlists";
import { symbolLinks } from "../components/symbolLinks";
import { showsSecurity } from "../functions/registry";
import { openExternal } from "../safeUrl";
import { createStore, useStore } from "../state/store";
import { currentView, focusPanel, navigate, workspace } from "../state/workspace";
import { openDialog } from "./Dialog";
import { Menu, MenuButton, type MenuSection } from "./Menu";
import { partsFor, onPage, PAGE, pageGroup, screenerIn, type PageGroup } from "./pages";
import { isChart } from "./route";
import { mainPanels, pageTab, useMainId } from "./state";

/** Shows the symbol on a chart: the chart tab that is open keeps its range, type and indicators; without one a new chart opens. */
function openChart(symbol: string): void {
  const w = workspace.get();
  const tab = mainPanels(w).find((id) => isChart(currentView(w.panels[id]).fn));
  if (tab === undefined) return void execute(`${symbol} GP`, { keepFn: true });
  const v = currentView(w.panels[tab]);
  if (v.security?.symbol === symbol) return void focusPanel(tab);
  navigate(tab, { ...v, security: { symbol } }, true);
}

/**
 * Shows one screen about a company. The chart goes to the chart's tab and all the rest to the company page's tab, so a list that was
 * clicked stays open and the next click changes the same page.
 */
export function openPart(symbol: string, fn: string): void {
  if (isChart(fn)) return openChart(symbol);
  const id = pageTab();
  if (id === null) return; // no room for another panel: the status line says so
  const p = workspace.get().panels[id];
  const view = { fn, security: { symbol }, args: [] };
  // News and options are a part of the page only when they come after one of its own screens (pages.ts), so a new page starts with the overview.
  if (!onPage([...p.views.slice(0, p.pos + 1).map((v) => v.fn), fn])) navigate(id, { ...view, fn: "DES" }, true);
  navigate(id, view, true);
}

/** The screen of each group that was open last, so coming back to "Financials" shows the same part of it. Shared by the chart's tabs and the page's. */
const lastOf = new Map<string, string>();
export const rememberPart = (fn: string | undefined): void => {
  const g = pageGroup(fn);
  if (g) lastOf.set(g.name, fn!);
};

/** The row of tabs: the chart first, then every group of the company page. The same row stands over the chart and on the page. */
export function CompanyTabs({ symbol, now, open }: { symbol: string; now: PageGroup | "chart" | undefined; open: (fn: string) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false); // some tabs do not fit: a button at the end lists them all
  const parts = partsFor(symbol, now === "chart" ? undefined : now);
  const count = parts.length;
  useEffect(() => {
    const el = row.current!;
    const seen = new ResizeObserver(() => setOver(el.scrollWidth > el.clientWidth + 1));
    seen.observe(el);
    return () => seen.disconnect();
  }, [count]);
  // The open tab is never the one that is cut off (only the row moves, never the page).
  useEffect(() => {
    const el = row.current!;
    const tab = el.querySelector<HTMLElement>("[aria-selected=true]");
    if (!tab) return;
    const left = tab.offsetLeft - el.offsetLeft;
    if (left < el.scrollLeft) el.scrollLeft = left;
    else if (left + tab.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = left + tab.offsetWidth - el.clientWidth;
  }, [now, over]);
  const show = (g: PageGroup) => open(lastOf.get(g.name) ?? g.tabs[0].fn);
  return (
    <div className="st-page-w">
      <div
        ref={row} className="st-page-t" role="tablist" aria-label={`About ${symbol}`} data-testid="company-tabs"
        // The row can be wider than its place: a plain mouse wheel moves it sideways.
        onWheel={(e) => void (e.currentTarget.scrollLeft += e.deltaY)}
      >
        <button type="button" role="tab" aria-selected={now === "chart"} onClick={() => now !== "chart" && open("GP")}>Chart</button>
        {parts.map((g) => <button key={g.name} type="button" role="tab" aria-selected={g === now} onClick={() => show(g)}>{g.name}</button>)}
      </div>
      {over && (
        <MenuButton label={`Everything about ${symbol}`} className="st-page-m" dense caret testid="company-more" sections={() => [{ items: parts.map((g) => ({ label: g.name, on: g === now, run: () => show(g) })) }]}>
          More
        </MenuButton>
      )}
    </div>
  );
}

/** The tabs over the main chart. */
export function ChartTabs() {
  const id = useMainId();
  const symbol = useStore(workspace, (s) => {
    const v = currentView(s.panels[id]);
    return isChart(v.fn) && showsSecurity(v) ? v.security?.symbol : undefined;
  });
  return symbol ? <div className="st-ctabs"><CompanyTabs symbol={symbol} now="chart" open={(fn) => openPart(symbol, fn)} /></div> : null;
}

/** What one can do with a symbol, wherever its name stands. */
export function symbolMenu(symbol: string): MenuSection[] {
  const has = new Set(partsFor(symbol).map((g) => g.name));
  const part = (name: string, fn: string, icon: "company" | "filing" | "news" | "options") => (has.has(name) ? [{ label: name, icon, run: () => openPart(symbol, fn) }] : []);
  const list = watchlistList.get()?.[0]?.name ?? "MAIN";
  const screener = screenerIn(symbol);
  return [
    { title: symbol, items: [{ label: "Chart", icon: "candles", run: () => openPart(symbol, "GP") }, ...part("Overview", PAGE[0].tabs[0].fn, "company"), ...part("Financials", "FA", "filing"), ...part("News", "CN", "news"), ...part("Options", "OMON", "options")] },
    { items: [{ label: `Add to ${list}`, icon: "plus", run: () => void editWatchlist(list, [symbol], []) }, { label: "Set alert…", icon: "alert", run: () => openDialog.set(() => ({ kind: "alert", symbol })) }] },
    ...(screener ? [{ items: [{ label: "Open on Screener.in", icon: "globe" as const, hint: "website", run: () => void openExternal(screener) }] }] : []),
  ];
}

const asked = createStore<{ symbol: string; x: number; y: number } | null>(null);
const close = () => asked.set(() => null);
/** The menu of a name that was right-clicked. Drawn once, by the shell. */
export function SymbolMenu() {
  const at = useStore(asked, (a) => a);
  return at && <Menu at={at} sections={symbolMenu(at.symbol)} onClose={close} dense />;
}

/** Makes the names in tables clickable while this shell is on screen; returns the clean-up. */
export function startLinks(): () => void {
  symbolLinks.set(() => ({ open: (symbol) => openPart(symbol, "DES"), menu: (symbol, x, y) => asked.set(() => ({ symbol, x, y })) }));
  return () => {
    close();
    symbolLinks.set(() => null);
  };
}
