/**
 * Phase 13: the one panel behind every table function (EE, EEO, ANR, MGMT, SI, DVD, SPLT, CACS, IPO, EVTS, CN, ETF, MEMB,
 * MGR and the valuation tables). A function file is `export default makeResearchPanel({ fn: "ee" })`.
 * Keys: J/K move, V / Shift+V (or 1-9) pick the section, Enter opens the row's link, E exports the visible section, F5 refreshes.
 * Phase 14: a payload may carry `charts` (numeric-axis lines) and a `heat` map; they draw under the table, C cycles them, and
 * H/L/arrows... are left to the grid (the heat cursor moves with Shift+H J K L when the heat map is the visible visual).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Grid, type GridHandle } from "../components/Grid";
import { Notes } from "../components/Notes";
import { labelWords } from "../components/plainCell";
import { TabRow } from "../components/TabRow";
import { HeatMap, type HeatHandle } from "../components/HeatMap";
import { XYChart } from "../components/XYChart";
import { registerPanelKeys } from "../keys/panelKeys";
import { usePanelRefresh } from "./panelRefresh";
import { researchApi } from "../net/researchApi";
import type { Envelope } from "../net/types";
import { gridColumns, cellText, type TablePayload, type TableRow } from "../research/tablePayload";
import { navKey } from "../keys/gridNav";
import { useLatest } from "../state/useLatest";
import { navigate } from "../state/workspace";
import type { RunCtx } from "./quantRun";
import { FUNCTIONS, showsSecurity, type FunctionProps } from "./registry";
import { ErrorLine } from "./panelStatus";
import { Header, openUrl, useEnvelope } from "./secPanel";
import { KeyNeeded } from "./KeyRequiredLine";
import { gridCsv, useCsvExport } from "./tableExport";
import { chipLine, chipsFor } from "./chips";
import { askAi } from "./askAi";
import { useStudio } from "../settings/runtime";
import { PanelNote } from "../components/PanelNote";

export interface ResearchOptions {
  /** Backend route name under /api/research (or /api/valuation, /api/deriv, /api/rates, /api/fund for `api`). */
  fn: string;
  valuation?: boolean;
  api?: "deriv" | "rates" | "fund" | "filings" | "macro" | "india" | "company" | "app";
  /** Enter on a row that names a `symbol` opens that company (rows with a `url` open the page instead). */
  openRows?: boolean;
  /** Query parameters from the panel props; defaults to {symbol}. Return null to show `usage` instead of loading. */
  params?: (p: FunctionProps) => Record<string, string | string[]> | null;
  usage?: string;
  /** Short key hints appended to the header. */
  keys?: string;
  /** Called with each loaded payload (OSA remembers its structure for BT MKT=options). */
  onData?: (d: TablePayload, p: FunctionProps) => void;
  /** An extra panel key; return true when handled. `say` shows a one-line note above the table. */
  onKey?: (e: KeyboardEvent, p: FunctionProps, d: TablePayload | undefined, say: (text: string) => void, row?: TableRow) => boolean;
  /** Phase 15: replaces the GET (quant jobs: POST, wait for the job, return its result). `ctx` carries progress and note callbacks. */
  loader?: (params: Record<string, string | string[]>, ctx: RunCtx) => Promise<Envelope<TablePayload>>;
}

