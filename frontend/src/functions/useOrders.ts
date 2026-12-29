/**
 * Paper orders: the state and the actions behind the ORD panel (text) and the GUI shell's paper trading panel and order ticket. One copy
 * of the rules for both: a ticket is reviewed first, the server answers with the limits check and a one-time token for exactly that
 * order, and only that token can send it. Any change to the ticket, or the end of the token's short life, drops the review.
 */
import { useCallback, useEffect, useState } from "react";
import { refreshPortfolios } from "../command/portfolios";
import type { ApiError } from "../net/core";
import { ordersApi, type Blotter, type LedgerView, type Mandate, type OrderBroker, type OrdersStatus, type Preview } from "../net/ordersApi";
import { createStore, useStore } from "../state/store";
import { useLatest } from "../state/useLatest";
import { toBody, type Draft } from "./ordModel";

export type Msg = { text: string; cls: string } | null;

/** Goes up by one after every order action, so each open view of the account loads it again (the GUI ticket and the account are two parts). */
const changed = createStore(0);

/** The clock that ages and token lifetimes are read against: once a second while the panel is open. */
function useNow(): [number, () => void] {
  const [now, setNow] = useState(() => Date.now() / 1000);
  const tick = useCallback(() => setNow(Date.now() / 1000), []);
  useEffect(() => {
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [tick]);
  return [now, tick];
}

/** The paper account: open orders, fills, positions, limits, kill switch and ledger. */
export function useOrderBook(broker: OrderBroker) {
  const [status, setStatus] = useState<OrdersStatus | null>(null);
  const [blotter, setBlotter] = useState<Blotter | null>(null);
  const [blotterErr, setBlotterErr] = useState<string | null>(null);
  const [ledger, setLedger] = useState<LedgerView | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [now, tick] = useNow();
  const version = useStore(changed, (n) => n);

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await ordersApi.status());
    } catch (e) {
      setMsg({ text: `ERR: ORDER STATUS UNAVAILABLE (${(e as ApiError).message})`, cls: "err" });
    }
  }, []);
  const loadLedger = useCallback(async () => {
    try {
      setLedger(await ordersApi.ledger());
    } catch {
      setLedger(null);
    }
  }, []);
  const loadBlotter = useCallback(async () => {
    try {
      setBlotter(await ordersApi.blotter(broker));
      setBlotterErr(null);
    } catch (e) {
      setBlotter(null);
      setBlotterErr((e as ApiError).message);
    }
  }, [broker]);
  const reload = useCallback(async () => {
    await Promise.all([loadStatus(), loadLedger(), loadBlotter()]);
    tick();
  }, [loadStatus, loadLedger, loadBlotter, tick]);
  useEffect(() => {
    void reload();
  }, [reload, version]);

  /** Runs one action, says how it went, and loads the account again. */
  const act = useCallback(async (job: () => Promise<Msg>, failed: (e: ApiError) => string = (e) => e.message) => {
    let ok = true;
    try {
      setMsg(await job());
    } catch (e) {
      ok = false;
      setMsg({ text: failed(e as ApiError), cls: "err" });
    }
    changed.set((n) => n + 1);
    return ok;
  }, []);
  const kill = useCallback(
    () =>
      act(async () => {
        const r = await ordersApi.kill();
        return { text: `KILL SWITCH ON. ${Object.entries(r.brokers).map(([id, x]) => `${id.toUpperCase()}: ${x.detail}`).join(" · ")}`, cls: "err" };
      }, (e) => `KILL FAILED: ${e.message}. TRY AGAIN`),
    [act],
  );
  const unkill = useCallback(() => act(async () => (await ordersApi.unkill(), { text: "KILL SWITCH RELEASED: ORDERS ARE ALLOWED AGAIN", cls: "warn" })), [act]);
  const cancel = useCallback((id: string) => act(async () => (await ordersApi.cancel(broker, id), { text: `CANCEL SENT FOR ${id}`, cls: "dim" })), [act, broker]);
  const saveMandate = useCallback((m: Mandate) => act(async () => (await ordersApi.setMandate(m), { text: "MANDATE SAVED (ANY OPEN REVIEW IS VOID)", cls: "up" })), [act]);
  const importFills = useCallback(
    (portfolio: string) =>
      act(async () => {
        const r = await ordersApi.importFills(broker, portfolio);
        void refreshPortfolios();
        return { text: r.detail, cls: "up" };
      }),
    [act, broker],
  );
  return { status, blotter, blotterErr, ledger, msg, setMsg, now, reload, kill, unkill, cancel, saveMandate, importFills };
}

/** One order ticket. `say` shows the outcome (the ORD panel has one message line for the ticket and the account). */
export function useTicket(first: Draft, say: (m: Msg) => void) {
  const [draft, setDraft] = useState<Draft>(first);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewAt, setPreviewAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [now] = useNow();
  const version = useStore(changed, (n) => n);
  const latest = useLatest({ draft, preview, busy, say });

  // An action elsewhere (the kill switch, new limits, a cancelled order) changes what the check said, so the review is void.
  useEffect(() => setPreview(null), [version]);

  // The one-time token is short lived: when it runs out the review is dropped, never kept on screen as if it still worked.
  const left = preview?.token && preview.token_ttl_s ? Math.max(0, Math.ceil(previewAt + preview.token_ttl_s - now)) : null;
  useEffect(() => {
    if (preview?.token && left === 0) {
      setPreview(null);
      latest.current.say({ text: "THE CONFIRM TOKEN EXPIRED: REVIEW THE ORDER AGAIN", cls: "warn" });
    }
  }, [left, preview, latest]);

  const change = useCallback((patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setPreview(null); // any change voids the review: the token was issued for exactly the old order
  }, []);

  const review = useCallback(async () => {
    const { draft: d, busy: b, say: tell } = latest.current;
    if (b) return;
    const body = toBody(d);
    if ("error" in body) return tell({ text: body.error, cls: "warn" });
    setBusy(true);
    tell(null);
    try {
      const p = await ordersApi.preview(body);
      // The ticket was changed while the server was thinking: this answer is about another order.
      if (latest.current.draft === d) {
        setPreview(p);
        setPreviewAt(Date.now() / 1000);
        if (!p.token) tell({ text: "THE MANDATE REFUSES THIS ORDER: NOTHING CAN BE SENT", cls: "err" });
      }
    } catch (e) {
      setPreview(null);
      tell({ text: (e as ApiError).message, cls: (e as ApiError).kind === "key_required" ? "warn" : "err" });
    }
    setBusy(false);
  }, [latest]);

  const send = useCallback(async () => {
    const { draft: d, preview: p, busy: b, say: tell } = latest.current;
    if (b || !p?.token) return;
    const body = toBody(d);
    if ("error" in body) return;
    setBusy(true);
    try {
      const r = await ordersApi.submit(body, p.token);
      tell({ text: `SENT ${p.mode.toUpperCase()} ORDER ${r.order.id ?? ""} ${r.order.status}`, cls: "up" });
    } catch (e) {
      tell({ text: (e as ApiError).message, cls: "err" });
    }
    setPreview(null);
    setBusy(false);
    changed.set((n) => n + 1);
  }, [latest]);

  return { draft, change, preview, dropPreview: () => setPreview(null), left, busy, review, send };
}
