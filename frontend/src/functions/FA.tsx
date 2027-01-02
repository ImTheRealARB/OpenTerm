/**
 * Financial analysis. Tabs 1-3 are the statements: SEC XBRL company facts for US companies, Yahoo for NSE and BSE. Tabs 4-9 are ratios, growth, peers,
 * owners and 20 years of history, for a company in any country (`/api/company/accounts`, shaped in faDeep.ts).
 *
 * That second answer also takes over tabs 1-3 when it knows more: the results an Indian company filed with NSE, and every country SEC does not cover.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Grid, type Column, type GridHandle } from "../components/Grid";
import { TabRow } from "../components/TabRow";
import { PanelNote } from "../components/PanelNote";
import { registerPanelKeys } from "../keys/panelKeys";
import { usePanelRefresh } from "./panelRefresh";
import { secApi } from "../net/secApi";
import { researchApi } from "../net/researchApi";
import type { Envelope } from "../net/types";
import { runCommand } from "../gui/run";
import { settingsStore, useGuiShell, useStudio } from "../settings/runtime";
import { useStore } from "../state/store";
import { navKey } from "../keys/gridNav";
import { useLatest } from "../state/useLatest";
import type { FunctionProps } from "./registry";
import { FA_TABS, deepTab, deepView, hasQuarters, isStatement, sourceName, type AccountsPayload, type FaTab } from "./faDeep";
import { isKeyRequired } from "./KeyRequiredLine";
import { ErrorLine, SEC_UA_HINT, SEC_UA_RE, US_ONLY } from "./panelStatus";
import { Header, useEnvelope } from "./secPanel";
import { faArgs, faRows, unitNote, type FaGridRow, type FaPayload, type FaPeriod } from "./secTables";
import { useCsvExport } from "./tableExport";

const MAX_COLS = 12;
/** NSE lets OpenTerm read one filing a second, so the server answers at once and goes on reading; ask again until it says it is done. */
const POLL_MS = 1500;
/** "Figures in Rs crore", but "Per year" as it stands. */
const inUnit = (unit: string): string => (/^per /i.test(unit) ? unit[0].toUpperCase() + unit.slice(1) : `Figures in ${unit}`);
const NONE: Envelope<AccountsPayload | null> = { data: null, source: "", as_of: 0, stale: false, age_s: 0, fallback_from: [] };

/** A row of either kind: FA's own lines, or a line of a deeper view (`level`, `section` and `symbol` come with those). */
type Row = FaGridRow & { level?: number; section?: boolean; self?: boolean; symbol?: string };

/** Statement lines that are totals or subtotals. In Terminal mode they are drawn brighter ("val") so they stand out from the lines under them. */
const SUBTOTALS = new Set(["revenue", "gross_profit", "operating_income", "pretax_income", "net_income", "current_assets", "total_assets", "current_liabilities", "total_liabilities", "equity", "operating_cf", "investing_cf", "financing_cf"]);

