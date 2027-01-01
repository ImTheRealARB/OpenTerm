import { useEffect, useRef, useState } from "react";
import { fmtAlertPrice, roundAlertPrice } from "../chart/alertPrice";
import { typedLength, type BarRead, type ChartOverlayProps } from "../chart/guiParts";
import { chartLook, setLook } from "../chart/look";
import { KIND_NAME, newId, type Drawing } from "../chart/drawings";
import { info } from "../command/status";
import { plainSource } from "../components/plainSource";
import { fmtAge, fmtBig, fmtChg, fmtPct, priceOf } from "../format";
import { intervalToken } from "../functions/gpArgs";
import { dispatchPanelKey } from "../keys/panelKeys";
import { useStore } from "../state/store";
import { focusPanel, workspace } from "../state/workspace";
import { editChart, run } from "./actions";
import { ChartSettings } from "./ChartSettings";
import { openPart } from "./company";
import { partsFor } from "./pages";
import { openDialog } from "./Dialog";
import { DrawBar } from "./DrawBar";
import { Grab } from "./Grab";
import { Icon } from "./icons";
import { canPaperTrade, intervalLabel, sentence } from "./labels";
import { Menu, type MenuSection } from "./Menu";
import { QuickLength } from "./QuickLength";
import { openSide, settingsFor } from "./state";
import { openCharts, tellBar } from "./charts";
import { openTicket } from "./ticketStore";
import { Measure, measuring } from "./Measure";
import { boxZoom } from "./zoom";
import { useLive } from "./useLive";

/** "TREND LINE" -> "Trend line". */
export const plainKind = (d: { kind: Drawing["kind"] }): string => sentence(KIND_NAME[d.kind]);

/** Writes only what differs: an equal text or class still costs the browser a style pass. Changes the text node in place instead of a new one. */
function setText(el: HTMLElement, t: string): void {
  const n = el.firstChild;
  if (n && n === el.lastChild && n.nodeType === Node.TEXT_NODE) { if (n.nodeValue !== t) n.nodeValue = t; } else el.textContent = t;
}
const setClass = (el: HTMLElement, c: string): void => void (el.className !== c && (el.className = c));

