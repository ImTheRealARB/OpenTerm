/** Market movers. `MOV IN` is NSE, with the share of each day's trades that was really delivered. US movers (Nasdaq.com, or TradingView / Yahoo / FMP while Nasdaq blocks OpenTerm): gainers, losers, most active (shares / dollars), Nasdaq-100. */
import { pollMs, useStudio } from "../settings/runtime";
import { plainHeading } from "../components/plainHeading";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Grid, type Column, type GridHandle } from "../components/Grid";
import { Notes } from "../components/Notes";
import { TabRow } from "../components/TabRow";
import { fmtAge, fmtBig, fmtChg, fmtPct, fmtPrice } from "../format";
import { registerPanelKeys } from "../keys/panelKeys";
import { usePanelRefresh, useStaleFollowUp } from "./panelRefresh";
import { ApiError } from "../net/core";
import { marketApi } from "../net/marketApi";
import type { Envelope, Mover, MoversPayload } from "../net/types";
import { navigate } from "../state/workspace";
import { dirColor } from "./quoteRows";
import { navKey } from "../keys/gridNav";
import { useLatest } from "../state/useLatest";
import type { FunctionProps } from "./registry";
import { gridCsv, useCsvExport } from "./tableExport";
import { moversAsOf } from "./moversAsOf";
import { startVisibleInterval } from "./visibleInterval";

const TABS = [
  ["GAINERS", "GAINERS"],
  ["LOSERS", "LOSERS"],
  ["ACTIVE", "MOST ACTIVE"],
  ["DOLLAR", "$ VOLUME"],
  ["NDX100", "NASDAQ-100"],
] as const;
type Tab = (typeof TABS)[number][0];
type Market = "US" | "IN";
const MARKETS = [["US", "US"], ["IN", "INDIA"]] as const;
/** NSE has no Nasdaq-100, and its value traded is in rupees. */
const TABS_IN = TABS.filter(([k]) => k !== "NDX100").map(([k, label]) => [k, k === "DOLLAR" ? "VALUE TRADED" : label] as const);

const COLUMNS: Column<Mover>[] = [
  { title: "SECURITY", width: 8, link: (r) => r.symbol, text: (r) => r.symbol, color: () => "acc" },
  { title: "NAME", width: 34, link: (r) => r.symbol, text: (r) => r.name ?? "", color: () => "dim" },
  { title: "LAST", width: 11, align: "right", text: (r) => fmtPrice(r.price) },
  { title: "CHG", width: 10, align: "right", text: (r) => fmtChg(r.change, r.price), color: (r) => dirColor(r.change) },
  { title: "%CHG", width: 9, align: "right", text: (r) => fmtPct(r.change_pct), color: (r) => dirColor(r.change_pct) },
  { title: "VOLUME", width: 9, align: "right", text: (r) => fmtBig(r.volume) },
];

const COLUMNS_IN: Column<Mover>[] = [
  { ...COLUMNS[0], width: 14 },
  ...COLUMNS.slice(1),
  { title: "DELIVERED", width: 10, align: "right", text: (r) => (r.delivery == null ? "-" : `${(r.delivery * 100).toFixed(1)}%`) },
];

const marketFrom = (args: string[]): Market => (args.some((a) => a.toUpperCase() === "IN") ? "IN" : "US");
const tabFrom = (all: string[]): Tab => {
  const a = all.map((x) => x.toUpperCase()).find((x) => x !== "IN" && x !== "US");
  return (TABS.find(([k, label]) => k === a || label.startsWith(a ?? "\0"))?.[0] ?? "GAINERS") as Tab;
};