export default function FA({ panelId, security, args, source }: FunctionProps) {
  const symbol = security!.symbol;
  const init = useMemo(() => faArgs(args), [args]);
  const [period, setPeriod] = useState<FaPeriod>(init.period);
  const [tab, setTab] = useState<FaTab>(deepTab(args) ?? init.tab);
  const [offset, setOffset] = useState(0);
  const [sel, setSel] = useState(0);
  const grid = useRef<GridHandle>(null);
  const gui = useGuiShell();
  const studio = useStudio();

  const { env, error, loading, reload } = useEnvelope<FaPayload>(`${symbol}|${period}|${source ?? ""}`, (fresh) => secApi.fa(symbol, period, fresh, source));
  // Apple's statements need one request, so the second answer is asked for only when a tab shows it. Outside the US it may be the only one there is.
  const [basis, setBasis] = useState<"C" | "S">("C");
  const wantDeep = !isStatement(tab) || (symbol.includes(".") && !source);
  const deep = useEnvelope<AccountsPayload | null>(wantDeep ? `${symbol}|${basis}` : "", (fresh) => (wantDeep ? researchApi.accounts(symbol, basis, fresh) : Promise.resolve(NONE)));
  const accounts = deep.env?.data ?? null;
  const reloadDeep = deep.reload;
  useEffect(() => {
    if (!accounts?.loading) return;
    const t = setTimeout(() => void reloadDeep(true), POLL_MS);
    return () => clearTimeout(t);
  }, [accounts, reloadDeep]);
  // SETTINGS NSE ON changes where the numbers come from; the setting reaches the server a moment after it changes here.
  const nse = useStore(settingsStore, (s) => s.nse);
  const nseWas = useRef(nse);
  useEffect(() => {
    if (nseWas.current === nse) return;
    nseWas.current = nse;
    const t = setTimeout(() => void reloadDeep(true), POLL_MS);
    return () => clearTimeout(t);
  }, [nse, reloadDeep]);

  const view = useMemo(() => (accounts ? deepView(accounts, tab, period, offset, MAX_COLS) : null), [accounts, tab, period, offset]);
  // FA's own statements stay in front unless the deeper answer has the filed results, or the normal source has no such company.
  const useDeep = !isStatement(tab) || basis === "S" || (!!view && (view.source === "nse_site" || (!env && !!error)));
  const shaped = useMemo(() => (env && isStatement(tab) ? faRows(env.data, tab, offset, MAX_COLS) : null), [env, tab, offset]);
  const rows = useMemo<Row[]>(
    () => (useDeep ? (view?.rows ?? []).map((r) => ({ ...r, unit: view!.unit, flags: [], tags: [], computed: false })) : (shaped?.rows ?? [])),
    [useDeep, view, shaped],
  );
  const heads = useMemo(() => (useDeep ? (view?.heads ?? []) : (shaped?.periods ?? []).map((p) => p.label)), [useDeep, view, shaped]);
  const total = useDeep ? (view?.total ?? 0) : (env?.data.periods.length ?? 0);

  const columns = useMemo<Column<Row>[]>(() => {
    const cols: Column<Row>[] = [
      {
        title: tab === "PEERS" ? "COMPANY" : "LINE",
        width: 38,
        text: (r) => (r.level === 1 ? `  ${r.label}` : r.label),
        color: (r) => (r.computed || r.level === 1 ? "dim" : r.self ? "warn" : r.level === 2 || (gui && SUBTOTALS.has(r.key)) ? "val" : "fg"),
        link: (r) => (r.self ? undefined : r.symbol),
      },
    ];
    heads.forEach((title, i) =>
      cols.push({
        title,
        width: Math.max(10, title.length + 1),
        align: "right",
        text: (r) => r.cells[i] ?? "",
        color: (r) => (r.cells[i]?.startsWith("-") ? "down" : r.flags[i] === "d" ? "warn" : "val"),
      }),
    );
    return cols;
  }, [heads, tab, gui]);

  const latest = useLatest({ rows, tab, total, offset, accounts });
  useCsvExport(panelId, () => rows.length > 0 && heads.length > 0 ? { name: `FA_${symbol}_${tab}_${period}`, header: ["LINE", ...heads], rows: rows.map((r) => [r.label, ...r.cells]) } : null);

  usePanelRefresh(panelId, () => { void reload(true); if (wantDeep) void reloadDeep(true); });
  useEffect(
    () =>
      registerPanelKeys(panelId, (e) => {
        const g = grid.current;
        const { rows: cur, tab: t, total: all, offset: off, accounts: acc } = latest.current;
        if (navKey(e, g, cur.length)) return true;
        const n = Number(e.key);
        const show = (id: FaTab) => { setTab(id); setOffset(0); };
        if (n >= 1 && n <= FA_TABS.length) {
          show(FA_TABS[n - 1][0]);
          g?.moveTo(0);
          return true;
        }
        switch (e.key) {
          case "Tab": {
            const i = FA_TABS.findIndex(([k]) => k === t);
            show(FA_TABS[(i + (e.shiftKey ? FA_TABS.length - 1 : 1)) % FA_TABS.length][0]);
            return true;
          }
          case "Enter": {
            const row = cur[g?.selected() ?? 0];
            if (!row?.symbol || row.self) return false;
            runCommand(`${row.symbol} FA PEERS`);
            return true;
          }
          case "c":
          case "s":
            if ((acc?.bases.length ?? 0) < 2) return false;
            setBasis(e.key === "c" ? "C" : "S");
            return true;
          case "a":
          case "q":
            setPeriod(e.key === "a" ? "A" : "Q");
            setOffset(0);
            return true;
          case "h":
          case "ArrowLeft":
            // Older periods: the newest column is on the left, like a filing.
            setOffset(Math.min(off + 1, Math.max(0, all - 1)));
            return true;
          case "l":
          case "ArrowRight":
            setOffset(Math.max(0, off - 1));
            return true;
        }
        return false;
      }),
    [panelId, latest],
  );

  const d = env?.data;
  const cur = rows[sel] ?? rows[0];
  const cols = useDeep ? [] : (shaped?.periods ?? []);
  const newest = cols[0];
  const anyDerived = cols.some((p) => p.derived);
  // A plain failure with nothing to show yet gets the shared error note. Key-required and "US filers only" are not
  // failures (they have their own wording), and when older data is on screen ErrorLine says "SHOWING STALE DATA".
  const failure = useDeep && !isStatement(tab) ? deep.error : useDeep ? null : error;
  const failedNote = !!failure && !(useDeep ? deep.env : env) && !isKeyRequired(failure) && failure.message !== US_ONLY;
  const waiting = (useDeep || (wantDeep && !env)) ? deep.loading && !accounts : loading && !env;
  const unit = useDeep ? (view?.unit ?? "") : unitNote(cur?.unit ?? d?.currency ?? "");
  return (
    <div className="fn fa">
      <Header
        title={`FA ${symbol}${d?.name ? ` · ${d.name.toUpperCase()}` : ""}`}
        env={useDeep && deep.env?.data ? { ...deep.env, source: view?.source ?? deep.env.source } : env}
        loading={loading || (deep.loading && !accounts?.loading)}
        extra={!studio && (useDeep ? view?.unit && ` · ${view.unit.toUpperCase()}` : d && ` · ${d.period === "A" ? "ANNUAL" : "QUARTERLY"} · ${unit} · ${d.currency}`)}
        keys="1-9/TAB VIEW · A/Q PERIOD · H/L SCROLL · J/K MOVE · E CSV · F5 REFRESH"
      />
      {/* GUI: the toolbar buttons already switch statements, so the numbered strip (a duplicate) is hidden by CSS and
          this line says which statement and which unit the numbers are in. */}
      {gui && !studio && d && (
        <div className="fa-which" data-testid="fa-which">
          {FA_TABS.find(([k]) => k === tab)?.[1]}{unit && ` · ${inUnit(unit).toUpperCase()}`}
        </div>
      )}
      <TabRow tabs={FA_TABS} active={tab} onPick={(id) => { setTab(id); setOffset(0); grid.current?.moveTo(0); }} />
      {/* GUI mode: which years and how far back stand beside the statement, and each choice shows what is on (the button band of Terminal mode cannot). */}
      {studio && (
        <div className="fa-bar">
          {hasQuarters(tab) && <div className="st-seg" role="group" aria-label="Period">
            {(["A", "Q"] as const).map((k) => <button key={k} type="button" aria-pressed={period === k} title={k === "A" ? "Key A" : "Key Q"} onClick={() => { setPeriod(k); setOffset(0); }}>{k === "A" ? "Annual" : accounts?.tables.some((t) => t.title.startsWith("Half")) ? "Half-yearly" : "Quarterly"}</button>)}
          </div>}
          {(accounts?.bases.length ?? 0) > 1 && (
            <div className="st-seg" role="group" aria-label="Accounts of">
              {(["C", "S"] as const).map((k) => <button key={k} type="button" aria-pressed={basis === k} title={`Key ${k}`} onClick={() => setBasis(k)}>{k === "C" ? "Whole group" : "Company alone"}</button>)}
            </div>
          )}
          {total > heads.length && (
            <>
              <button type="button" className="st-link" title="Key L" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 1))}>{tab === "PEERS" ? "Back" : "Newer"}</button>
              <button type="button" className="st-link" title="Key H" disabled={offset >= total - 1} onClick={() => setOffset(Math.min(offset + 1, total - 1))}>{tab === "PEERS" ? "More columns" : "Older"}</button>
            </>
          )}
          {unit && <span className="st-src">{inUnit(unit).replace("CRORE", "crore").replace("MILLIONS", "millions").replace("PER SHARE", "per share").replace(" OF SHARES", " of shares")}</span>}
        </div>
      )}
      <ErrorLine error={failedNote ? null : failure} hasData={useDeep ? !!accounts : !!env} />
      {accounts?.loading && <div className="dim" data-testid="fa-reading">Reading NSE filings{accounts.loading.total ? `: ${accounts.loading.done} of ${accounts.loading.total}` : ""}. The filed figures appear when all of them are in.</div>}
      {accounts?.nse_off && !isStatement(tab) && <div className="dim" data-testid="fa-nse">NSE website data is off. SETTINGS NSE ON adds results as filed since 2018 and owners by quarter.</div>}
      {useDeep && accounts?.failed.map((f) => <div key={f} className="warn">{f}</div>)}
      {useDeep && view?.note && <div className="dim" data-testid="fa-deep-note">{view.note}</div>}
      {!useDeep && d?.notes?.map((n) => <div key={n} className="warn" data-testid="fa-note">{n}</div>)}
      {failedNote && (
        <PanelNote kind="error" hint={SEC_UA_RE.test(failure.detail ?? "") ? SEC_UA_HINT : "F5 TO RETRY."}>
          {failure.message}
          {failure.detail && ` (${failure.detail})`}
        </PanelNote>
      )}
      {waiting && !failedNote && <PanelNote kind="loading">LOADING FA {symbol}…</PanelNote>}
      {!waiting && (useDeep ? !!accounts : !!d) && rows.length === 0 && !failure && (
        <PanelNote kind="empty" hint={gui ? undefined : "Press 1-9 for another view, A / Q for annual or quarterly, or H to look at older periods."}>
          NO {isStatement(tab) ? tab : FA_TABS.find(([k]) => k === tab)?.[1]} DATA REPORTED FOR {symbol}
        </PanelNote>
      )}
      {/* GUI mode: no empty table under a card that says why there is nothing. */}
      {!(studio && (failedNote || !rows.length)) && <Grid ref={grid} columns={columns} rows={rows} onSelect={setSel} band={(r) => !!r.section} onOpen={(i) => { const r = rows[i]; if (r?.symbol && !r.self) runCommand(`${r.symbol} FA PEERS`); }} />}
      <div className="summary dim fa-sum">
        {useDeep ? (view ? sourceName(view.source) : "") : cur && newest ? `${cur.label} · ${newest.label} · ${cur.tags[0] ?? "—"}` : d && d.source !== "sec" ? d.source.toUpperCase() : studio && !d ? "" : "SEC EDGAR XBRL"}
        {newest?.filed && ` · FILED ${newest.filed}`}
        {newest?.form && ` · ${newest.form}`}
        {anyDerived && <span className="warn"> · * DERIVED (YTD MINUS SHORTER YTD)</span>}
      </div>
    </div>
  );
}
