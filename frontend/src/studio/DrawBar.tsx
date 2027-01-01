import { useRef, useState, type PointerEvent } from "react";
import { DRAW_BLUE, DRAW_WIDTHS, ICON_PX, type Drawing } from "../chart/drawings";
import type { ChartOverlayProps } from "../chart/guiParts";
import { addDrawingAlert, askNotifyPermission } from "../command/alerts";
import { loadJSON, saveJSON } from "../state/store";
import { drawingMenu, patchDrawing, plainKind, removeDrawing } from "./ChartOverlay";
import { Icon } from "./icons";
import { IconGrid } from "./iconSet";
import { MenuButton } from "./Menu";

/** Line colours to pick from: names for screen readers and tooltips. */
const COLORS: [string, string][] = [
  ["Blue", DRAW_BLUE], ["Teal", "#17a398"], ["Green", "#4caf50"], ["Yellow", "#fdd835"], ["Orange", "#ff9800"], ["Red", "#ff3b52"], ["Pink", "#e91e63"], ["Purple", "#9c27b0"], ["Grey", "#8c8c8c"], ["White", "#ffffff"], ["Black", "#000000"],
];
const DASHES: [string, Drawing["dash"]][] = [["Solid", undefined], ["Dashed", "dashed"], ["Dotted", "dotted"]];
/** The server watches lines that go on after their last point (`LINE_KINDS` and `CHANNEL_KINDS` in smart_alerts.py). */
const canAlert = (d: Drawing) => !d.hidden && ["TREND", "RAY", "XLINE", "HLINE", "PCHAN"].includes(d.kind);
const POS = "openterm.studio.drawBar";

/** The small toolbar of the selected drawing. It can be dragged by its dots and stays where it was put. */
export function DrawBar({ chart, drawing: d }: { chart: ChartOverlayProps; drawing: Drawing }) {
  const [pos, setPos] = useState(() => loadJSON<{ x: number; y: number } | null>(POS, null));
  const bar = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<Drawing>) => patchDrawing(chart, d.id, patch);
  const color = d.color ?? DRAW_BLUE;
  const icon = d.kind === "ICON"; // it has a size and a symbol where a line has a width and a style
  const px = (w: number) => `${icon ? ICON_PX[w - 1] : w}px`;
  const drag = (e: PointerEvent<HTMLSpanElement>) => {
    const el = bar.current!;
    const area = el.offsetParent!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const [dx, dy] = [e.clientX - r.left, e.clientY - r.top];
    let at = { x: r.left - area.left, y: r.top - area.top };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.onpointermove = (m) => {
      at = { x: Math.max(0, Math.min(area.width - r.width, m.clientX - area.left - dx)), y: Math.max(0, Math.min(area.height - r.height, m.clientY - area.top - dy)) };
      setPos(at);
    };
    e.currentTarget.onpointerup = (u) => {
      (u.currentTarget as HTMLElement).onpointermove = null;
      saveJSON(POS, at);
    };
  };
  return (
    <div ref={bar} className="st-db" role="toolbar" aria-label={`${plainKind(d)} toolbar`} data-testid="draw-bar" style={pos ? { left: pos.x, top: pos.y, transform: "none" } : undefined}>
      <span className="st-db-h" onPointerDown={drag} title="Drag to move"><Icon name="drag" size={22} /></span>
      <MenuButton
        label="Line colour" className="st-b"
        body={(close) => (
          <div className="st-cols">
            {COLORS.map(([name, c]) => <button key={c} type="button" role="menuitem" aria-label={name} title={name} className={c === color ? "on" : ""} style={{ background: c }} onClick={() => { close(); set({ color: c }); }} />)}
          </div>
        )}
      >
        <i className="st-sw" style={{ background: color }} />
      </MenuButton>
      <MenuButton label={icon ? "Size" : "Line width"} className="st-b st-txt" dense sections={() => [{ items: DRAW_WIDTHS.map((w) => ({ label: px(w), on: w === (d.width ?? 2), run: () => set({ width: w }) })) }]}>{px(d.width ?? 2)}</MenuButton>
      {!icon && <MenuButton label="Line style" className="st-b st-txt" dense sections={() => [{ items: DASHES.map(([label, dash]) => ({ label, on: dash === d.dash, run: () => set({ dash }) })) }]}>{DASHES.find(([, x]) => x === d.dash)![0]}</MenuButton>}
      {icon ? (
        <MenuButton label="Change the icon" className="st-b" body={(close) => <IconGrid now={d.label ?? ""} onPick={(c) => { close(); set({ label: c }); }} />}><Icon name="smile" /></MenuButton>
      ) : <button type="button" className="st-b" aria-label="Edit text" title="Text or name" onClick={() => chart.rename(d)}><Icon name="text" /></button>}
      {!icon && <button type="button" className="st-b" aria-label="Add alert" disabled={!canAlert(d)} title={canAlert(d) ? "Alert when the price crosses it" : "Only a trend line, ray, extended line, horizontal line or channel can alert: the others end"} onClick={() => { askNotifyPermission(); void addDrawingAlert(chart.symbol, { id: d.id, name: plainKind(d) }); }}><Icon name="alert" /></button>}
      <button type="button" className={"st-b" + (d.locked ? " on" : "")} aria-label="Lock" aria-pressed={!!d.locked} title={d.locked ? "Unlock" : "Lock"} onClick={() => set({ locked: d.locked ? undefined : true })}><Icon name={d.locked ? "lock" : "unlock"} /></button>
      <button type="button" className="st-b" aria-label="Remove" title={d.locked ? "Unlock it first" : "Remove"} disabled={d.locked} onClick={() => removeDrawing(chart, d)}><Icon name="trash" /></button>
      <MenuButton label="More" className="st-b" dense sections={() => drawingMenu(chart, d)}><Icon name="dots" /></MenuButton>
    </div>
  );
}
