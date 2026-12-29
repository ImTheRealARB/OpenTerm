import { useEffect, useState } from "react";
import {
  alerts, alertsError, askNotifyPermission, deleteAlert, deleteNewsAlert, failureIsRecorded, newsAlerts, newsAlertsError, notifyState, rearmAlert, rearmNewsAlert, refreshAlerts,
  refreshNewsAlerts, refreshNotifyState,
} from "../command/alerts";
import { plainAlert } from "../functions/alertPlain";
import { fmtAge, priceOf } from "../format";
import type { Alert, NewsAlert } from "../net/types";
import { useStore } from "../state/store";
import { run } from "./actions";
import { openDialog } from "./Dialog";
import { Icon } from "./icons";

type Row = { key: string; a: Alert | null; n: NewsAlert | null; at: number };
const ago = (t: number) => `${fmtAge(Math.max(0, Date.now() / 1000 - t)).toLowerCase()} ago`;

/** "Alert when AAPL goes above 200" without the first words, which the panel's title already says. */
const what = (r: Row) => plainAlert(r.a, r.n).replace(/^Alert when /, "").replace(/^./, (c) => c.toUpperCase());

/** Price and news alerts: the waiting ones, and the log of those that fired. Indicator and drawing alerts are on the full alert screen. */
export function Alerts({ symbol }: { symbol?: string }) {
  const list = useStore(alerts, (l) => l);
  const news = useStore(newsAlerts, (l) => l);
  const err = [useStore(alertsError, (e) => e), useStore(newsAlertsError, (e) => e)].filter(Boolean).join(" · ");
  const notify = useStore(notifyState, (n) => n);
  const [tab, setTab] = useState<"active" | "triggered">("active");
  const load = () => {
    void refreshAlerts().catch(failureIsRecorded);
    void refreshNewsAlerts().catch(failureIsRecorded);
  };
  useEffect(() => {
    refreshNotifyState();
    load();
  }, []);
  const time = (x: Alert | NewsAlert) => (tab === "active" ? x.created_at : (x.triggered_at ?? x.created_at));
  const rows: Row[] = [
    ...(list ?? []).filter((a) => a.status === tab).map((a) => ({ key: `a${a.id}`, a, n: null, at: time(a) })),
    ...(news ?? []).filter((n) => n.status === tab).map((n) => ({ key: `n${n.id}`, a: null, n, at: time(n) })),
  ].sort((x, y) => y.at - x.at);
  return (
    <section className="st-one" aria-label="Alerts" data-testid="studio-alerts">
      <div className="st-two" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "active"} onClick={() => setTab("active")}>Alerts</button>
        <button type="button" role="tab" aria-selected={tab === "triggered"} onClick={() => setTab("triggered")}>Log</button>
      </div>
      <div className="st-ph">
        <button type="button" className="st-pill" onClick={() => openDialog.set(() => ({ kind: "alert", symbol }))}>New alert</button>
        <span className="st-fill" />
        <button type="button" className="st-i" aria-label="All alerts, with indicator and drawing alerts" title="All alerts, with indicator and drawing alerts" onClick={() => run("ALRT")}><Icon name="tab" size={24} /></button>
      </div>
      {notify === "default" && <div className="st-hintbar">Show a desktop notification when an alert fires? <button type="button" className="st-link" onClick={askNotifyPermission}>Allow</button></div>}
      {err && <div className="st-hintbar err">{err} <button type="button" className="st-link" onClick={load}>Try again</button></div>}
      <div className="st-tree" role="list">
        {rows.map((r) => (
          <div key={r.key} role="listitem" className="st-al" data-alert={r.key}>
            <div>
              <b>{what(r)}</b>
              <span>
                {tab === "active" ? `Created ${ago(r.at)}` : `Fired ${ago(r.at)}`}
                {tab === "triggered" && r.a?.trigger_price != null && ` at ${priceOf(r.a.symbol)(r.a.trigger_price)}`}
                {tab === "triggered" && r.n?.headline && ` · ${r.n.headline}`}
              </span>
            </div>
            {tab === "triggered" && <button type="button" className="st-i" aria-label={`Restart: ${what(r)}`} title="Restart" onClick={() => void (r.a ? rearmAlert(r.a.id) : rearmNewsAlert(r.n!.id))}><Icon name="replay" size={20} /></button>}
            <button type="button" className="st-i" aria-label={`Delete: ${what(r)}`} title="Delete" onClick={() => void (r.a ? deleteAlert(r.a.id) : deleteNewsAlert(r.n!.id))}><Icon name="trash" size={20} /></button>
          </div>
        ))}
      </div>
      {!rows.length && !err && <div className="st-empty">{list === null || news === null ? "Loading…" : tab === "active" ? "No alerts are waiting. Right-click the chart at a price to set one." : "Nothing has fired yet."}</div>}
    </section>
  );
}