/** The legend at the top left of the chart. Its numbers are written straight into the page as the pointer moves (no React render per bar). */
function Legend(props: ChartOverlayProps) {
  const { symbol, p, studies, onBar } = props;
  const look = useStore(chartLook, (l) => l);
  const [open, setOpen] = useState(true);
  const live = useLive([symbol]).get(symbol);
  const q = live?.q;
  const vals = useRef<HTMLSpanElement>(null);
  const vol = useRef<HTMLSpanElement>(null);
  const rows = useRef(new Map<string, HTMLSpanElement>());
  const lastBar = useRef<BarRead | null>(null);
  const write = (b: BarRead) => {
    lastBar.current = b;
    const px = priceOf(symbol);
    const tone = b.brick ? (b.brick.up ? "up" : "down") : b.chg > 0 ? "up" : b.chg < 0 ? "down" : "";
    if (vals.current) {
      const parts: (string | false)[] = b.brick ? [b.brick.text] : [look.ohlc && `O${px(b.o)}  H${px(b.h)}  L${px(b.l)}  C${px(b.c)}`, look.change && Number.isFinite(b.chg) && `${fmtChg(b.chg, b.c, symbol)} (${fmtPct(b.pct)})`, b.event.trim()];
      setText(vals.current, parts.filter(Boolean).join("  "));
      setClass(vals.current, "st-lg-v " + tone);
      if (vals.current.title !== b.date) vals.current.title = b.date;
    }
    if (vol.current) {
      setText(vol.current, Number.isFinite(b.v) ? fmtBig(b.v) : "");
      setClass(vol.current, tone);
    }
    for (const [key, el] of rows.current) {
      const known = (b.studies[key] ?? []).filter((x) => x.v !== null);
      // An indicator has no value on the first bars (a 50-day average needs 50 days): a dash says so.
      // The same number of values as before (nearly always): only the figures change, no element is built.
      if (!known.length) { if (el.textContent !== "–") el.textContent = "–"; continue; }
      if (el.childElementCount !== known.length) el.replaceChildren(...known.map(() => document.createElement("span")));
      known.forEach((x, i) => {
        const at = el.children[i] as HTMLElement;
        setText(at, px(x.v!));
        if (at.dataset.c !== x.color) at.style.color = at.dataset.c = x.color;
      });
    }
  };
  // Every render hands the chart the newest `write` (it closes over the look) and repeats the last bar for rows that just appeared.
  useEffect(() => {
    onBar.current = (b) => {
      write(b);
      tellBar(props.panelId, b);
    };
    if (lastBar.current) write(lastBar.current);
  });
  const interval = props.interval ?? (p.interval ? intervalToken(p.interval) : "");
  return (
    <div className="st-lg" data-testid="chart-legend">
      <div className="st-lg-1">
        {look.title && (
          <>
            {partsFor(symbol).some((g) => g.name === "Overview") ? <button type="button" className="st-lg-c" title={`About ${q?.name ?? symbol}`} onClick={() => openPart(symbol, "DES")}>{q?.name ?? symbol}</button> : <b>{q?.name ?? symbol}</b>}
            <span>{[interval && intervalLabel(interval).replace(/^D$/, "1D"), q?.exchange].filter(Boolean).map((x) => " · " + x)}</span>
          </>
        )}
        {props.source && props.asOf !== undefined && (
          <span className={"st-chip" + (props.stale ? " warn" : props.live ? " up" : "")} title={`Prices from ${plainSource(props.source)}, ${fmtAge(Math.max(0, Date.now() / 1000 - props.asOf))} old when loaded`}>
            {props.stale ? "Old data" : props.live ? "Live" : props.source === "local" ? "Your own data" : plainSource(props.source)}
          </span>
        )}
        {p.replay && <span className="st-chip warn">Replay</span>}
        {props.loading && <span className="st-chip">Loading…</span>}
        <span ref={vals} />
      </div>
      {/* No price on the two: the sources here have no bid and ask, so both would repeat the last price that the legend shows already. */}
      {look.trade && !p.replay && live && !live.error && canPaperTrade(symbol, q?.currency) && (
        <div className="st-lg-b" data-testid="paper-boxes">
          <button type="button" className="sell" title={`Sell ${symbol} with simulated money`} onClick={() => openTicket({ symbol, side: "sell" })}>Sell</button>
          <button type="button" className="buy" title={`Buy ${symbol} with simulated money`} onClick={() => openTicket({ symbol, side: "buy" })}>Buy</button>
          <span>paper money</span>
        </div>
      )}
      {open && look.volume && look.volumeValue && props.asOf !== undefined && !p.compare.length && <div className="st-lg-r"><span>Vol</span> <span ref={vol} /></div>}
      {open && look.studies && studies.map((s) => (
        <div key={s.key} className={"st-lg-r" + (s.hidden ? " off" : "")} data-study={s.key}>
          <span>{s.label}</span>
          {!s.hidden && <span className="st-lg-n" ref={(el) => void (el ? rows.current.set(s.key, el) : rows.current.delete(s.key))} />}
          <button type="button" aria-label={`${s.hidden ? "Show" : "Hide"} ${s.label}`} title={s.hidden ? "Show" : "Hide"} onClick={() => props.hideStudy(s.key)}><Icon name={s.hidden ? "eyeOff" : "eye"} size={20} /></button>
          <button type="button" aria-label={`Remove ${s.label}`} title="Remove" onClick={() => props.removeStudies([s.key])}><Icon name="close" size={20} /></button>
        </div>
      ))}
      {studies.length > 0 && (
        <button type="button" className={"st-lg-t" + (open ? " open" : "")} aria-expanded={open} aria-label={open ? "Hide the indicator list" : "Show the indicator list"} onClick={() => setOpen(!open)}>
          <Icon name="caret" size={18} />{!open && studies.length}
        </button>
      )}
      {props.fallback && <div className="st-lg-from">{props.fallback.text}{props.fallback.login && <button type="button" onClick={() => run("KITE LOGIN")}>Log in</button>}</div>}
      <div className="st-lg-note">{props.notices}</div>
    </div>
  );
}

type Spot = { x: number; y: number; price: number | null; drawing: string | null; onScale: boolean };

