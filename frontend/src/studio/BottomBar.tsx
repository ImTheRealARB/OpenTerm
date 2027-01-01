import { endOffer, offerTour, startLesson } from "./tour";
import { useEffect, useRef } from "react";
import { DISCLAIMER } from "../config";
import { AlertFlash } from "../components/AlertFlash";
import { alerts, newsAlerts } from "../command/alerts";
import { Icon } from "./icons";
import { link } from "../net/socket";
import { sources } from "../net/sources";
import { useStore } from "../state/store";
import { currentView, focusPanel, workspace } from "../state/workspace";
import { chartArgs, chooseRange, editChart, run } from "./actions";
import { sentence, utcOffset } from "./labels";
import { DOCK_TABS, openDock } from "./Dock";
import { openCharts } from "./charts";
import { closeDock, openSide, useDockId, useMainId } from "./state";

const RANGES: [string, string][] = [["1D", "1D"], ["5D", "5D"], ["1M", "1M"], ["3M", "3M"], ["6M", "6M"], ["YTD", "YTD"], ["1Y", "1Y"], ["5Y", "5Y"], ["MAX", "All"]];

/** Writes its own text once a second, so the clock never re-renders React. */
function Clock() {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const tick = () => {
      const d = new Date();
      if (el.current) el.current.textContent = `${d.toLocaleTimeString("en-GB")} ${utcOffset(d.getTimezoneOffset())}`;
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  return <span ref={el} className="st-clock" />;
}

/** One chip for the health of the data: test data, backend offline, or which sources are down. Opens SOURCES. */
function Health() {
  const status = useStore(link, (l) => l.status);
  const s = useStore(sources, (v) => v);
  const down = s?.providers.filter((p) => p.status === "DOWN").length ?? 0;
  const [cls, text] = s?.fixtures ? ["warn", "Test data"] : status !== "OK" ? ["err", "Backend offline"] : down ? ["warn", `${down} source${down > 1 ? "s" : ""} down`] : ["up", "Data OK"];
  return <button type="button" className={"st-rng " + cls} data-testid="studio-health" title="Data sources" onClick={() => run("SOURCES")}>{text}</button>;
}

/** How many alerts wait, and the one that has just gone off. Nothing at all while there is none. */
function Waiting() {
  const n = useStore(alerts, (l) => l?.filter((a) => a.status === "active").length ?? 0) + useStore(newsAlerts, (l) => l?.filter((a) => a.status === "active").length ?? 0);
  return <><AlertFlash quiet />{n > 0 && <button type="button" className="st-rng" title="Your alerts" onClick={() => openSide("alerts")}>{n} alert{n > 1 ? "s" : ""}</button>}</>;
}

/** The first tour, offered where it covers nothing. It goes away for good once it is taken or refused. */
function Offer() {
  if (!useStore(offerTour, (o) => o)) return null;
  return <span className="st-offer"><button type="button" className="st-rng on" onClick={() => startLesson("tour")}>New here? Take the tour</button><button type="button" className="st-rng" aria-label="No tour, thanks" onClick={endOffer}><Icon name="close" size={14} /></button></span>;
}

export function BottomBar() {
  const id = useMainId();
  const v = useStore(workspace, (s) => currentView(s.panels[id]));
  const dock = useDockId();
  const docked = useStore(workspace, (s) => (dock === null ? undefined : currentView(s.panels[dock]).fn));
  const chart = v.fn === "GP" ? chartArgs(v.args) : null;
  const auto = useStore(openCharts, (m) => m.get(id)?.place.auto ?? true);
  return (
    <div className="st-bottom" data-testid="studio-bottom">
      {chart && RANGES.map(([r, label]) => (
        <button key={r} type="button" className={"st-rng" + (chart.range === r ? " on" : "")} aria-pressed={chart.range === r} onClick={() => { focusPanel(id); chooseRange(id, r); }}>{label}</button>
      ))}
      {chart && <span className="st-sep" />}
      {DOCK_TABS.map(([fn, name]) => <button key={fn} type="button" className={"st-rng st-dkb" + (docked === fn ? " on" : "")} aria-pressed={docked === fn} data-testid={`dock-${fn}`} title={docked === fn ? `Close the ${name.toLowerCase()}` : `${name}, below the chart`} aria-label={name} onClick={() => (docked === fn ? closeDock() : openDock(fn))}><Icon name={fn === "BT" ? "flask" : "ticket"} size={18} /><span>{name}</span></button>)}
      <span className="st-fill" />
      <Offer />
      <Waiting />
      <span className="st-note">{sentence(DISCLAIMER)}</span>
      <Health />
      <Clock />
      {chart && <button type="button" className={"st-rng" + (chart.log ? " on" : "")} aria-pressed={chart.log} title="Logarithmic price scale" onClick={() => editChart((p) => ({ ...p, log: !p.log }))}>Log</button>}
      {chart && <button type="button" className={"st-rng" + (auto ? " on" : "")} aria-pressed={auto} title="The price scale follows the candles. Pull the scale to set it yourself" onClick={() => openCharts.get().get(id)?.chart.current?.autoPrice(!auto)}>Auto</button>}
    </div>
  );
}
