import type { Page } from "@playwright/test";

/**
 * A paper account that behaves like the server's (backend/openterm/orders): the limits are checked at `preview`, a token is given only when they
 * all pass, and `submit` takes a token once. `sent` holds what was really submitted, so a test can prove that nothing was sent by accident.
 */
export async function mockOrders(page: Page, opts: { symbols?: string[] } = {}) {
  type Order = { symbol: string; side: string; qty: number; type: string; tif: string; limit_price?: number };
  const state = { mandate: { symbols: opts.symbols ?? ["AAPL"], max_shares: 100, max_notional: 10_000, max_gross: 50_000, max_trades_per_day: 10 }, kill: false, sent: [] as Order[], cancelled: [] as string[], imported: "" };
  const tokens = new Set<string>();
  const account = { broker: "alpaca-paper", id: "PA3TEST1234", mode: "paper", currency: "USD", equity: 100_000, cash: 80_000, buying_power: 160_000, status: "ACTIVE", host: null, note: "" };
  const row = (o: Order, i: number) => ({ id: `o${i}`, client_id: null, filled_qty: 0, limit_price: null, stop_price: null, avg_fill_price: null, submitted_at: null, status: "NEW", ...o });
  await page.route("**/api/orders/**", (r) => {
    const path = new URL(r.request().url()).pathname.split("/").pop()!;
    const body = r.request().method() === "GET" ? {} : (r.request().postDataJSON() as { order: Order; token: string; order_id: string; portfolio: string }) ?? {};
    const json = (j: unknown, status = 200) => r.fulfill({ status, json: j });
    const o = (body as { order: Order }).order;
    if (path === "status") return json({ kill: { on: state.kill, at: null }, mandate: state.mandate, trades_today: state.sent.length, brokers: [{ id: "alpaca-paper", label: "ALPACA PAPER", slot_mode: "paper", ready: true, message: null, kind: null, note: "" }] });
    if (path === "blotter")
      return json({
        broker: "alpaca-paper", account, as_of: Date.now() / 1000, errors: {}, open_orders: state.sent.map(row).filter((x) => !state.cancelled.includes(x.id)),
        fills: [{ fill_id: "f1", order_id: "o9", symbol: "MSFT", side: "buy", qty: 10, price: 380, at: null, currency: "USD" }],
        positions: [{ symbol: "MSFT", qty: 10, avg_cost: 380, price: 400, market_value: 4000 }],
      });
    if (path === "ledger") return json({ entries: [{ seq: 1, at: Date.now() / 1000 - 300, event: "refused", broker: "alpaca-paper", mode: "paper", ref: "", order: { symbol: "TSLA", side: "buy", qty: 1 }, reason: "TSLA IS NOT ON THE ALLOWLIST", status: null }], verify: { ok: true, count: 1, broken_at: null, reason: null } });
    if (path === "mandate") return json((state.mandate = body as unknown as typeof state.mandate));
    if (path === "kill") return (state.kill = true), json({ kill: { on: true, at: 1 }, brokers: {} });
    if (path === "unkill") return (state.kill = false), json({ kill: { on: false } });
    if (path === "cancel") return state.cancelled.push(body.order_id), json({ cancelled: body.order_id });
    if (path === "import") return (state.imported = body.portfolio), json({ added: 1, portfolio: body.portfolio, detail: "" });
    if (path === "preview") {
      const checks = [
        { name: "SYMBOL ALLOWED", ok: state.mandate.symbols.includes(o.symbol), detail: `${o.symbol} ${state.mandate.symbols.includes(o.symbol) ? "IS" : "IS NOT"} ON THE ALLOWLIST` },
        { name: "MAX SHARES", ok: o.qty <= state.mandate.max_shares, detail: `${o.qty} OF ${state.mandate.max_shares}` },
      ];
      const ok = checks.every((c) => c.ok) && !state.kill;
      const token = ok ? `t${tokens.size + 1}-${Date.now()}` : null;
      if (token) tokens.add(token);
      return json({ order: { broker: "alpaca-paper", ...o }, line: `${o.side.toUpperCase()} ${o.qty} ${o.symbol} ${o.type.toUpperCase()} ${o.tif.toUpperCase()}`, replace: null, broker: "alpaca-paper", mode: "paper", account, price: 100, price_note: null, check: { ok, checks }, mandate: state.mandate, note: null, token, token_ttl_s: ok ? 30 : null });
    }
    if (path === "submit") {
      if (!tokens.delete(body.token)) return json({ error: "TOKEN IS VOID", kind: "bad_request" }, 409);
      state.sent.push(o);
      return json({ order: row(o, state.sent.length - 1), client_id: "c", mode: "paper", broker: "alpaca-paper" });
    }
    return json({ error: `not mocked: ${path}` }, 500);
  });
  return state;
}
