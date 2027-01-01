/** Equity screener over the whole US universe, or the NSE list with MARKET=IN. Filter grammar: see eqsFilter.ts. */
import { listedSymbol } from "../command/markets";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGuiView, type ColumnSet } from "../chart/guiParts";
import { Grid, type Column, type GridHandle } from "../components/Grid";
import { fmtAge, fmtBig, fmtChg, fmtPct, fmtPrice } from "../format";
import { registerPanelKeys } from "../keys/panelKeys";
import { usePanelRefresh, useStaleFollowUp } from "./panelRefresh";
import { ApiError } from "../net/core";
import { marketApi } from "../net/marketApi";
import { researchApi } from "../net/researchApi";
import type { Envelope, EqsFundPayload, ScreenerPayload } from "../net/types";
import { navigate, replaceView } from "../state/workspace";
import { FUND_FIELDS, RATIO_FIELDS, parseFilter, screen, usesFund, type FundField, type FundMap, type UniverseRow } from "./eqsFilter";
import { sortBy, sortedBy } from "./eqsEdit";
import { interpretNotes, interpretScreener, looksLikeEnglish } from "./eqsNatural";
import { dirColor } from "./quoteRows";
import { navKey } from "../keys/gridNav";
import { useLatest } from "../state/useLatest";
import type { FunctionProps } from "./registry";
import { gridCsv, useCsvExport } from "./tableExport";
import EqsBt from "./EqsBt";
import { isEqsBt } from "./fundArgs";

const USAGE = "EQS SECTOR=TECH MCAP>10B PCT>2 PRICE<50 VOL>1M COUNTRY=US SORT=PCT  |  SEC FIGURES: ROE>15 MARGIN>10 GROWTH>5 DE<1 OPMARGIN>10  |  INDIA: MARKET=IN PE<15 PB<3 YIELD>2 ROE>20";

/** The first five FUND_FIELDS come from SEC filings; the rest exist only in the NSE list. */
const SEC_FIELD_COUNT = 5;

const SEC_FIELDS = FUND_FIELDS.slice(0, SEC_FIELD_COUNT);
/** The most used ratios first, so they are on screen without scrolling. */
const INDIA_FIELDS: readonly FundField[] = ["PE", "ROE", "PB", "YIELD", "MARGIN", "OPMARGIN", "GROWTH", "DE"];

function ratioCols(fund: FundMap | null, fields: readonly FundField[]): Column<UniverseRow>[] {
  return fields.map((f) => ({
    title: f, width: 8, align: "right",
    text: (r) => {
      const v = fund?.[r[0]]?.[FUND_FIELDS.indexOf(f)];
      return v == null ? "" : RATIO_FIELDS.includes(f) ? v.toFixed(2) : `${v.toFixed(1)}%`;
    },
  }));
}

/** `EQS BT ...` is the Phase 29 screen backtest (its own panel); anything else is the live screener below.
 *  The split happens in this wrapper so neither component calls hooks conditionally. */
export default function EQS(props: FunctionProps) {
  return isEqsBt(props.args) ? <EqsBt {...props} /> : <EqsScreen {...props} />;
}

