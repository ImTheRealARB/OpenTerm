import { useState } from "react";
import { fmtPct, priceOf } from "../format";
import { cash, type Draft } from "../functions/ordModel";
import { pct, price } from "../functions/quoteRows";
import { useTicket, type Msg } from "../functions/useOrders";
import type { Preview } from "../net/ordersApi";
import { useStore } from "../state/store";
import { keepKeys, run } from "./actions";
import { calm, canPaperTrade } from "./labels";
import { dir } from "./Tabs";
import { accountTab, ticketSeed } from "./ticketStore";
import { useLive } from "./useLive";

const TYPES: [Draft["type"], string][] = [["market", "Market"], ["limit", "Limit"], ["stop", "Stop"]];
const TIFS: [Draft["tif"], string][] = [["day", "Until the market closes"], ["gtc", "Until I cancel it"], ["ioc", "At once, or not at all"]];

/** The order as the server read it (not as it was typed), in one sentence. */
function orderText({ order: o, price: at }: Preview): string {
  const when = o.type === "market" ? "at the market price" : o.type === "limit" ? `at ${cash(o.limit_price)} or better` : `once the price reaches ${cash(o.stop_price)}`;
  return `${o.side === "buy" ? "Buy" : "Sell"} ${o.qty} ${o.symbol} ${when}. Good: ${TIFS.find(([t]) => t === o.tif)?.[1].toLowerCase()}.${at === null ? "" : ` Last price: ${cash(at)}.`}`;
}

/**
 * A new paper order. Two steps, always: "Review order" asks the server, which checks the limits and answers with a one-time token for
 * exactly this order; only then is there a button that sends it. That button is never where "Review order" was, so a double click cannot send.
 */
export function Ticket() {
  const seed = useStore(ticketSeed, (s) => s);
  return <TicketForm key={seed.n} first={seed.draft} />;
}

function TicketForm({ first }: { first: Draft }) {
  const [msg, setMsg] = useState<Msg>(null);
  const { draft: d, change, preview: p, dropPreview, left, busy, review, send } = useTicket(first, setMsg);
  const symbol = d.symbol.trim().toUpperCase();
  // The live price is asked for only for the symbol the ticket opened with: half-typed names would each cost a request.
  const row = useLive(first.symbol ? [first.symbol] : []).get(first.symbol);
  const q = row && !row.error && row.q && symbol === first.symbol ? row : undefined;
  const last = q ? price(q) : null;
  const at = d.type === "market" ? last : Number(d.price) || null;
  const qty = Number(d.qty) || 0;
  const say = (t: string) => (/TOKEN EXPIRED/.test(t) ? "This review is too old to send. Review the order again." : calm(t, symbol));
  const refused = p?.check.checks.filter((c) => !c.ok) ?? [];
  const account = (tab: "Orders" | "Limits") => {
    accountTab.set(() => tab);
    run("ORD");
  };
  return (
    <section className="st-one st-tk" aria-label="New paper order" data-testid="studio-ticket" onKeyDown={keepKeys}>
      <div className="st-ph"><b className="st-tk-n">{symbol || "New order"}</b><span className="st-chip">Paper</span><span className="st-fill" />{last !== null && <span className={dir(pct(q!))}>{priceOf(symbol)(last)} {fmtPct(pct(q!))}</span>}</div>
      <div className="st-tk-s" role="group" aria-label="Side">
        <button type="button" className="sell" aria-pressed={d.side === "sell"} onClick={() => change({ side: "sell" })}>Sell</button>
        <button type="button" className="buy" aria-pressed={d.side === "buy"} onClick={() => change({ side: "buy" })}>Buy</button>
      </div>
      <div className="st-two" role="group" aria-label="Order type">
        {TYPES.map(([t, name]) => <button key={t} type="button" aria-pressed={d.type === t} onClick={() => change({ type: t, ...(t !== "market" && !d.price && last !== null ? { price: last.toFixed(2) } : {}) })}>{name}</button>)}
      </div>
      <form className="st-tk-f" onSubmit={(e) => { e.preventDefault(); if (!p) void review(); }}>
        <label>Symbol <input value={d.symbol} spellCheck={false} onChange={(e) => change({ symbol: e.target.value.toUpperCase() })} /></label>
        {d.type !== "market" && <label>{d.type === "limit" ? "Limit price" : "Stop price"} <input value={d.price} inputMode="decimal" onChange={(e) => change({ price: e.target.value })} /></label>}
        <label>Shares <input value={d.qty} inputMode="decimal" autoFocus={!!d.symbol} onChange={(e) => change({ qty: e.target.value })} /></label>
        <label>Good <select value={d.tif} onChange={(e) => change({ tif: e.target.value as Draft["tif"] })}>{TIFS.map(([t, name]) => <option key={t} value={t}>{name}</option>)}</select></label>
        <div className="st-tk-v"><span>Order value</span><b>{at !== null && qty > 0 ? `about ${cash(at * qty)}` : "–"}</b></div>
        {q && !canPaperTrade(symbol, q.q!.currency) && <p className="warn">The paper account trades US stocks and funds only. It will not accept {symbol}.</p>}
        {!p && <button type="submit" className="st-go" disabled={busy}>{busy ? "Checking…" : "Review order"}</button>}
        {p && <button type="button" className="st-btn" onClick={dropPreview}>Change the order</button>}
      </form>
      {msg && (
        <div className={"st-hintbar " + msg.cls} role="status" data-testid="ticket-msg">
          {say(msg.text)}{" "}
          {msg.cls === "up" && <button type="button" className="st-link" onClick={() => account("Orders")}>See my orders</button>}
          {/KEY REQUIRED/.test(msg.text) && <button type="button" className="st-link" onClick={() => run("APIKEYS")}>Add the key</button>}
        </div>
      )}
      {p && (
        <div className="st-tk-r" data-testid="ticket-review">
          <h3>{p.token ? "Ready to send" : "Your limits refuse this order"}</h3>
          <p>{orderText(p)}</p>
          {(p.token ? p.check.checks : refused).map((c) => <p key={c.name} className={c.ok ? "" : "err"}>{c.ok ? "✓" : "✕"} {say(`${c.name}: ${c.detail}`)}</p>)}
          {p.token
            ? <button type="button" className={"st-go " + d.side} disabled={busy} onClick={() => void send()}>Send paper {d.side} order ({left} s)</button>
            : <button type="button" className="st-btn" onClick={() => account("Limits")}>See my limits</button>}
        </div>
      )}
      <p className="st-tk-x">Simulated money. OpenTerm never sends a real order.</p>
    </section>
  );
}