export default function MOV({ panelId, args }: FunctionProps) {
  const words = useStudio();
  const [tab, setTab] = useState<Tab>(() => tabFrom(args));
  const [market, setMarket] = useState<Market>(() => marketFrom(args));
  const tabs: readonly (readonly [Tab, string])[] = market === "IN" ? TABS_IN : TABS;
  const columns = market === "IN" ? COLUMNS_IN : COLUMNS;
  const [env, setEnv] = useState<Envelope<MoversPayload> | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const grid = useRef<GridHandle>(null);

  const wanted = useRef(market);
  wanted.current = market;
  const load = useCallback((fresh: boolean) => {
    const asked = market;
    setLoading(true);
    return marketApi
      .movers(fresh, market)
      .then((e) => {
        if (asked !== wanted.current) return; // the other market was picked meanwhile
        setEnv(e);
        setError(null);
      })
      .catch((e: ApiError) => asked === wanted.current && setError(e))
      .finally(() => setLoading(false));
  }, [market]);

  const pickMarket = (m: Market) => {
    if (m === market) return;
    setEnv(null); // never US rows under the Indian heading
    setError(null);
    if (m === "IN" && tab === "NDX100") setTab("GAINERS");
    setMarket(m);
    grid.current?.moveTo(0);
  };

  useEffect(() => {
    void load(false);
    return startVisibleInterval(() => void load(false), pollMs("movers"));
  }, [load]);

  const rows = useMemo(() => env?.data.tables[tab] ?? [], [env, tab]);
  const latest = useLatest({ rows, tab, tabs, market, pickMarket });
  useCsvExport(panelId, () => gridCsv(`MOV_${market === "IN" ? "IN_" : ""}${tab}`, columns, rows));

  usePanelRefresh(panelId, () => { void load(true); });
  useStaleFollowUp(env, !!env?.stale, () => void load(true));
  useEffect(
    () =>
      registerPanelKeys(panelId, (e) => {
        const g = grid.current;
        const { rows: cur, tab: t, tabs: ts, market: m, pickMarket: pick } = latest.current;
        if (navKey(e, g, cur.length)) return true;
        const n = Number(e.key);
        if (n >= 1 && n <= ts.length) {
          setTab(ts[n - 1][0]);
          g?.moveTo(0);
          return true;
        }
        switch (e.key) {
          case "Tab": {
            const i = ts.findIndex(([k]) => k === t);
            setTab(ts[(i + (e.shiftKey ? ts.length - 1 : 1)) % ts.length][0]);
            return true;
          }
          case "m":
          case "M":
            pick(m === "US" ? "IN" : "US");
            return true;
          case "Enter": {
            const r = cur[g?.selected() ?? -1];
            if (r) navigate(panelId, { fn: "DES", security: { symbol: r.symbol }, args: [] });
            return true;
          }
        }
        return false;
      }),
    [panelId, latest],
  );

  // Source text, else the newest quote time, else when OpenTerm fetched it (labelled FETCHED): see moversAsOf.ts.
  const asOf = env ? moversAsOf(env.data, tab, env.as_of) : null;
  return (
    <div className="fn">
      <div className="line">
        <span className="acc">{market === "IN" ? "INDIA MOVERS" : "US MOVERS"}</span>
        {env && ` · ${(env.source ?? "").toUpperCase()}`}
        {asOf && <span> · {asOf}</span>}
        {env?.stale && <span className="warn"> · STALE {fmtAge(env.age_s)}</span>}
        {loading && <span className="dim"> · LOADING…</span>}
        <span className="dim legend"> · M US / INDIA · {market === "IN" ? "1-4" : "1-5"} / TAB SWITCH · J/K MOVE · ENTER DES · E CSV · F5 REFRESH</span>
      </div>
      <div className="mov-tabs">
        <span className="tabs" role="group" aria-label="Market">
          {MARKETS.map(([k, label]) => (
            <span key={k} role="button" aria-pressed={k === market} className={k === market ? "on" : undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => pickMarket(k)}>
              {words ? plainHeading(label) : label}
            </span>
          ))}
        </span>
        <TabRow tabs={tabs} active={tab} onPick={setTab} />
      </div>
      {error && (
        <div className="err">
          {error.message}
          {error.detail && <span className="dim"> ({error.detail})</span>}
        </div>
      )}
      {/* The Yahoo fallback (used while Nasdaq blocks OpenTerm) has no $-volume or Nasdaq-100 table: say so instead of an empty grid. */}
      {env && !(tab in env.data.tables) && (
        <div className="dim">NOT IN THIS SOURCE ({(env.source ?? "").toUpperCase()}): TRY 1-3</div>
      )}
      <Grid ref={grid} columns={columns} rows={rows} />
      {market === "IN" && env && (
        <Notes lines={["NSE companies worth more than Rs 1,000 crore. Delivered = the share of the day's trades where the buyer kept the shares instead of selling them the same day.", env.data.note]} />
      )}
    </div>
  );
}
