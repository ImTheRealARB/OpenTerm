import { useRef, useState, type ReactNode } from "react";
import { chartLook, CROSS_STYLES, DEFAULT_LOOK, LOOK_BOUNDS, setLook, type ChartLook } from "../chart/look";
import type { GpParsed } from "../functions/gpArgs";
import { displayVersion } from "../settings/runtime";
import { useStore } from "../state/store";
import { editChart, run } from "./actions";
import { Icon, type IconName } from "./icons";
import { Dialog } from "./Dialog";
import { settingsFor } from "./state";

const TABS: [string, IconName][] = [["Symbol", "candles"], ["Status line", "watchlist"], ["Scales and lines", "prange"], ["Canvas", "brush"], ["Alerts", "alert"], ["Events", "calendar"]];
type Flag = { [K in keyof ChartLook]: ChartLook[K] extends boolean ? K : never }[keyof ChartLook];

/** The theme's colour behind an empty ("theme default") field, so its swatch shows what the chart draws. */
const themeColor = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/**
 * The chart's settings window. A change shows on the chart at once. Ok keeps it, Cancel (or Esc) goes back to how the chart was when the
 * window opened. Only settings that do something here are listed: no switch without an effect.
 */
export function ChartSettings({ p }: { p: GpParsed }) {
  const look = useStore(chartLook, (l) => l);
  useStore(displayVersion, (v) => v); // a theme switch changes the swatches of "theme default" colours
  const [tab, setTab] = useState(TABS[0][0]);
  const before = useRef({ look, log: p.log, evt: p.evt }).current;
  const set = (patch: Partial<ChartLook>) => setLook({ ...look, ...patch });
  const close = () => settingsFor.set(() => null);
  const cancel = () => {
    setLook(before.look);
    if (p.log !== before.log || p.evt !== before.evt) editChart((q) => ({ ...q, log: before.log, evt: before.evt }));
    close();
  };

  const check = (label: string, on: boolean, change: (v: boolean) => void, extra?: ReactNode) => (
    <div className="st-set-r"><label><input type="checkbox" checked={on} onChange={(e) => change(e.target.checked)} /> {label}</label>{extra}</div>
  );
  const flag = (label: string, key: Flag, extra?: ReactNode) => check(label, look[key], (v) => set({ [key]: v }), extra);
  const color = (label: string, key: "up" | "down" | "background", token: string) => (
    <span className="st-set-c">
      <input type="color" aria-label={label} title={label} value={look[key] || themeColor(token)} onChange={(e) => set({ [key]: e.target.value })} />
      {look[key] && <button type="button" className="st-link" onClick={() => set({ [key]: "" })}>Theme colour</button>}
    </span>
  );
  const number = (label: string, key: keyof typeof LOOK_BOUNDS, unit: string) => (
    <div className="st-set-r"><label>{label} <input type="number" min={LOOK_BOUNDS[key][0]} max={LOOK_BOUNDS[key][1]} value={look[key]} onChange={(e) => e.target.value !== "" && set({ [key]: Number(e.target.value) })} /></label> <span className="st-dim">{unit}</span></div>
  );

  const pages: Record<string, ReactNode> = {
    Symbol: (
      <>
        <h3>Candles</h3>
        {flag("Body", "body", <>{color("Rising colour", "up", "--chart-up")}{color("Falling colour", "down", "--chart-down")}</>)}
        {flag("Borders", "borders")}
        {flag("Wick", "wick")}
        <h3>Volume</h3>
        {flag("Volume bars", "volume")}
      </>
    ),
    "Status line": (
      <>
        <h3>Instrument</h3>
        {flag("Title", "title")}
        {flag("Chart values", "ohlc")}
        {flag("Bar change values", "change")}
        {flag("Volume", "volumeValue")}
        {flag("Paper Sell and Buy buttons", "trade")}
        <h3>Indicators</h3>
        {flag("Names and values", "studies")}
      </>
    ),
    "Scales and lines": (
      <>
        <h3>Price scale</h3>
        {check("Logarithmic", p.log, (log) => editChart((q) => ({ ...q, log })))}
        {flag("On the left side", "leftScale")}
        {number("Text size", "textSize", "px")}
        <h3>Price labels and lines</h3>
        {flag("Last price label", "lastLabel")}
        {flag("Last price line", "lastLine")}
        {flag("High and low of the loaded range", "highLow")}
      </>
    ),
    Canvas: (
      <>
        <h3>Chart basic styles</h3>
        <div className="st-set-r"><span>Background</span>{color("Background colour", "background", "--bg")}</div>
        {flag("Vertical grid lines", "gridV")}
        {flag("Horizontal grid lines", "gridH")}
        <div className="st-set-r"><label>Cursor lines <select value={look.cross} onChange={(e) => set({ cross: e.target.value as ChartLook["cross"] })}>{CROSS_STYLES.map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}</select></label></div>
        {flag("Watermark", "watermark")}
        <h3>Margins</h3>
        {number("Top", "top", "%")}
        {number("Bottom", "bottom", "%")}
        {number("Right", "right", "bars")}
      </>
    ),
    Alerts: (
      <>
        <h3>Chart line visibility</h3>
        {flag("Lines of active price alerts", "alerts")}
        <div className="st-set-r"><button type="button" className="st-pill" onClick={() => { close(); run("ALRT"); }}>All alerts</button></div>
      </>
    ),
    Events: (
      <>
        <h3>Events</h3>
        {check("Earnings, dividends and splits", p.evt, (evt) => editChart((q) => ({ ...q, evt })))}
      </>
    ),
  };

  return (
    <Dialog title="Settings" label="Chart settings" testid="chart-settings" onClose={cancel}>
        <div className="st-dlg-m">
          <div className="st-dlg-t" role="tablist" aria-orientation="vertical">
            {TABS.map(([name, icon], i) => (
              <button
                key={name} type="button" role="tab" aria-selected={tab === name} tabIndex={tab === name ? 0 : -1} onClick={() => setTab(name)}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                  e.preventDefault();
                  const next = TABS[(i + (e.key === "ArrowDown" ? 1 : TABS.length - 1)) % TABS.length][0];
                  setTab(next);
                  e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
                }}
                data-tab={name}
              >
                <Icon name={icon} /> {name}
              </button>
            ))}
          </div>
          <div className="st-dlg-p" role="tabpanel" aria-label={tab}>{pages[tab]}</div>
        </div>
        <footer>
          <button type="button" className="st-btn" onClick={() => setLook(DEFAULT_LOOK)}>Reset to defaults</button>
          <span className="st-fill" />
          <button type="button" className="st-btn" onClick={cancel}>Cancel</button>
          <button type="button" className="st-btn pri" onClick={close}>Ok</button>
        </footer>
    </Dialog>
  );
}
