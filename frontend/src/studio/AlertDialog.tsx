import { useState } from "react";
import { act, addIndicatorAlert, askNotifyPermission, failureIsRecorded, refreshNewsAlerts } from "../command/alerts";
import { createPriceAlert } from "../command/priceAlert";
import { plainAlert, plainSmart } from "../functions/alertPlain";
import { pct, price as priceOfRow } from "../functions/quoteRows";
import { fmtPct, priceOf } from "../format";
import { newsAlertsApi } from "../net/newsAlertsApi";
import { priceAlertsApi } from "../net/priceAlertsApi";
import type { Alert, NewsAlert, SmartAlert } from "../net/types";
import { closeDialog, Dialog } from "./Dialog";
import { run } from "./actions";
import { useLive } from "./useLive";

const CONDITIONS = [["above", "Price goes above"], ["below", "Price goes below"], ["up", "Rises more than (% in a day)"], ["down", "Falls more than (% in a day)"], ["news", "News mentions a word"], ["rule", "Indicator on daily candles"]] as const;
type Condition = (typeof CONDITIONS)[number][0];

/** Creates a price, daily change, news or indicator alert. It says in one sentence what will happen, and warns when the condition is true already. */
export function AlertDialog({ symbol, price }: { symbol?: string; price?: number }) {
  const [sym, setSym] = useState(symbol ?? "");
  const [cond, setCond] = useState<Condition>("above");
  const [value, setValue] = useState(price === undefined ? "" : String(price));
  const [busy, setBusy] = useState(false);
  const s = sym.trim().toUpperCase();
  // The live price is asked for only for the symbol the window opened with: half-typed names would each cost a request.
  const row = useLive(symbol ? [symbol] : []).get(symbol ?? "");
  const known = row && !row.error && row.q && s === symbol ? row : undefined;
  const now = known ? priceOfRow(known) : null;
  const day = known ? pct(known) : null;
  const n = Number(value.replace(/,/g, ""));
  const news = cond === "news";
  const rule = cond === "rule";
  const text = news || rule; // words or a rule, not a number
  const ok = rule ? s !== "" && value.trim() !== "" : news ? value.trim() !== "" : s !== "" && value.trim() !== "" && n > 0;
  const already = !ok || text ? false : cond === "above" ? now !== null && now > n : cond === "below" ? now !== null && now < n : day !== null && (cond === "up" ? day > n : day < -n);
  const isPct = cond === "up" || cond === "down";
  const sentence = !ok ? "" : rule ? plainSmart({ type: "ind", symbol: s, rule: value.trim().toUpperCase() } as SmartAlert) : news ? plainAlert(null, { word: value.trim(), symbol: s || null } as NewsAlert) : plainAlert({ symbol: s, op: cond === "above" || cond === "up" ? ">" : "<", unit: isPct ? "pct" : "price", value: cond === "down" ? -n : n } as Alert, null);
  const create = async () => {
    if (!ok || busy) return;
    setBusy(true);
    let made: boolean;
    if (cond === "above" || cond === "below") made = await createPriceAlert(s, cond === "above" ? ">" : "<", String(n));
    else if (rule) {
      askNotifyPermission();
      made = await addIndicatorAlert(s, value.trim().toUpperCase());
    } else {
      askNotifyPermission();
      made = news
        ? await act("NEWS ALERT NOT SAVED", () => newsAlertsApi.create({ word: value.trim(), symbol: s || null }), `NEWS ALERT SET: "${value.trim()}"`)
        : await act("ALERT NOT SAVED", () => priceAlertsApi.createAlert({ symbol: s, op: cond === "up" ? ">" : "<", unit: "pct", value: cond === "up" ? n : -n }), `ALERT SET: ${s} ${cond === "up" ? "+" : "-"}${n}%`);
      if (news) await refreshNewsAlerts().catch(failureIsRecorded);
    }
    setBusy(false);
    if (made) closeDialog(); // refused: the window stays, the reason is in the message line
  };
  return (
    <Dialog title={symbol ? `Create alert on ${symbol}` : "Create alert"} label="Create alert" testid="alert-dialog" small onClose={closeDialog}>
      <form className="st-form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <label>Symbol <input value={sym} placeholder={news ? "Empty = all top stories" : ""} data-autofocus={symbol ? undefined : ""} onChange={(e) => setSym(e.target.value)} /></label>
        <label>Condition <select value={cond} onChange={(e) => { const c = e.target.value as Condition; if (c === "news" || c === "rule" || text) setValue(""); setCond(c); }}>{CONDITIONS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label>{rule ? "Rule" : news ? "Word" : isPct ? "Percent" : "Price"} <input value={value} placeholder={rule ? "RSI14<30" : undefined} inputMode={text ? undefined : "decimal"} data-autofocus={symbol ? "" : undefined} onChange={(e) => setValue(e.target.value)} /></label>
        {rule && <p className="st-dim">For example RSI14&lt;30, CLOSE&gt;SMA200 or SMA50&gt;SMA200. Checked on finished daily candles.</p>}
        {now !== null && !text && <p className="st-dim">Now {priceOf(s)(now)}{day !== null && `, ${fmtPct(day)} today`}</p>}
        <p data-testid="alert-says" className={already ? "warn" : ""}>{sentence}{sentence && "."}{already && " This is true already, so it can fire at once."}</p>
        <div>
          <button type="button" className="st-link" onClick={() => { closeDialog(); run("DLVR"); }}>Where alerts are sent</button>
          <span className="st-fill" />
          <button type="button" className="st-btn" onClick={closeDialog}>Cancel</button>
          <button type="submit" className="st-btn pri" disabled={!ok || busy}>Create</button>
        </div>
      </form>
    </Dialog>
  );
}
