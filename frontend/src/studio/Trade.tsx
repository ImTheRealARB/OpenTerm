import { useEffect, useRef, useState, type ReactNode } from "react";
import { ageText, cash, NO_LIVE, parseOrdArgs } from "../functions/ordModel";
import { usePanelRefresh } from "../functions/panelRefresh";
import type { FunctionProps } from "../functions/registry";
import { useOrderBook } from "../functions/useOrders";
import { registerPanelKeys } from "../keys/panelKeys";
import type { Mandate } from "../net/ordersApi";
import { useStore } from "../state/store";
import { useLatest } from "../state/useLatest";
import { keepKeys, run } from "./actions";
import { calm } from "./labels";
import { dir } from "./Tabs";
import { ACCOUNT_TABS, accountTab, openTicket, type AccountTab } from "./ticketStore";

/** A plain table: the account's lists are short, and each row can have a button. */
function Table({ head, rows, empty }: { head: string[]; rows: { key: string; cells: ReactNode[] }[] | null | undefined; empty: string }) {
  if (!rows) return <div className="st-empty">Not loaded.</div>;
  if (!rows.length) return <div className="st-empty">{empty}</div>;
  return (
    <table className="st-tbl">
      <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.key}>{r.cells.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

const LIMITS: [Exclude<keyof Mandate, "symbols">, string][] = [
  ["max_shares", "Shares in one order"], ["max_notional", "Value of one order"], ["max_gross", "Value of all positions"], ["max_trades_per_day", "Orders in one day"],
];

/** The limits every order is checked against, on this computer, before it can be sent. */
function Limits({ mandate, save }: { mandate: Mandate; save: (m: Mandate) => Promise<boolean> }) {
  const [text, setText] = useState(() => ({ symbols: mandate.symbols.join(", "), ...Object.fromEntries(LIMITS.map(([k]) => [k, String(mandate[k])])) }) as Record<string, string>);
  const bad = LIMITS.find(([k]) => text[k].trim() === "" || !(Number(text[k]) >= 0));
  return (
    <form
      className="st-lim"
      onSubmit={(e) => {
        e.preventDefault();
        if (!bad) void save({ symbols: text.symbols.toUpperCase().split(/[\s,]+/).filter(Boolean), ...Object.fromEntries(LIMITS.map(([k]) => [k, Number(text[k])])) } as Mandate);
      }}
    >
      <p>An order that breaks one of these limits is refused. With no symbol listed, every order is.</p>
      <label>Symbols I may trade <input value={text.symbols} placeholder="AAPL, MSFT" spellCheck={false} onChange={(e) => setText({ ...text, symbols: e.target.value })} /></label>
      {LIMITS.map(([k, name]) => <label key={k}>{name} <input value={text[k]} inputMode="decimal" onChange={(e) => setText({ ...text, [k]: e.target.value })} /></label>)}
      <button type="submit" className="st-btn pri" disabled={!!bad}>Save limits</button>
      {bad && <span className="err">{bad[1]}: enter a number, 0 or more.</span>}
    </form>
  );
}

/**
 * The paper account, as the GUI shell shows it (ORD in the other shells is text). Same rules and the same server calls: useOrders.ts.
 * Keys: E new order · M limits · X stop all trading · U allow it again · R reload.
 */
export function Trade({ panelId, args }: FunctionProps) {
  const book = useOrderBook("alpaca-paper");
  const { status, blotter, ledger, msg, now, reload } = book;
  const tab = useStore(accountTab, (t) => t);
  const [portfolio, setPortfolio] = useState("PAPER");
  const latest = useLatest(book);
  usePanelRefresh(panelId, () => void reload());

  // `ORD AAPL BUY 10` typed as a command: the order goes to the ticket, once.
  const typed = args.join(" ");
  const parsed = parseOrdArgs(args);
  const wrong = "error" in parsed ? parsed.error : null;
  const done = useRef("");
  useEffect(() => {
    if (typed && !wrong && done.current !== typed) openTicket(parseOrdArgs(typed.split(" ")) as object);
    done.current = typed;
  }, [typed, wrong]);

  useEffect(
    () =>
      registerPanelKeys(panelId, (e) => {
        const b = latest.current;
        const act = ({ e: () => openTicket({}), m: () => accountTab.set(() => "Limits"), x: b.kill, u: b.unkill, r: b.reload } as Record<string, () => unknown>)[e.key];
        if (!act) return false;
        void act();
        return true;
      }),
    [panelId, latest],
  );

  const row = status?.brokers.find((b) => b.id === "alpaca-paper");
  const a = blotter?.account;
  const count: Partial<Record<AccountTab, number>> = { Positions: blotter?.positions?.length, Orders: blotter?.open_orders?.length, "Fills today": blotter?.fills?.length };
  const problem = book.blotterErr ?? (row && !row.ready ? row.message : null);
  const failed = Object.entries(blotter?.errors ?? {});

  const pages: Record<AccountTab, () => ReactNode> = {
    Positions: () => (
      <Table
        head={["Symbol", "Shares", "Average price", "Last price", "Value", "Profit or loss", ""]} empty="No open positions."
        rows={blotter?.positions?.map((p) => {
          const gain = p.avg_cost === null || p.market_value === null ? null : p.market_value - p.qty * p.avg_cost;
          return {
            key: p.symbol,
            cells: [<b>{p.symbol}</b>, p.qty, cash(p.avg_cost), cash(p.price), cash(p.market_value), <span className={dir(gain)}>{cash(gain)}</span>,
              <button type="button" className="st-link" onClick={() => openTicket({ symbol: p.symbol, side: p.qty > 0 ? "sell" : "buy", qty: String(Math.abs(p.qty)) })}>Close…</button>],
          };
        })}
      />
    ),
    Orders: () => (
      <Table
        head={["Symbol", "Side", "Shares", "Type", "Price", "Good", "Status", ""]} empty="No open orders."
        rows={blotter?.open_orders?.map((o, i) => ({
          key: o.id ?? String(i),
          cells: [<b>{o.symbol}</b>, <span className={o.side === "buy" ? "up" : "down"}>{o.side}</span>, o.filled_qty ? `${o.filled_qty} of ${o.qty}` : o.qty, o.type, cash(o.limit_price ?? o.stop_price), o.tif, o.status.toLowerCase(),
            o.id && <button type="button" className="st-link" onClick={() => void book.cancel(o.id!)}>Cancel</button>],
        }))}
      />
    ),
    "Fills today": () => (
      <>
        <Table
          head={["Symbol", "Side", "Shares", "Price", "Order"]} empty="Nothing has been filled today."
          rows={blotter?.fills?.map((f) => ({ key: f.fill_id, cells: [<b>{f.symbol}</b>, <span className={f.side === "buy" ? "up" : "down"}>{f.side}</span>, f.qty, `${cash(f.price)} ${f.currency}`, f.order_id] }))}
        />
        {!!blotter?.fills?.length && (
          <form className="st-lim row" onSubmit={(e) => { e.preventDefault(); void book.importFills(portfolio.trim()); }}>
            <label>Add these to my portfolio <input value={portfolio} onChange={(e) => setPortfolio(e.target.value.toUpperCase())} /></label>
            <button type="submit" className="st-btn" disabled={!portfolio.trim()}>Add</button>
          </form>
        )}
      </>
    ),
    Log: () => (
      <>
        {ledger && <div className={"st-src" + (ledger.verify.ok ? "" : " err")}>{ledger.verify.ok ? `${ledger.verify.count} entries, none changed since they were written` : `The log was changed at entry ${ledger.verify.broken_at}: ${calm(ledger.verify.reason ?? "")}`}</div>}
        <Table
          head={["When", "What", "Order", "Reason"]} empty="No order events yet."
          rows={ledger?.entries.map((e) => ({ key: String(e.seq), cells: [ageText(e.at, now).toLowerCase(), <span className={e.event === "refused" || e.event === "failed" ? "err" : ""}>{e.event}</span>, e.order?.symbol ? `${e.order.side} ${e.order.qty} ${e.order.symbol}` : "", calm(e.reason ?? "", e.order?.symbol ?? "")] }))}
        />
      </>
    ),
    Limits: () => (status ? <Limits key={JSON.stringify(status.mandate)} mandate={status.mandate} save={book.saveMandate} /> : <div className="st-empty">Loading…</div>),
  };

  return (
    <div className="st-tr" data-testid="studio-trade" onKeyDown={keepKeys}>
      <div className="st-tr-h">
        <div><span>Account</span><b>Alpaca paper{a && ` …${a.id.slice(-4)}`}</b></div>
        <div><span>Equity</span><b>{cash(a?.equity, a?.currency)}</b></div>
        <div><span>Cash</span><b>{cash(a?.cash)}</b></div>
        <div><span>Buying power</span><b>{cash(a?.buying_power)}</b></div>
        {status && <div><span>Orders today</span><b>{status.trades_today} of {status.mandate.max_trades_per_day}</b></div>}
        {blotter && <div><span>As of</span><b>{ageText(blotter.as_of, now).toLowerCase()}</b></div>}
        <span className="st-fill" />
        <span className="st-chip" title="OpenTerm never sends a real order">Simulated money only</span>
        {status && (status.kill.on
          ? <button type="button" className="st-btn" onClick={() => void book.unkill()}>Allow trading again</button>
          : <button type="button" className="st-btn stop" title="Cancels every open order and refuses new ones" onClick={() => void book.kill()}>Stop all trading</button>)}
      </div>
      {wrong && <div className="st-hintbar err">{wrong === NO_LIVE ? "OpenTerm trades with simulated money only. It never sends a real order." : calm(wrong)}</div>}
      {status?.kill.on && <div className="st-hintbar err" data-testid="trade-stopped">Trading is stopped. No order can be sent until you allow it again.</div>}
      {msg && <div className={"st-hintbar " + msg.cls} role="status">{calm(msg.text)}</div>}
      {problem && <div className="st-hintbar warn">{calm(problem)} {/KEY REQUIRED/.test(problem) && <button type="button" className="st-link" onClick={() => run("APIKEYS")}>Add the key</button>}</div>}
      {failed.map(([k, v]) => <div key={k} className="st-hintbar err">{calm(`${k}: ${v}`)}</div>)}
      <div className="st-sub" role="tablist" aria-label="Paper account">
        {ACCOUNT_TABS.map((t) => <button key={t} type="button" role="tab" aria-selected={t === tab} onClick={() => accountTab.set(() => t)}>{t}{count[t] ? ` ${count[t]}` : ""}</button>)}
      </div>
      <div className="st-tr-b" role="tabpanel" aria-label={tab}>{pages[tab]()}</div>
    </div>
  );
}