function chartMenu(props: ChartOverlayProps, spot: Spot): MenuSection[] {
  const { symbol, p, studies, drawings, panelId } = props;
  const look = chartLook.get();
  const settings = { label: "Settings…", icon: "gear" as const, run: () => settingsFor.set(() => panelId) };
  if (spot.onScale)
    return [
      { items: [{ label: "Follow the candles", on: props.place.auto, run: () => props.chart.current?.autoPrice(!props.place.auto) }, { label: "Logarithmic", on: p.log, run: () => editChart((q) => ({ ...q, log: !q.log })) }] },
      { title: "Labels and lines", items: [{ label: "Last price label", on: look.lastLabel, run: () => setLook({ ...look, lastLabel: !look.lastLabel }) }, { label: "Last price line", on: look.lastLine, run: () => setLook({ ...look, lastLine: !look.lastLine }) }, { label: "High and low", on: look.highLow, run: () => setLook({ ...look, highLow: !look.highLow }) }] },
      { items: [settings] },
    ];
  const d = drawings.find((x) => x.id === spot.drawing);
  if (d) return drawingMenu(props, d);
  const at = spot.price === null ? null : priceOf(symbol)(spot.price);
  const alertPx = spot.price === null ? null : roundAlertPrice(spot.price); // alerts round their price: the menu names the one that will be set
  const free = drawings.filter((x) => !x.locked);
  return [
    { items: [{ label: "Reset chart view", icon: "fit", run: () => props.chart.current?.fit() }] },
    ...(at === null ? [] : [{
      items: [
        { label: `Copy price ${at}`, icon: "copy" as const, run: () => void navigator.clipboard.writeText(at.replace(/,/g, "")).then(() => info(`COPIED ${at}`), () => info("THE BROWSER DID NOT ALLOW COPYING")) },
        ...(alertPx === null ? [] : [{ label: `Add alert on ${symbol} at ${fmtAlertPrice(alertPx)}`, icon: "alert" as const, run: () => props.alertAt(alertPx) }]),
        { label: "Paper trade…", icon: "portfolio" as const, hint: "simulated", run: () => openTicket({ symbol, type: "limit", price: at.replace(/,/g, "") }) },
      ],
    }]),
    { items: [{ label: "Object tree", icon: "objects", run: () => openSide("objects") }, { label: "Indicators…", icon: "indicators", run: () => openDialog.set(() => ({ kind: "indicators" })) }] },
    ...(studies.length || free.length ? [{
      items: [
        ...(studies.length ? [{ label: `Remove ${studies.length} indicator${studies.length > 1 ? "s" : ""}`, icon: "trash" as const, run: () => props.removeStudies(studies.map((s) => s.key)) }] : []),
        ...(free.length ? [{ label: `Remove ${free.length} drawing${free.length > 1 ? "s" : ""}`, icon: "trash" as const, hint: free.length < drawings.length ? "locked ones stay" : undefined, run: () => props.saveDrawings(drawings.filter((x) => x.locked)) }] : []),
      ],
    }] : []),
    { items: [settings] },
  ];
}

/** Changes one drawing. A field set to undefined is taken out, because the server refuses fields it does not know the value of. */
export function patchDrawing(props: ChartOverlayProps, id: string, patch: Partial<Drawing>): void {
  props.saveDrawings(props.drawings.map((d) => (d.id === id ? (Object.fromEntries(Object.entries({ ...d, ...patch }).filter(([, v]) => v !== undefined)) as unknown as Drawing) : d)));
}

export function removeDrawing(props: ChartOverlayProps, d: Drawing): void {
  props.saveDrawings(props.drawings.filter((x) => x.id !== d.id));
  props.select(null);
}

/** The menu of one drawing: right-click on it, or the three dots of its toolbar. */
export function drawingMenu(props: ChartOverlayProps, d: Drawing): MenuSection[] {
  const copy = () => {
    const id = newId(props.drawings);
    // The copy sits 1% lower, so it does not hide under the original.
    props.saveDrawings([...props.drawings, { ...d, id, locked: undefined, pts: d.pts.map((x) => ({ t: x.t, p: x.p * 0.99 })) }].map((x) => JSON.parse(JSON.stringify(x)) as Drawing));
    props.select(id);
  };
  return [
    {
      title: d.label && d.kind !== "LONG" && d.kind !== "SHORT" ? d.label : plainKind(d),
      items: [
        { label: d.kind === "BRUSH" ? "Draw it again" : "Move points", icon: "move", disabled: d.locked, run: () => { props.select(d.id); setTimeout(() => dispatchPanelKey(props.panelId, new KeyboardEvent("keydown", { key: "e" })), 0); } },
        { label: "Make a copy", icon: "copy", run: copy },
        ...(d.kind === "ICON" ? [] : [{ label: d.kind === "TEXT" || d.kind === "NOTE" ? "Edit text…" : d.kind === "LONG" || d.kind === "SHORT" ? "Account and risk…" : "Rename…", icon: "text" as const, run: () => props.rename(d) }]),
      ],
    },
    { items: [{ label: d.locked ? "Unlock" : "Lock", icon: d.locked ? "unlock" : "lock", run: () => patchDrawing(props, d.id, { locked: d.locked ? undefined : true }) }, { label: "Hide", icon: "eyeOff", hint: "show it in the object tree", run: () => { patchDrawing(props, d.id, { hidden: true }); props.select(null); } }] },
    { items: [{ label: "Remove", icon: "trash", hint: "D", disabled: d.locked, run: () => removeDrawing(props, d) }] },
  ];
}

