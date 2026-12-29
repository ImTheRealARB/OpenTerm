import { useState } from "react";
import { act, askNotifyPermission, failureIsRecorded, refreshNewsAlerts } from "../command/alerts";
import { createPriceAlert } from "../command/priceAlert";
import { plainAlert } from "../functions/alertPlain";
import { pct, price as priceOfRow } from "../functions/quoteRows";
import { fmtPct, priceOf } from "../format";
import { newsAlertsApi } from "../net/newsAlertsApi";
import { priceAlertsApi } from "../net/priceAlertsApi";
import type { Alert, NewsAlert } from "../net/types";
import { closeDialog, Dialog } from "./Dialog";
import { run } from "./actions";
import { useLive } from "./useLive";

const CONDITIONS = [["above", "Price goes above"], ["below", "Price goes below"], ["up", "Rises more than (% in a day)"], ["down", "Falls more than (% in a day)"], ["news", "News mentions a word"]] as const;
type Condition = (typeof CONDITIONS)[number][0];

/** Creates a price, daily change or news alert. It says in one sentence what will happen, and warns when the condition is true already. */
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
  const ok = news ? value.trim() !== "" : s !== "" && value.trim() !== "" && n > 0;
  const already = !ok || news ? false : cond === "above" ? now !== null && now > n : cond === "below" ? now !== null && now < n : day !== null && (cond === "up" ? day > n : day < -n);
  const isPct = cond === "up" || cond === "down";
  const sentence = !ok ? "" : news ? plainAlert(null, { word: value.trim(), symbol: s || null } as NewsAlert) : plainAlert({ symbol: s, op: cond === "above" || cond === "up" ? ">" : "<", unit: isPct ? "pct" : "price", value: cond === "down" ? -n : n } as Alert, null);
  const create = async () => {
    if (!ok || busy) return;
    setBusy(true);
    let made: boolean;
    if (cond === "above" || cond === "below") made = await createPriceAlert(s, cond === "above" ? ">" : "<", String(n));
    else {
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
        <label>Condition <select value={cond} onChange={(e) => { const c = e.target.value as Condition; if ((c === "news") !== news) setValue(""); setCond(c); }}>{CONDITIONS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label>{news ? "Word" : isPct ? "Percent" : "Price"} <input value={value} inputMode={news ? undefined : "decimal"} data-autofocus={symbol ? "" : undefined} onChange={(e) => setValue(e.target.value)} /></label>
        {now !== null && !news && <p className="st-dim">Now {priceOf(s)(now)}{day !== null && `, ${fmtPct(day)} today`}</p>}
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
