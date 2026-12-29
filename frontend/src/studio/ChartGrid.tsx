import { memo, type KeyboardEvent, type PointerEvent } from "react";
import { info } from "../command/status";
import { setTabs } from "../gui/tabsState";
import { gridSync, type GridSync } from "../state/gridSync";
import { useStore } from "../state/store";
import { panelOrder, workspace, type Layout } from "../state/workspace";
import { boxes, GRIDS, gridOf, only, placeGrid, setRatio, toLayout } from "./grids";
import { MenuButton, type MenuSection } from "./Menu";
import { Icon } from "./icons";
import { Screen } from "./Screen";
import { useMainId } from "./state";

/** A move of a border or of the focus must not render every chart again. */
const Cell = memo(Screen);

const first = (l: Layout): number => (l.t === "leaf" ? l.id : first(l.a));

function Cells({ node, main }: { node: Layout; main: number }) {
  if (node.t === "leaf") return <div className={"st-cell" + (node.id === main ? " on" : "")}><Cell id={node.id} /></div>;
  const { dir, ratio, a, b } = node;
  const size = (r: number) => workspace.set((s) => ({ ...s, layout: setRatio(s.layout, first(a), first(b), r) }));
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const r = el.parentElement!.getBoundingClientRect();
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (m) => size(dir === "v" ? (m.clientX - r.left) / r.width : (m.clientY - r.top) / r.height);
    el.onpointerup = () => (el.onpointermove = null);
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -0.02, ArrowUp: -0.02, ArrowRight: 0.02, ArrowDown: 0.02 }[e.key];
    if (!step || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation(); // the arrows would also move the chart
    size(ratio + step);
  };
  return (
    <div className={"st-cells " + dir}>
      <div style={{ flex: `0 0 calc(${(ratio * 100).toFixed(3)}% - 2px)` }}><Cells node={a} main={main} /></div>
      <div
        className="st-cut" role="separator" tabIndex={0} aria-label="Size of the charts" aria-orientation={dir === "v" ? "vertical" : "horizontal"}
        aria-valuenow={Math.round(ratio * 100)} aria-valuemin={10} aria-valuemax={90} onPointerDown={drag} onKeyDown={keys}
      />
      <div style={{ flex: "1 1 0" }}><Cells node={b} main={main} /></div>
    </div>
  );
}

/** The charts of a multi-chart layout. The one in use has a border; the toolbars act on it. */
export function ChartGrid({ ids }: { ids: number[] }) {
  const main = useMainId();
  const layout = useStore(workspace, (s) => s.layout);
  return <div className="st-grid" data-testid="chart-grid"><Cells node={only(layout, ids)} main={main} /></div>;
}

const SYNC: [keyof GridSync, string][] = [["symbol", "Symbol"], ["interval", "Candle length"], ["crosshair", "Crosshair"], ["range", "Dates and zoom"]];
const COUNTS = [...new Set(GRIDS.map((g) => g.n))];

/** The button that puts 1 to 8 charts in this tab and says what they share. */
export function GridMenu({ id, chart }: { id: number; chart: boolean }) {
  const count = useStore(workspace, (s) => gridOf(s, id).length || 1);
  const sync = useStore(gridSync, (g) => g);
  const pick = (g: (typeof GRIDS)[number]) => {
    const next = placeGrid(workspace.get(), id, g.shape, g.n);
    if ("over" in next) return info(`NO ROOM: CLOSE ${next.over} TAB${next.over > 1 ? "S" : ""} OR SCREEN${next.over > 1 ? "S" : ""} FIRST (9 PANELS AT MOST)`);
    const gone = panelOrder(workspace.get()).length - panelOrder(next).length;
    setTabs(true); // else every tab would be tiled, not only these charts
    workspace.set(() => next);
    if (gone > 0) info(`${gone} CHART${gone > 1 ? "S" : ""} CLOSED`);
  };
  const sections = (): MenuSection[] => [{
    title: "Same in every chart",
    items: SYNC.map(([k, label]) => ({ label, on: sync[k], hint: sync[k] ? "on" : "off", run: () => gridSync.set((g) => ({ ...g, [k]: !g[k] })) })),
  }];
  return (
    <MenuButton
      label="Layout setup" testid="studio-grid" dense sections={sections}
      body={(close) => (
        <div className="st-grids">
          {COUNTS.map((n) => (
            <div key={n}>
              <b>{n}</b>
              {GRIDS.filter((g) => g.n === n).map((g) => (
                <button key={g.name} type="button" role="menuitem" aria-label={g.name} title={g.name} disabled={!chart} onClick={() => { close(); pick(g); }}>
                  <svg width="28" height="20" aria-hidden="true">
                    {boxes(toLayout(g.shape, Array.from({ length: g.n }, (_, i) => i))).map((r, i) => <rect key={i} x={r.x * 27 + 0.5} y={r.y * 19 + 0.5} width={r.w * 27} height={r.h * 19} />)}
                  </svg>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    >
      <Icon name={count > 1 ? "layout2" : "layout"} />{count > 1 && <span className="st-n">{count}</span>}
    </MenuButton>
  );
}
