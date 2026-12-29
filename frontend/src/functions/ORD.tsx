/**
 * ORD (Phase 18 step 1): the order ticket, the blotter, the mandate and the kill switch. Loopback only; the AI has no route to any of it.
 *
 * PAPER ONLY (`ORD`, `ORD PAPER`): OpenTerm never places live orders (owner decision 2026-11-24, CLAUDE.md). The mandate (M) must allow
 * the order, and the order is sent in two steps: Enter reviews it (the server answers with the mandate check and a one-time confirm token
 * for exactly that order), then Y sends it with that token. Nothing on this panel carries a "mode": the server refuses any non-paper account.
 *
 * Keys (outside the fields): E edit the ticket · S side · T type · G time in force · Enter review · Y confirm paper ·
 * Esc drop the review · X KILL (cancel every open order, block new ones) · U release the kill switch · M mandate ·
 * C cancel the selected open order (Up/Down select) · I add today's fills to a portfolio · R reload.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGuiView } from "../chart/guiParts";
import { registerPanelKeys } from "../keys/panelKeys";
import { useLatest } from "../state/useLatest";
import { usePanelRefresh } from "./panelRefresh";
import type { FunctionProps } from "./registry";
import { ageText, BROKER_NAME, EMPTY_DRAFT, mandateText, money, ORD_USAGE, parseMandate, parseOrdArgs, type Draft } from "./ordModel";
import { useOrderBook, useTicket } from "./useOrders";

const TYPES: Draft["type"][] = ["market", "limit", "stop"];
const TIFS: Draft["tif"][] = ["day", "gtc", "ioc"];
const cycle = <T,>(list: T[], cur: T): T => list[(list.indexOf(cur) + 1) % list.length];

export default function ORD(props: FunctionProps) {
  const View = useGuiView("trade");
  return View ? <View {...props} /> : <OrdText {...props} />;
}

function OrdText({ panelId, args }: FunctionProps) {
  const parsed = useMemo(() => parseOrdArgs(args), [args]);
  const first = "error" in parsed ? EMPTY_DRAFT : parsed;
  const book = useOrderBook(first.broker);
  const { status, blotter, blotterErr, ledger, msg, setMsg, now, reload, kill, unkill } = book;
  const { draft, change, preview, dropPreview, left, busy, review, send } = useTicket(first, setMsg);
  const [sel, setSel] = useState(0);
  const [edit, setEdit] = useState<null | "mandate" | "import">(null);
  const [editText, setEditText] = useState("");
  const symbolRef = useRef<HTMLInputElement>(null);
  const latest = useLatest({ draft, status, blotter, preview, sel, edit });
  usePanelRefresh(panelId, () => void reload());

  const cancel = book.cancel;
  const cancelSelected = useCallback(() => {
    const o = latest.current.blotter?.open_orders?.[latest.current.sel];
    if (!o?.id) return setMsg({ text: "NO OPEN ORDER SELECTED", cls: "warn" });
    void cancel(o.id);
  }, [cancel, latest, setMsg]);

  const commitEdit = async () => {
    if (edit === "mandate" && status) {
      const m = parseMandate(editText, status.mandate);
      if ("error" in m) return setMsg({ text: m.error, cls: "warn" });
      if (await book.saveMandate(m)) setEdit(null);
    } else if (edit === "import" && (await book.importFills(editText.trim()))) setEdit(null);
  };

  useEffect(
    () =>
      registerPanelKeys(panelId, (e) => {
        const { preview: p, status: st, blotter: bl } = latest.current;
        switch (e.key) {
          case "e":
            symbolRef.current?.focus();
            return true;
          case "s":
            change({ side: latest.current.draft.side === "buy" ? "sell" : "buy" });
            return true;
          case "t":
            change({ type: cycle(TYPES, latest.current.draft.type) });
            return true;
          case "g":
            change({ tif: cycle(TIFS, latest.current.draft.tif) });
            return true;
          case "Enter":
            void review();
            return true;
          case "y":
            if (p) void send();
            return true;
          case "Escape":
            if (latest.current.edit) setEdit(null);
            else dropPreview();
            return true;
          case "x":
            void kill();
            return true;
          case "u":
            void unkill();
            return true;
          case "m":
            if (st) {
              setEdit("mandate");
              setEditText(mandateText(st.mandate));
            }
            return true;
          case "i":
            setEdit("import");
            setEditText("PAPER");
            return true;
          case "c":
            cancelSelected();
            return true;
          case "ArrowDown":
            setSel((i) => Math.min(i + 1, Math.max(0, (bl?.open_orders?.length ?? 1) - 1)));
            return true;
          case "ArrowUp":
            setSel((i) => Math.max(0, i - 1));
            return true;
          case "r":
            void reload();
            return true;
        }
        return false;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dropPreview only sets state; the rest is read through `latest`
    [panelId, change, review, send, kill, unkill, cancelSelected, reload],
  );

  if ("error" in parsed)
    return (
      <div className="fn">
        <div className="line err">{parsed.error}</div>
        <div className="line dim">{ORD_USAGE}</div>
      </div>
    );

  const row = status?.brokers.find((b) => b.id === draft.broker);
  const keyDown = (ev: React.KeyboardEvent, onEnter: () => void) => {
    if (!ev.ctrlKey && !ev.altKey && !ev.metaKey) ev.stopPropagation(); // plain keys stay in the field; chords (Ctrl+K) still reach the command line
    if (ev.key === "Enter") onEnter();
    else if (ev.key === "Escape") (ev.target as HTMLElement).blur();
  };

  return (
    <div className="fn ord" data-testid="ord-panel">
      <div className="line">
        <span className="acc">ORD</span> ORDER TICKET <span className="dim legend">· E EDIT · S SIDE · T TYPE · ENTER REVIEW · X KILL · U RELEASE · M MANDATE · C CANCEL · I FILLS TO PORT</span>
      </div>
      <div className="ord-banner ord-paper" data-testid="ord-banner" data-mode="paper">
        PAPER · PLAY MONEY · {BROKER_NAME[draft.broker]} · OPENTERM NEVER PLACES LIVE ORDERS
      </div>
      {msg && (
        <div className={msg.cls} data-testid="ord-msg">
          {msg.text}
        </div>
      )}
      {status?.kill.on && (
        <div className="err" data-testid="ord-kill-on">
          KILL SWITCH IS ON: NO ORDER CAN BE SENT. PRESS U TO RELEASE
        </div>
      )}
      {status && (
        <div className="dim">
          TRADES TODAY {status.trades_today} OF {status.mandate.max_trades_per_day} · MANDATE {status.mandate.symbols.length ? status.mandate.symbols.join(",") : "NO SYMBOLS ALLOWED"} · MAX {status.mandate.max_shares} SHARES / {money(status.mandate.max_notional)} PER ORDER / {money(status.mandate.max_gross)} GROSS
        </div>
      )}
      {row && !row.ready && <div className="warn">{row.message}</div>}

      <div className="ord-ticket" data-testid="ord-ticket">
        <select className="ord-in" aria-label="side" value={draft.side} onChange={(e) => change({ side: e.target.value as Draft["side"] })} onKeyDown={(e) => e.stopPropagation()}>
          <option value="buy">BUY</option>
          <option value="sell">SELL</option>
        </select>
        <input ref={symbolRef} className="ord-in" aria-label="symbol" placeholder="SYMBOL" size={10} value={draft.symbol} onChange={(e) => change({ symbol: e.target.value.toUpperCase() })} onKeyDown={(e) => keyDown(e, () => void review())} />
        <input className="ord-in" aria-label="quantity" placeholder="QTY" size={7} value={draft.qty} onChange={(e) => change({ qty: e.target.value })} onKeyDown={(e) => keyDown(e, () => void review())} />
        <select className="ord-in" aria-label="order type" value={draft.type} onChange={(e) => change({ type: e.target.value as Draft["type"] })} onKeyDown={(e) => e.stopPropagation()}>
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {t.toUpperCase()}
            </option>
          ))}
        </select>
        <input className="ord-in" aria-label="price" placeholder={draft.type === "market" ? "MARKET" : draft.type === "limit" ? "LIMIT PRICE" : "STOP PRICE"} size={11} disabled={draft.type === "market"} value={draft.price} onChange={(e) => change({ price: e.target.value })} onKeyDown={(e) => keyDown(e, () => void review())} />
        <select className="ord-in" aria-label="time in force" value={draft.tif} onChange={(e) => change({ tif: e.target.value as Draft["tif"] })} onKeyDown={(e) => e.stopPropagation()}>
          {TIFS.map((t) => (
            <option key={t} value={t}>
              {t.toUpperCase()}
            </option>
          ))}
        </select>
        <button className="ord-btn" disabled={busy} onClick={() => void review()}>
          REVIEW
        </button>
      </div>

      {preview && (
        <div className="ord-review" data-testid="ord-review">
          <div>
            STEP 2 OF 2 · <b>{preview.line}</b> · {preview.mode.toUpperCase()} · ACCOUNT …{preview.account.id.slice(-4)} · {preview.price !== null ? `REF PRICE ${preview.price} (${preview.price_note})` : "NO PRICE"}
          </div>
          {preview.account.note && <div className="dim">{preview.account.note}</div>}
          {preview.check.checks.map((c) => (
            <div key={c.name} className={c.ok ? "up" : "err"}>
              {c.ok ? "PASS" : "FAIL"} {c.name}: {c.detail}
            </div>
          ))}
          {preview.token ? (
            <div>
              <span>
                PRESS <b>Y</b> TO SEND THE PAPER ORDER{" "}
                <button className="ord-btn" disabled={busy} onClick={() => void send()}>
                  SEND PAPER ORDER
                </button>
              </span>
              <span className="dim"> · TOKEN GOOD ONCE, {left}S LEFT · ESC DROPS THIS REVIEW</span>
            </div>
          ) : (
            <div className="err">NO CONFIRM TOKEN: THE MANDATE (M) OR THE ACCOUNT REFUSES THIS ORDER</div>
          )}
        </div>
      )}

      {edit && (
        <div className="ord-edit" data-testid="ord-edit">
          {edit === "mandate" && <span>MANDATE (SYMBOLS, THEN SHARES= NOTIONAL= GROSS= TRADES=): </span>}
          {edit === "import" && <span>ADD TODAY&apos;S FILLS TO PORTFOLIO (PAPER FILLS GO TO A PAPER PORTFOLIO): </span>}
          <input className="ord-in" aria-label="ord edit" autoFocus size={edit === "mandate" ? 60 : 44} value={editText} onChange={(e) => setEditText(e.target.value)} onKeyDown={(ev) => { keyDown(ev, () => void commitEdit()); if (ev.key === "Escape") setEdit(null); }} />
        </div>
      )}

      <div className="acc ord-h">BLOTTER · {BROKER_NAME[draft.broker]}</div>
      {blotterErr && <div className="warn">{blotterErr}</div>}
      {blotter && (
        <>
          <div className="dim">
            ACCOUNT …{blotter.account.id.slice(-4)} · {blotter.account.mode.toUpperCase()} · EQUITY {money(blotter.account.equity, blotter.account.currency)} · CASH {money(blotter.account.cash)} · BUYING POWER {money(blotter.account.buying_power)} · AS OF {ageText(blotter.as_of, now)}
          </div>
          {Object.entries(blotter.errors).map(([k, v]) => (
            <div key={k} className="err">
              ERR {k.toUpperCase()}: {v}
            </div>
          ))}
          <div className="dim">OPEN ORDERS</div>
          {blotter.open_orders?.length === 0 && <div className="dim">NONE</div>}
          {blotter.open_orders?.map((o, i) => (
            <div key={o.id ?? i} className={i === sel ? "ord-sel" : ""} data-testid="ord-open">
              {o.side.toUpperCase()} {o.qty} {o.symbol} {o.type?.toUpperCase()} {o.limit_price ?? o.stop_price ?? ""} {o.tif?.toUpperCase()} · {o.status} · {o.id}
            </div>
          ))}
          <div className="dim">FILLS TODAY</div>
          {blotter.fills?.length === 0 && <div className="dim">NONE</div>}
          {blotter.fills?.map((f) => (
            <div key={f.fill_id}>
              {f.side.toUpperCase()} {f.qty} {f.symbol} @ {f.price} {f.currency} · ORDER {f.order_id}
            </div>
          ))}
          <div className="dim">POSITIONS</div>
          {blotter.positions?.length === 0 && <div className="dim">NONE</div>}
          {blotter.positions?.map((p) => (
            <div key={p.symbol}>
              {p.symbol} {p.qty} · AVG {money(p.avg_cost)} · LAST {money(p.price)} · VALUE {money(p.market_value)}
            </div>
          ))}
        </>
      )}

      <div className="acc ord-h">LEDGER {ledger && (ledger.verify.ok ? <span className="up">· CHAIN VERIFIED ({ledger.verify.count} ENTRIES)</span> : <span className="err">· CHAIN BROKEN AT {ledger.verify.broken_at}: {ledger.verify.reason}</span>)}</div>
      {ledger?.entries.length === 0 && <div className="dim">NO ORDER EVENTS YET</div>}
      {ledger?.entries.slice(0, 15).map((e) => (
        <div key={e.seq} className={e.event === "refused" || e.event === "failed" ? "err" : "dim"} data-testid="ord-ledger-row">
          #{e.seq} {ageText(e.at, now)} · {e.event.toUpperCase()} · {e.mode?.toUpperCase()} {e.order?.symbol ? `${(e.order.side ?? "").toUpperCase()} ${e.order.qty} ${e.order.symbol}` : ""} {e.reason ? `· ${e.reason}` : ""}
        </div>
      ))}
      <div className="dim">THE AI CANNOT PLACE, CHANGE OR CANCEL ORDERS. EVERY ORDER NEEDS YOUR CONFIRM. OPENTERM NEVER PLACES LIVE ORDERS. FILLS YOU ADD TO PORT ARE LABELLED PAPER AND NEVER REMOVED BY SYNC.</div>
    </div>
  );
}