export function makeResearchPanel(opts: ResearchOptions) {
  const defaultParams = (p: FunctionProps) => (p.security ? { symbol: p.security.symbol } : null);
  return function ResearchFunction(props: FunctionProps) {
    const words = useStudio(); // GUI mode: a calm note in place of a warning and an empty table
    const { panelId } = props;
    const params = (opts.params ?? defaultParams)(props);
    const key = `${opts.fn}|${JSON.stringify(params)}`;
    const grid = useRef<GridHandle>(null);
    const heatRef = useRef<HeatHandle>(null);
    const [sec, setSec] = useState(0);
    const [vis, setVis] = useState(0);
    const [progress, setProgress] = useState<string | null>(null);
    const [flash, setFlash] = useState<string | null>(null);
    // Phase 32 question chips: `?` lists 2-3 questions in the flash line; while they show, 1-n opens AI and Esc cancels.
    const [chips, setChips] = useState<string[] | null>(null);
    const alive = useRef({ mounted: true, key });
    alive.current.key = key;
    useEffect(() => {
      // `alive.current` is one object for the panel's whole life (never reassigned), so copying it is exactly equivalent.
      const flag = alive.current;
      flag.mounted = true;
      return () => {
        flag.mounted = false;
      };
    }, []);
    const { env, error, loading, reload } = useEnvelope<TablePayload>(key, (fresh) => {
      if (!params) return Promise.reject({ status: 400, message: opts.usage ?? "USAGE: SEE HELP" });
      if (opts.loader) {
        const mine = key;
        setProgress(null);
        return opts.loader(params, {
          progress: setProgress,
          say: setFlash,
          alive: () => alive.current.mounted && alive.current.key === mine,
        });
      }
      const call = opts.api ? researchApi[opts.api] : opts.valuation ? researchApi.valuation : researchApi.get;
      return call(opts.fn, params as Record<string, string>, fresh) as Promise<Envelope<TablePayload>>;
    });
    const d = env?.data;
    const section = d?.sections[Math.min(sec, (d?.sections.length ?? 1) - 1)];
    const columns = useMemo(() => (section ? gridColumns(section) : []), [section]);
    const rows: TableRow[] = section?.rows ?? [];
    const visuals = useMemo(() => [...(d?.charts ?? []).map((c) => ({ kind: "chart" as const, c })), ...(d?.heat ? [{ kind: "heat" as const, h: d.heat }] : [])], [d]);
    const visual = visuals[Math.min(vis, visuals.length - 1)];
    const latest = useLatest({ rows, count: d?.sections.length ?? 0, visuals: visuals.length, heat: visual?.kind === "heat", d, props, chips });
    useEffect(() => {
      if (d) opts.onData?.(d, props);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- props change identity every render; the payload is what matters
    }, [d]);
    const label = opts.fn.split("/").pop()!.toUpperCase();
    useCsvExport(panelId, () => (section ? gridCsv(`${label}_${d?.symbol ?? "ALL"}_${section.id.toUpperCase()}`, columns, rows) : null));

    useEffect(() => {
      setSec(0);
      setVis(0);
      setFlash(null);
      setChips(null);
    }, [key]);
    useEffect(() => {
      grid.current?.moveTo(0);
    }, [section]);

    usePanelRefresh(panelId, () => { void reload(true); });
    useEffect(
      () =>
        registerPanelKeys(panelId, (e) => {
          if (e.key === "Shift" || e.key === "Control" || e.key === "Alt" || e.key === "Meta") return false;
          const { rows: cur, count, visuals: nvis, heat: heatShown, d: data, props: pp, chips: shown } = latest.current;
          // Chips first: while they show, digits pick a question (not a section) and Esc closes them.
          if (shown) {
            const pick = Number(e.key);
            if (pick >= 1 && pick <= shown.length) {
              setChips(null);
              setFlash(null);
              askAi(shown[pick - 1], setFlash);
              return true;
            }
            if (e.key === "Escape") {
              setChips(null);
              setFlash(null);
              return true;
            }
          }
          if (e.key === "?") {
            const qs = chipsFor(opts.fn, pp.security?.symbol ?? null, data?.title ?? "", pp.args, cur[grid.current?.selected() ?? -1]);
            setChips(qs);
            setFlash(chipLine(qs));
            return true;
          }
          if (opts.onKey?.(e, pp, data, setFlash, cur[grid.current?.selected() ?? -1])) return true;
          if (heatShown && e.shiftKey && "HJKL".includes(e.key)) {
            heatRef.current?.move(e.key === "J" ? 1 : e.key === "K" ? -1 : 0, e.key === "L" ? 1 : e.key === "H" ? -1 : 0);
            return true;
          }
          if (navKey(e, grid.current, cur.length)) return true;
          if (nvis > 1 && (e.key === "c" || e.key === "C")) {
            setVis((v) => (v + 1) % nvis);
            return true;
          }
          if (count > 1 && (e.key === "v" || e.key === "V")) {
            setSec((s) => (s + (e.key === "V" ? count - 1 : 1)) % count);
            return true;
          }
          const n = Number(e.key);
          if (n >= 1 && n <= count) {
            setSec(n - 1);
            return true;
          }
          if (e.key === "Enter") {
            const row = cur[grid.current?.selected() ?? -1];
            if (row?.url) openUrl(row.url);
            else if (opts.openRows && typeof row?.symbol === "string") navigate(panelId, { fn: "DES", security: { symbol: row.symbol }, args: [] });
            return true;
          }
          return false;
        }),
      [panelId, latest, key],
    );

    const noPortfolio = words && !!d && [d.status, d.notes[0], ...d.headline.map((h) => h.value)].some((t) => t?.includes("NO PORTFOLIO YET"));
    return (
      <div className="fn">
        {/* With no portfolio there is no result, so no title, source or age of one either. */}
        {!noPortfolio && (
          <Header
            title={d?.title ?? `${label}${props.security && (!FUNCTIONS.has(label) || showsSecurity({ fn: label, args: props.args })) ? ` ${props.security.symbol}` : ""}`}
            env={env}
            loading={loading}
            keys={`J/K MOVE · ${d && d.sections.length > 1 ? "V SECTION · " : ""}${visuals.length > 1 ? "C CHART · " : ""}E CSV · ? ASK AI · F5 REFRESH${opts.keys ? ` · ${opts.keys}` : ""}`}
          />
        )}
        {d && d.headline.length > 0 && !noPortfolio && (
          <div className="line" data-testid="research-headline">
            {d.headline.map((h, i) => (
              <span key={h.label}>
                {i > 0 && <span className="dim"> · </span>}
                <span className="dim">{words ? labelWords(h.label) : h.label} </span>
                {h.value.startsWith("NOT RUNNABLE") ? <span className="warn">{h.value}</span> : h.value}
              </span>
            ))}
          </div>
        )}
        {d && d.sections.length > 1 && (
          <TabRow testId="research-tabs" tabs={d.sections.map((s) => [s.id, s.title] as const)} active={section?.id} onPick={(k) => setSec(d.sections.findIndex((s) => s.id === k))} />
        )}
        {loading && progress && (
          <div className="line dim" data-testid="research-progress">
            RUNNING {progress}
          </div>
        )}
        {flash && (
          <div className="line acc" data-testid="research-flash">
            {flash}
          </div>
        )}
        <ErrorLine error={error} hasData={!!env} />
        {!noPortfolio && d?.status?.startsWith("NOT RUNNABLE") && !d.headline.some((h) => h.value === d.status) && <div className="warn">{d.status}</div>}
        {d?.key_required.map((k) => (
          <KeyNeeded key={k.key} text={`KEY REQUIRED: set ${k.key} in APIKEYS · ${k.what}`} keyName={k.key} optional={rows.length > 0} />
        ))}
        {section && rows.length === 0 && !error && (words ? <PanelNote kind="empty">{section.note ?? "Nothing to show here."}</PanelNote> : <div className="warn">{section.note ?? `NO ROWS IN ${section.title}`}</div>)}
        {/* Nothing to show at all: the first note says why and what to do, so it stands where the table would be. */}
        {noPortfolio && <PanelNote kind="empty" hint="Add the shares you own first. Everything stays on this computer." actions={[{ label: "Start my portfolio", onClick: () => navigate(panelId, { fn: "PORT", args: ["MAIN"] }) }]}>You have no portfolio yet.</PanelNote>}
        {d && !section && d.notes[0] && !noPortfolio && !(words && d.key_required.length > 0) && (words ? <PanelNote kind="empty">{d.notes[0]}</PanelNote> : <div className="warn">{d.notes[0]}</div>)}
        {(section || !error) && !(words && d && rows.length === 0) && <Grid ref={grid} columns={columns} rows={rows} />}
        {visual && (
          <div className="vis" data-testid="research-visual">
            <div className="line dim">
              {visual.kind === "chart" ? visual.c.title : visual.h.title}
              {visuals.length > 1 ? ` · ${Math.min(vis, visuals.length - 1) + 1}/${visuals.length}${words ? "" : " (C)"}` : ""}
              {visual.kind === "heat" && !words ? " · SHIFT+H J K L MOVES THE CURSOR" : ""}
            </div>
            {visual.kind === "chart" ? <XYChart chart={visual.c} /> : <HeatMap ref={heatRef} heat={visual.h} />}
          </div>
        )}
        <Notes key={d?.title} lines={[rows.length > 0 ? section?.note : null, ...(d?.notes ?? []).slice(section ? 0 : 1)]} />
      </div>
    );
  };
}

export { cellText };
