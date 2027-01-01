import { useState } from "react";
import { KIND_NAME, type DrawKind } from "../chart/drawings";
import { iconPick, magnet, toggleMagnet } from "../chart/guiParts";
import { useStore } from "../state/store";
import { press, run, startTool } from "./actions";
import { Icon } from "./icons";
import { IconGrid } from "./iconSet";
import { measuring } from "./Measure";
import { MenuButton } from "./Menu";
import { mainId, openSide } from "./state";
import { TOOL_GROUPS, TOOL_ICON } from "./tools";
import { boxZoom, zoomOut } from "./zoom";

/** "TREND LINE" -> "Trend line": the chart's names are capitals, this shell uses sentence case. */
const plain = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** The drawing toolbar. Each group's button starts the tool used last; the narrow arrow beside it lists the group. */
export function LeftTools() {
  const icon = useStore(iconPick, (c) => c);
  const snap = useStore(magnet, (on) => on);
  const boxing = useStore(boxZoom, (id) => id !== null);
  const ruler = useStore(measuring, (id) => id !== null);
  const [last, setLast] = useState<Record<string, DrawKind>>({});
  return (
    <div className="st-left" role="toolbar" aria-label="Drawing tools" aria-orientation="vertical" data-testid="studio-left">
      <button type="button" className="st-t" aria-label="Crosshair" title="Crosshair readout" onClick={() => press("Crosshair", "x")}><Icon name="crosshair" /></button>
      {TOOL_GROUPS.map((g) => {
        const kind = last[g.name] ?? g.sections[0].tools[0];
        return (
          <div key={g.name} className="st-tg">
            <button type="button" className="st-t" aria-label={plain(KIND_NAME[kind])} title={plain(KIND_NAME[kind])} onClick={() => startTool(kind)}><Icon name={TOOL_ICON[kind]} /></button>
            <MenuButton
              label={g.name} className="st-ta" side="right"
              body={kind === "ICON" ? (close) => <IconGrid now={icon} onPick={() => { close(); startTool("ICON"); }} /> : undefined}
              sections={kind === "ICON" ? undefined : () => g.sections.map((s) => ({
                title: s.title,
                items: s.tools.map((k) => ({ label: plain(KIND_NAME[k]), icon: TOOL_ICON[k], on: k === kind, run: () => { setLast((l) => ({ ...l, [g.name]: k })); startTool(k); } })),
              }))}
            >
              <span aria-hidden="true">›</span>
            </MenuButton>
          </div>
        );
      })}
      <span className="st-hr" />
      <button type="button" className={"st-t" + (ruler ? " on" : "")} aria-label="Measure" aria-pressed={ruler} title="Measure: how much the price changed between two dates (or hold Shift and drag on the chart)" onClick={() => measuring.set((id) => (id === null ? mainId() : null))}><Icon name="ruler" /></button>
      <button type="button" className={"st-t" + (snap ? " on" : "")} aria-label="Magnet" aria-pressed={snap} title="Magnet: points of a drawing snap to candle prices (hold Ctrl to turn it round)" onClick={toggleMagnet}><Icon name="magnet" /></button>
      <button type="button" className="st-t" aria-label="Ask AI about this chart" title="Ask AI about this chart" onClick={() => run("AI CHART")}><Icon name="spark" /></button>
      <button type="button" className={"st-t" + (boxing ? " on" : "")} aria-label="Zoom in" aria-pressed={boxing} title="Zoom in to a box you draw (+ zooms in step by step)" onClick={() => boxZoom.set((id) => (id === null ? mainId() : null))}><Icon name="zoomIn" /></button>
      <button type="button" className="st-t" aria-label="Zoom out" title="Zoom out: back to before the last box (-)" onClick={zoomOut}><Icon name="zoomOut" /></button>
      <span className="st-hr" />
      <button type="button" className="st-t" aria-label="Objects" title="Hide, lock, rename or remove drawings and indicators" onClick={() => openSide("objects")}><Icon name="objects" /></button>
    </div>
  );
}