/** Everything the GUI shell draws on top of a chart. GP renders it through the slot in chart/guiParts.ts. */
export function ChartOverlay(props: ChartOverlayProps) {
  const root = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<Spot | null>(null);
  const closeMenu = useRef(() => setMenu(null)).current;
  const settings = useStore(settingsFor, (id) => id === props.panelId);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const host = root.current!.parentElement!; // GP's own box: the chart and this overlay
    const openAt = (x: number, y: number) => {
      const { chart, panelId, select } = latest.current;
      const hit = chart.current?.pick(x, y);
      if (!hit) return;
      focusPanel(panelId);
      if (hit.drawing) select(hit.drawing);
      setMenu({ x, y, ...hit });
    };
    const onMenu = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, .st-menu, .st-dlg")) return;
      e.preventDefault();
      openAt(e.clientX, e.clientY);
    };
    // The keyboard's own way to a context menu: the menu key or Shift+F10, for the focused chart.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return;
      if (workspace.get().focus !== latest.current.panelId || (e.target as HTMLElement).closest?.("input, textarea, .st-menu, .st-dlg")) return;
      e.preventDefault();
      const r = host.getBoundingClientRect();
      openAt(r.left + r.width / 2, r.top + r.height / 2);
    };
    host.addEventListener("contextmenu", onMenu);
    window.addEventListener("keydown", onKey);
    return () => {
      host.removeEventListener("contextmenu", onMenu);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  useEffect(() => () => settingsFor.set((id) => (id === props.panelId ? null : id)), [props.panelId]);

  // The object tree and data window (the side panel) show and change this chart through these props.
  useEffect(() => openCharts.set((m) => new Map(m).set(props.panelId, props)));
  useEffect(() => () => openCharts.set((m) => { const n = new Map(m); n.delete(props.panelId); return n; }), [props.panelId]);

  const { placing, armed, selected } = props;
  const typed = useStore(typedLength, (t) => (t?.panelId === props.panelId ? t.text : null));
  const boxing = useStore(boxZoom, (id) => id === props.panelId);
  useEffect(() => () => boxZoom.set((id) => (id === props.panelId ? null : id)), [props.panelId]);
  const ruler = useStore(measuring, (id) => id === props.panelId);
  const brush = placing?.kind === "BRUSH";
  const tip = boxing ? "Draw a box around what you want to see"
    : ruler ? "Press at one date and pull to another to see the change"
    : armed ? "Click the chart at the price for the alert"
      : !placing ? null
        : brush ? "Brush: hold the mouse button and draw"
          : placing.kind === "ICON" ? "Icon: click where it goes"
            : placing.kind === "PATH" ? "Path: click each corner, double-click the last one"
            : `${plainKind(placing)}: click point ${placing.done + 1}/${placing.need}`;
  return (
    <div ref={root} className="st-ov">
      {(boxing || brush) && <Grab chart={props} tool={boxing ? "zoom" : "brush"} />}
      <Measure chart={props} />
      <Legend {...props} />
      {tip && <div className="st-tip" data-testid={boxing ? "zoom-tip" : ruler ? "measure-tip" : placing ? "gp-draw-mode" : "chart-armed"}>{tip} · <kbd>Esc</kbd> {brush ? "ends" : "cancels"}</div>}
      {selected && !placing && <DrawBar key={selected.id} chart={props} drawing={selected} />}
      {typed !== null && <QuickLength chart={props} first={typed} />}
      {props.place.away && <button type="button" className="st-end" aria-label="Go to the newest candle" title="Go to the newest candle" onClick={() => props.chart.current?.toEnd()}><Icon name="toEnd" size={22} /></button>}
      <button type="button" className="st-gear" aria-label="Chart settings" title="Chart settings" onClick={() => settingsFor.set(() => props.panelId)}><Icon name="gear" size={22} /></button>
      {menu && <Menu at={menu} sections={chartMenu(props, menu)} onClose={closeMenu} dense />}
      {settings && <ChartSettings p={props.p} />}
    </div>
  );
}