function EqsScreen({ panelId, args }: FunctionProps) {
  const [env, setEnv] = useState<Envelope<ScreenerPayload> | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const grid = useRef<GridHandle>(null);
  // SEC formula fields (ROE, MARGIN, ...): fetched only once a term or the sort asks for one (about 5,000 filers; cached a day server side).
  const [fundEnv, setFundEnv] = useState<Envelope<EqsFundPayload> | null>(null);
  const [fundError, setFundError] = useState<ApiError | null>(null);
  // GUI shell: a bar of buttons instead of the status line, and the ratios as a column set of their own.
  const Bar = useGuiView("screener");
  const [cols, setCols] = useState<ColumnSet>("overview");

  // Plain English ("tech stocks with price under 50") is turned into EQS terms; real EQS syntax is used as typed.
  const english = useMemo(() => (looksLikeEnglish(args.join(" ")) ? interpretScreener(args.join(" ")) : null), [args]);
  const filter = useMemo(() => parseFilter(english ? english.args : args), [args, english]);
  const market = filter.market;
  const india = market === "IN";
  // The answer to the newest request wins: switching market while the first list still loads must not show the old one.
  const wanted = useRef(market);
  const load = useCallback((fresh: boolean) => {
    wanted.current = market;
    setLoading(true);
    return marketApi
      .screener(fresh, market)
      .then((e) => {
        if (wanted.current !== market) return;
        setEnv(e);
        setError(null);
      })
      .catch((e: ApiError) => { if (wanted.current === market) setError(e); })
      .finally(() => { if (wanted.current === market) setLoading(false); });
  }, [market]);
  useEffect(() => {
    setEnv(null); // the other market's rows must not be filtered with this market's terms
    void load(false);
  }, [load]);

  // The NSE list carries its ratios with it, so they are always shown; the US ones are a second, slower request (SEC filings).
  const ratios = Bar ? cols === "ratios" || usesFund(filter) : india || usesFund(filter);
  const wantsSec = ratios && !india;
  const fund = useMemo<FundMap | null>(() => (india ? env?.data.fund?.rows : fundEnv?.data.rows) ?? null, [india, env, fundEnv]);
  // Point in time: the period the SEC figures cover and the date they were filed (both per symbol, from the same answer).
  const fundEnd = india ? env?.data.fund?.end : fundEnv?.data.end;
  const fundFiled = india ? undefined : fundEnv?.data.filed;
  const result = useMemo(() => (env ? screen(env.data, filter, fund) : null), [env, filter, fund]);
  const rows = useMemo(() => result?.rows ?? [], [result]);

  const loadFund = useCallback((fresh: boolean) => {
    return researchApi
      .eqsFund(fresh)
      .then((e) => {
        setFundEnv(e);
        setFundError(null);
      })
      .catch((e: ApiError) => setFundError(e));
  }, []);
  useEffect(() => {
    if (wantsSec && !fundEnv) void loadFund(false);
  }, [wantsSec, fundEnv, loadFund]);
  const latest = useLatest(rows);
  const open = (i: number) => {
    const r = latest.current[i];
    if (r) navigate(panelId, { fn: "DES", security: { symbol: listedSymbol(r[0]) }, args: [] });
  };

  const columns = useMemo<Column<UniverseRow>[]>(() => {
    const d = env?.data;
    return [
      { title: "SYMBOL", width: india ? 14 : 8, link: (r) => listedSymbol(r[0]), text: (r) => r[0], color: () => "acc" },
      { title: "NAME", width: 26, link: (r) => listedSymbol(r[0]), text: (r) => r[1], color: () => "dim" },
      { title: "LAST", width: 10, align: "right", text: (r) => fmtPrice(r[2]) },
      { title: "CHG", width: 9, align: "right", text: (r) => fmtChg(r[3], r[2]), color: (r) => dirColor(r[3]) },
      { title: "%CHG", width: 8, align: "right", text: (r) => fmtPct(r[4]), color: (r) => dirColor(r[4]) },
      // India: the ratios stand next to the price (they are why one screens that list). COUNTRY and IPO say nothing there and go.
      ...(india && ratios ? ratioCols(fund, INDIA_FIELDS) : []),
      { title: "VOLUME", width: 8, align: "right", text: (r) => fmtBig(r[5]) },
      { title: "MKT CAP", width: 8, align: "right", text: (r) => fmtBig(r[6]) },
      ...(india ? [] : [{ title: "CTRY", width: 14, text: (r: UniverseRow) => d?.countries[r[7]] ?? "", color: () => "dim" as const }]),
      { title: "SECTOR", width: 22, text: (r) => d?.sectors[r[9]] ?? "", color: () => "val" },
      { title: "INDUSTRY", width: 30, text: (r) => d?.industries[r[10]] ?? "", color: () => "dim" },
      ...(india ? [] : [{ title: "IPO", width: 4, align: "right" as const, text: (r: UniverseRow) => (r[8] == null ? "" : String(r[8])), color: () => "dim" as const }]),
      // The SEC columns appear only while a formula field is in use, so the plain screener keeps its width.
      ...(wantsSec && fund ? ratioCols(fund, SEC_FIELDS) : []),
      // When the SEC figures were public: PERIOD END of the figures and the date their filing reached EDGAR.
      // A blank FILED means the filing is not in the loaded EDGAR indexes (the panel note says how many rows).
      ...(ratios && fund
        ? [
            { title: "PERIOD END", width: 10, text: (r: UniverseRow) => fundEnd?.[r[0]] ?? "", color: () => "dim" },
            ...(india ? [] : [{ title: "FILED", width: 10, text: (r: UniverseRow) => fundFiled?.[r[0]] ?? "", color: () => "dim" as const }]),
          ] satisfies Column<UniverseRow>[]
        : []),
    ];
  }, [env, india, wantsSec, ratios, fund, fundEnd, fundFiled]);

  useCsvExport(panelId, () => (result ? gridCsv(`EQS_${args.join("_") || "ALL"}`, columns, rows) : null));

  usePanelRefresh(panelId, () => { void load(true); if (wantsSec) void loadFund(true); });
  useStaleFollowUp(env, !!env?.stale, () => void load(true));
  useEffect(
    () =>
      registerPanelKeys(panelId, (e) => {
        const g = grid.current;
        const cur = latest.current;
        if (navKey(e, g, cur.length)) return true;
        switch (e.key) {
          case "Enter":
            open(g?.selected() ?? -1);
            return true;
        }
        return false;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `open` reads only `latest` and the panel's id
    [panelId, latest],
  );

  const errors = result?.compiled.errors ?? filter.errors;
  return (
    <div className="fn">
      {Bar && (
        <Bar
          panelId={panelId} filter={filter} env={env} matches={rows.length} loading={loading} cols={cols} onCols={setCols}
          note={!ratios ? null : india ? (env ? "ratios: last 12 months" : null) : fundEnv ? `ratios: SEC filings, ${fundEnv.data.year}` : fundError ? null : "loading the ratios from SEC filings"}
        />
      )}
      {!Bar && <div className="line">
        <span className="acc">EQS</span>
        {env && ` · ${env.data.count} IN UNIVERSE (${india ? "INDIA, NSE" : env.data.market.toUpperCase()}) · `}
        {result && <span className="acc">{rows.length} MATCH</span>}
        {result && result.compiled.terms.length > 0 && ` · ${result.compiled.terms.join(" ")}`}
        {result && result.compiled.terms.length === 0 && <span className="dim"> · NO FILTER (SORTED BY MKT CAP)</span>}
        {env && ` · ${(env.source ?? "").toUpperCase()}`}
        {env?.data.as_of_text && <span className="dim"> · {env.data.as_of_text.toUpperCase()}</span>}
        {env && <span className={env.stale ? "warn" : "dim"}> · {env.stale ? "STALE " : "AGE "}{fmtAge(env.age_s)}</span>}
        {loading && <span className="dim"> · LOADING…</span>}
        {india && env && <span className="dim"> · {env.data.currency} · RATIOS: LAST 12 MONTHS (TRADINGVIEW)</span>}
        {wantsSec && fundEnv && <span className="dim"> · SEC FIGURES CY{fundEnv.data.year} ({fundEnv.data.source.toUpperCase()})</span>}
        {wantsSec && !fundEnv && !fundError && <span className="dim"> · LOADING SEC FIGURES…</span>}
        <span className="dim legend"> · J/K MOVE · ENTER DES · E CSV · F5 REFRESH</span>
      </div>}
      {english && (
        <div data-testid="eqs-interp">
          <span className="acc">SHOWING:</span> {english.summary.length ? english.summary.join(", ") : "ALL SECURITIES"}
          <span className="dim"> · FROM "{args.join(" ").toUpperCase()}"</span>
        </div>
      )}
      {english && interpretNotes(english).map((n) => (
        <div key={n} className="warn" data-testid="eqs-interp-note">{n}</div>
      ))}
      {errors.length > 0 && <div className="err">{errors.join(" · ")} · EXAMPLE: {USAGE}</div>}
      {wantsSec && fundEnv && fundEnv.data.notes.map((n) => <div key={n} className="warn" data-testid="eqs-fund-note">{n}</div>)}
      {wantsSec && fundError && <div className="err">SEC FIGURES: {fundError.message}</div>}
      {error && (
        <div className="err">
          {error.message}
          {error.detail && <span className="dim"> ({error.detail})</span>}
        </div>
      )}
      {result && !rows.length && !errors.length && <div className="warn">NO SECURITIES MATCH THE FILTER</div>}
      <Grid
        ref={grid} columns={columns} rows={rows}
        {...(Bar && {
          onOpen: open, sorted: sortedBy(filter),
          onHeader: (title: string) => { const next = sortBy(filter, title); if (next) replaceView(panelId, (v) => ({ ...v, args: next })); },
        })}
      />
    </div>
  );
}
