/**
 * BT (Phase 12): backtest a rule on historical bars. `BT AAPL SMA20>SMA50 1D 5Y [SHORT] [FEES=bps] [SLIP=bps] ...`
 * The rule is checked here first (bt/ruleParse.ts mirrors the backend parser), then POST /api/bt/run starts a job;
 * `J` frames drive the progress line and the finished run is fetched by id. Every result carries the labels of
 * spec decision L (historical simulation, data sources and age, ADJ/RAW, fees, slippage, engine, warm-up).
 * V / Shift+V cycle CHART / METRICS / TRADES / CODE (1-4 pick one; Tab stays the global next-panel key). Nothing is invented: failures show the backend's error.
 * M / W (or `BT MC|WF <SYMBOLS> <RULE> ...`) start a Monte Carlo or walk-forward job on the open run; each result adds a
 * view (MC: text histogram of the shuffled Sharpe ratios; WF: one row per window), numbers straight from Vibe's functions.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { btStructure, lastOsa, NO_OSA } from "../bt/optionsStructure";
import { fmtMetric,METRIC_ROWS, type MetricRow } from "../bt/metricsFormat";
import { BT_USAGE, isBtRun, parseBtArgs, parseRule, runSource, type BtRun } from "../bt/ruleParse";
import { fmtP, histogram, MC_NOTE } from "../bt/validationFormat";
import { useGuiView } from "../chart/guiParts";
import { ChartView, type BarData, type ChartHandle } from "../chart/ChartView";
import { Grid, type CellColor, type Column, type GridHandle } from "../components/Grid";
import { PanelNote } from "../components/PanelNote";
import { termProps } from "../gui/term";
import { useGuiShell } from "../settings/runtime";
import { BtStarter } from "./BtStarter";
import { BtRuleLazy } from "./BtRuleLazy";
import { ruleToSentence } from "./ruleSentence";
import { downloadBlob, downloadText } from "../csv";
import { BT_EXPORTS, EXPORT_WORDS, exportFileName, rulesOnlyRefusal } from "../bt/exportFormats";
import { fmtAge, fmtNum, fmtPct, fmtPrice } from "../format";
import { dispatchPanelKey, registerPanelKeys } from "../keys/panelKeys";
import { btApi } from "../net/btApi";
import { ApiError } from "../net/core";
import type { BtMcResult, BtRunFull, BtRunRequest, BtTrade, BtWfResult, BtWfWindow } from "../net/types";
import { isActive, progressText } from "../net/jobFrames";
import { adoptJob, cancelJob, fetchJob, useJob } from "../net/jobs";
import { afterPaint, commandStartedAt, gauges, series } from "../perf/metrics";
import { navKey } from "../keys/gridNav";
import { useLatest } from "../state/useLatest";
import { replaceView } from "../state/workspace";
import BtEditor from "./BtEditor";
import BtLive from "./BtLive";
import BtOpt from "./BtOpt";
import BtRuns from "./BtRuns";
import type { FunctionProps } from "./registry";
import { gridCsv, useCsvExport, type CsvTable } from "./tableExport";
import { errText } from "../net/errText";

const BASE_VIEWS = ["CHART", "METRICS", "TRADES", "CODE"] as const;
type View = (typeof BASE_VIEWS)[number] | "MC" | "WF";
const EXPORT_USAGE = `USAGE: BT EXPORT <RUNID> [${EXPORT_WORDS}]  (PINE and MQL5: rule strategies only; the default is PINE)`;

/** Builds the export on the server and saves it as a file; resolves to the file name. */
async function exportAndSave(id: string, word: string): Promise<string> {
  const f = BT_EXPORTS[word.toUpperCase()];
  const file = exportFileName(id, word);
  if (f.binary) return downloadBlob(file, await btApi.exportBlob(id, f.fmt));
  const text = await btApi.exportText(id, f.fmt as "csv" | "pine" | "mql5", f.part ?? "trades");
  return downloadText(file, text);
}
const VAL_NAME = { MC: "MONTE CARLO", WF: "WALK-FORWARD" } as const;

type State =
  | { k: "usage" }
  | { k: "bad"; error: string; rule?: string; col?: number }
  | { k: "later"; text: string }
  | { k: "note"; text: string }
  | { k: "submitting" }
  | { k: "running"; jobId: string }
  | { k: "loading"; runId: string }
  | { k: "done"; run: BtRunFull }
  | { k: "failed"; error: string };


interface MetricLine {
  row: MetricRow;
  v: number | null | undefined;
}
const signColor = (v: number | null | undefined): CellColor => (v == null || v === 0 ? "fg" : v > 0 ? "up" : "down");
const METRIC_COLS: Column<MetricLine>[] = [
  { title: "METRIC", width: 26, text: (m) => m.row.label, color: () => "dim" },
  { title: "VALUE", width: 14, align: "right", text: (m) => fmtMetric(m.row.key, m.v), color: (m) => (m.row.signed ? signColor(m.v) : "fg") },
];

const WF_COLS: Column<BtWfWindow>[] = [
  { title: "WIN", width: 5, align: "right", text: (w) => String(w.window), color: () => "dim" },
  { title: "START", width: 11, text: (w) => w.start },
  { title: "END", width: 11, text: (w) => w.end },
  { title: "RETURN", width: 10, align: "right", text: (w) => fmtPct(w.return * 100), color: (w) => signColor(w.return) },
  { title: "SHARPE", width: 8, align: "right", text: (w) => fmtNum(w.sharpe, 2), color: (w) => signColor(w.sharpe) },
  { title: "MAX DD", width: 9, align: "right", text: (w) => fmtPct(w.max_dd * 100), color: (w) => signColor(w.max_dd) },
  { title: "TRADES", width: 7, align: "right", text: (w) => String(w.trades) },
  { title: "WIN RATE", width: 9, align: "right", text: (w) => `${fmtNum(w.win_rate * 100, 1)}%` },
];

const TRADE_COLS: Column<BtTrade>[] = [
  { title: "SYMBOL", width: 10, link: (t) => t.symbol, text: (t) => t.symbol, color: () => "acc" },
  { title: "SIDE", width: 6, text: (t) => (t.direction > 0 ? "LONG" : "SHORT"), color: (t) => (t.direction > 0 ? "up" : "down") },
  { title: "ENTRY", width: 11, text: (t) => t.entry_time },
  { title: "EXIT", width: 11, text: (t) => t.exit_time },
  { title: "ENTRY PX", width: 11, align: "right", text: (t) => fmtPrice(t.entry_price) },
  { title: "EXIT PX", width: 11, align: "right", text: (t) => fmtPrice(t.exit_price) },
  { title: "SIZE", width: 11, align: "right", text: (t) => fmtNum(t.size, 2) },
  { title: "P&L", width: 12, align: "right", text: (t) => fmtPrice(t.pnl), color: (t) => signColor(t.pnl) },
  { title: "P&L %", width: 9, align: "right", text: (t) => (t.pnl_pct == null ? "—" : fmtPct(t.pnl_pct * 100)), color: (t) => signColor(t.pnl_pct) },
  { title: "FEES", width: 9, align: "right", text: (t) => fmtPrice(t.commission), color: () => "dim" },
  { title: "BARS", width: 6, align: "right", text: (t) => fmtNum(t.holding_bars, 0), color: () => "dim" },
  { title: "EXIT REASON", width: 14, text: (t) => (t.exit_reason ?? "").toUpperCase(), color: () => "dim" },
];

function request(a: BtRun, structure?: Record<string, unknown>) {
  return {
    ...(structure ? { structure } : {}),
    // Phase 25 part 2: a strategy script is sent by name with its raw positional inputs; the server types and checks them.
    ...(a.script ? { script: a.script.name, ...(a.script.inputs.length ? { script_args: a.script.inputs } : {}) }
      : a.strategy ? { strategy: a.strategy } : structure ? {} : { rule: a.rule }),
    symbols: a.symbols, interval: a.interval, range: a.range,
    options: {
      ...(a.short ? { short: true } : {}), ...(a.fees !== undefined ? { fees_bps: a.fees } : {}),
      ...(a.slip !== undefined ? { slip_bps: a.slip } : {}), ...(a.cash !== 100_000 ? { cash: a.cash } : {}),
      ...(a.bench ? { bench: a.bench } : {}), ...(a.mkt ? { engine: a.mkt } : {}),
      ...(a.stop !== undefined ? { stop_pct: a.stop } : {}), ...(a.target !== undefined ? { target_pct: a.target } : {}),
      ...(a.fill ? { fill: a.fill } : {}),
    },
  };
}

/** Equity as a single-value BarData (FRED-style line), benchmark as the compare line, drawdown % for pane 2. */
function chartData(run: BtRunFull) {
  const n = run.equity.length;
  const t = new Float64Array(n);
  const c = new Float64Array(n);
  const dd = new Float64Array(n);
  let peak = -Infinity;
  for (let i = 0; i < n; i++) {
    t[i] = run.equity[i][0];
    c[i] = run.equity[i][1];
    peak = Math.max(peak, c[i]);
    dd[i] = peak > 0 ? (c[i] / peak - 1) * 100 : NaN;
  }
  const data: BarData = { symbol: "EQUITY", interval: run.interval === "1W" ? "1wk" : "1d", tz: "UTC", t, o: c, h: c, l: c, c, v: new Float64Array(n) };
  const bn = run.benchmark.length;
  // Typed arrays filled in one plain loop (no callback or temporary array per point).
  let compare: { symbol: string; t: Float64Array; c: Float64Array } | null = null;
  if (bn) {
    const bt = new Float64Array(bn);
    const bc = new Float64Array(bn);
    for (let i = 0; i < bn; i++) {
      bt[i] = run.benchmark[i][0];
      bc[i] = run.benchmark[i][1];
    }
    compare = { symbol: "BENCH", t: bt, c: bc };
  }
  return { data, compare, drawdown: { title: "DRAWDOWN", v: dd } };
}

/** The whole command, for those who type it. */
const USAGE_LINES = (
  <>
    <div className="dim">{BT_USAGE}</div>
    <div className="dim">RULE TERMS: CLOSE OPEN HIGH LOW VOLUME SMAn EMAn RSIn HIGHn LOWn RETn NUMBER · OPS: &gt; &lt; &gt;= &lt;= CROSS&gt; CROSS&lt; · AND OR</div>
    <div className="dim">EXAMPLE: BT AAPL SMA20&gt;SMA50 1D 5Y · BT SPY,QQQ RSI14&lt;30 1D 10Y SHORT FEES=5 SLIP=5</div>
    <div className="dim">BT EDIT [NAME] = PYTHON STRATEGY EDITOR · BT SAVE &lt;NAME&gt; &lt;RULE&gt; · BT DEL &lt;NAME&gt; · BT &lt;SYMBOLS&gt; @&lt;NAME&gt; RUNS A SAVED ONE</div>
    <div className="dim">BT RUNS LISTS STORED RUNS (C COMPARES TWO) · BT OPEN &lt;RUNID&gt; · BT EXPORT &lt;RUNID&gt; [PINE|MQL5|PDF|XLSX|TRADES|EQUITY|METRICS]</div>
    <div className="dim">BT MC|WF &lt;SYMBOLS&gt; &lt;RULE&gt; … RUNS IT, THEN SHUFFLES ITS TRADES (MC) OR SPLITS IT INTO WINDOWS (WF) · M / W ON AN OPEN RUN DO THE SAME</div>
    <div className="dim">BT OPT AAPL SMA{"{10..50:5}"}&gt;SMA{"{50..200:25}"} 1D 10Y [METHOD=GA] [WF=5] OPTIMISES THE SETTINGS · BT LIVE AAPL @&lt;NAME&gt; = PAPER FORWARD TEST · STOP=5 TARGET=10 [FILL=INTRABAR] = EXITS</div>
  </>
);

export default function BT({ panelId, args, security }: FunctionProps) {
  // GUI shell: buttons for the views and tiles for the numbers, and the starters begin with the chart's stock.
  const Tester = useGuiView("tester");
  const start = Tester ? security?.symbol : undefined;
  const parsed = useMemo(() => parseBtArgs(args), [args]);
  const [state, setState] = useState<State>({ k: "usage" });
  const [view, setView] = useState<View>("CHART");
  const [msg, setMsg] = useState<string | null>(null);
  const grid = useRef<GridHandle>(null);
  const chart = useRef<ChartHandle>(null);
  const t0 = useRef<number | null>(null);
  const jobId = state.k === "running" ? state.jobId : null;
  const job = useJob(jobId);
  const [mc, setMc] = useState<BtMcResult | null>(null);
  const [wf, setWf] = useState<BtWfResult | null>(null);
  const [valRun, setValRun] = useState<{ kind: "MC" | "WF"; jobId: string } | null>(null);
  const valJob = useJob(valRun?.jobId ?? null);

  const load = (runId: string) => {
    setState({ k: "loading", runId });
    const t = performance.now();
    btApi
      .get(runId)
      .then((run) => {
        gauges.set("bt.getMs", performance.now() - t);
        setState((s) => (s.k === "loading" && s.runId === runId ? { k: "done", run } : s));
      })
      .catch((e) => setState({ k: "failed", error: errText(e) }));
  };

  /** Sends one run request and follows the job. `rule` is only used to point at the column of a bad rule. */
  const post = (req: BtRunRequest, rule?: string) => {
    setState({ k: "submitting" });
    setMsg(null);
    const t = performance.now();
    btApi
      .run(req)
      .then((j) => {
        gauges.set("bt.postMs", performance.now() - t);
        const rec = adoptJob(j);
        // Cached: the answer carries the run (or at least its id). Otherwise the job effect below takes over,
        // also when a J frame finished the job before this answer arrived.
        if (rec.state === "done" && j.run && j.run_id && j.run.id === j.run_id) setState({ k: "done", run: j.run });
        else if (rec.state === "done" && j.run_id) load(j.run_id);
        else setState({ k: "running", jobId: rec.id });
      })
      .catch((e: ApiError) =>
        setState(e.col != null && e.col >= 0 ? { k: "bad", error: e.message, rule, col: e.col } : { k: "failed", error: errText(e) }),
      );
  };

  const submit = (a: BtRun) => {
    let structure: Record<string, unknown> | undefined;
    if (a.mkt === "options") {
      const os = lastOsa(a.symbols[0]);
      if (!os) return setState({ k: "failed", error: NO_OSA });
      structure = btStructure(os, a);
    }
    post(request(a, structure), a.rule);
  };

  /** Starter template (GUI empty state): the template's Python code on one symbol, 1D bars over 5Y, default costs. */
  const runStarter = (code: string, symbol: string) =>
    post({ code, symbols: [symbol.toUpperCase()], interval: "1D", range: "5Y", options: {} });

  /** Rule builder (GUI empty state): the generated rule text on one symbol, 1D bars over 5Y, default costs. */
  const runRuleForm = (rule: string, symbol: string) =>
    post({ rule, symbols: [symbol.toUpperCase()], interval: "1D", range: "5Y", options: {} }, rule);

  /** BT SAVE <NAME> <RULE>: a named rule, run later as `BT <SYMBOLS> @<NAME>`. (Python strategies are saved from BT EDIT.) */
  const saveRule = (name: string | undefined, rule: string) => {
    if (!name || !rule.trim()) return setState({ k: "bad", error: "USAGE: BT SAVE <NAME> <RULE>  (PYTHON STRATEGIES: BT EDIT <NAME>, CTRL+S)" });
    const r = parseRule(rule);
    if (!r.ok) return setState({ k: "bad", error: r.error, rule, col: r.col });
    setState({ k: "note", text: `SAVING ${name}…` });
    btApi
      .putStrategy(name, { rule })
      .then((s) => setState({ k: "note", text: `SAVED RULE ${s.name}: ${rule} · RUN IT: BT <SYMBOLS> @${s.name} 1D 5Y` }))
      .catch((e) => setState({ k: "failed", error: errText(e) }));
  };
  const deleteStrategy = (name: string | undefined) => {
    if (!name) return setState({ k: "bad", error: "USAGE: BT DEL <NAME>" });
    btApi
      .deleteStrategy(name)
      .then(() => setState({ k: "note", text: `DELETED STRATEGY ${name.toLowerCase()}` }))
      .catch((e) => setState({ k: "failed", error: errText(e) }));
  };

  /** Server-built export (Pine for rule runs, CSV parts), saved as a file. */
  const exportRun = (id: string | undefined, what = "PINE") => {
    const w = what.toUpperCase();
    if (!id || !(w in BT_EXPORTS)) return setState({ k: "bad", error: EXPORT_USAGE });
    setState({ k: "note", text: `EXPORTING ${w} OF ${id}…` });
    exportAndSave(id, w)
      .then((file) => setState({ k: "note", text: `EXPORTED ${file}` }))
      .catch((e) => setState({ k: "failed", error: errText(e) }));
  };

  // The command's arguments: validate locally, then submit. A remount (maximize, layout load) re-submits; the
  // backend answers an identical request from its cache at once.
  useEffect(() => {
    const started = commandStartedAt(panelId);
    t0.current = started !== undefined && performance.now() - started < 2000 ? started : null;
    if (!args.length) return setState({ k: "usage" });
    if (!parsed.ok) return setState({ k: "bad", error: parsed.error, rule: parsed.rule, col: parsed.col });
    if (!isBtRun(parsed)) {
      const id = parsed.args[0];
      if (parsed.sub === "RUNS" || parsed.sub === "OPT" || parsed.sub === "LIVE") return setState({ k: "usage" }); // drawn by BtRuns / BtOpt / BtLive
      if (parsed.sub === "OPEN" && state.k === "done" && state.run.id === id) return; // already on screen (see below)
      if (parsed.sub === "OPEN") return id ? load(id) : setState({ k: "bad", error: "USAGE: BT OPEN <RUNID> (BT RUNS LISTS THE IDS)" });
      if (parsed.sub === "EXPORT") return exportRun(id, parsed.args[1]);
      if (parsed.sub === "SAVE") return saveRule(id, parsed.args.slice(1).join(" "));
      if (parsed.sub === "DEL") return deleteStrategy(id);
      return setState({ k: "bad", error: `BT ${parsed.sub}: UNKNOWN SUBCOMMAND` }); // EDIT / LOAD / RUNS are drawn by their own components
    }
    submit(parsed);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- args identity changes only when the command changes
  }, [parsed]);

  // A test started from the forms has no command of its own. In the GUI shell the finished run becomes the panel's view, so it is still
  // there after a look at the paper account or a reload, and "New test" (a plain BT) goes back to the forms.
  const finished = state.k === "done" ? state.run.id : null;
  const formRun = Tester !== undefined && !args.length;
  useEffect(() => {
    if (formRun && finished) replaceView(panelId, (v) => ({ ...v, args: ["OPEN", finished] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a run that has just finished; "New test" empties args while it is still shown
  }, [finished, panelId]);

  // Progress normally arrives as WebSocket `J` frames; a frame lost while the socket reconnects would leave the panel on
  // RUNNING forever, so the job is also re-read every 3 s while it runs (Phase 26, same as BT OPT).
  useEffect(() => {
    if (!jobId) return;
    const timer = setInterval(() => {
      fetchJob(jobId).catch(() => {}); // a failed re-read is retried 3 s later; the job effect below shows real failures
    }, 3000);
    return () => clearInterval(timer);
  }, [jobId]);

  // Job finished: fetch the stored run (the done frame or GET /api/jobs/{id} carries its id).
  useEffect(() => {
    if (!job || state.k !== "running") return;
    if (job.state === "error") return setState({ k: "failed", error: job.error ?? job.msg ?? "THE JOB FAILED" });
    if (job.state === "cancelled") return setState({ k: "failed", error: "CANCELLED" });
    if (job.state !== "done") return;
    const fromResult = (r: unknown) => (r && typeof r === "object" ? (r as { run_id?: string }).run_id : undefined);
    const id = fromResult(job.result);
    if (id) load(id);
    else
      fetchJob(job.id)
        .then((full) => {
          const rid = fromResult(full.result);
          if (rid) load(rid);
          else setState({ k: "failed", error: "THE JOB FINISHED WITHOUT A RUN ID" });
        })
        .catch((e) => setState({ k: "failed", error: errText(e) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the job record only
  }, [job]);

  const run = state.k === "done" ? state.run : null;
  const views = useMemo<View[]>(() => [...BASE_VIEWS, ...(mc ? (["MC"] as const) : []), ...(wf ? (["WF"] as const) : [])], [mc, wf]);
  const shown: View = views.includes(view) ? view : "CHART";

  const finishVal = (kind: "MC" | "WF", result: unknown) => {
    const r = result as { run_id?: string } | null;
    setValRun(null);
    if (!r || r.run_id !== latest.current.run?.id) return;
    if (kind === "MC") setMc(r as BtMcResult);
    else setWf(r as BtWfResult);
    setView(kind);
    setMsg(null);
  };

  const startVal = (kind: "MC" | "WF") => {
    const r = latest.current.run;
    if (!r) return;
    setMsg(`${VAL_NAME[kind]}…`);
    btApi
      .validate(r.id, kind === "MC" ? "mc" : "wf")
      .then((j) => {
        const rec = adoptJob(j);
        if (rec.state === "done" && j.result) finishVal(kind, j.result);
        else setValRun({ kind, jobId: rec.id });
      })
      .catch((e) => setMsg(`ERR: ${errText(e)}`));
  };

  // A new run (or a re-run) drops the old validations; `BT MC|WF ...` starts one as soon as the run is on screen.
  useEffect(() => {
    setMc(null);
    setWf(null);
    setValRun(null);
    if (run && isBtRun(parsed) && parsed.val) startVal(parsed.val);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the run only
  }, [run?.id]);

  // Validation job finished: its result (the done frame carries it, else GET /api/jobs/{id}) becomes a view.
  useEffect(() => {
    if (!valJob || !valRun) return;
    if (valJob.state === "error" || valJob.state === "cancelled") {
      setValRun(null);
      return setMsg(valJob.state === "cancelled" ? "CANCELLED" : `ERR: ${valJob.error ?? valJob.msg ?? "THE JOB FAILED"}`);
    }
    if (valJob.state !== "done") return;
    if (valJob.result) return finishVal(valRun.kind, valJob.result);
    fetchJob(valJob.id)
      .then((full) => finishVal(valRun.kind, full.result))
      .catch((e) => {
        setValRun(null);
        setMsg(`ERR: ${errText(e)}`);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the job record only
  }, [valJob]);

  // First paint first, chart second. The labels, headline numbers and view line are cheap DOM and show the result at once.
  // The chart (two canvas panes over ~2,500 points) costs 50-70 ms of canvas setup and paint, so it is mounted one frame
  // later: `chartFor` holds the id of the run whose chart may draw. The numbers are exact either way; only the picture lags a frame.
  const [chartFor, setChartFor] = useState<string | null>(null);
  // Perf: command submit to the painted result (bench "BT result open to first paint").
  useEffect(() => {
    if (!run) return;
    const start = t0.current;
    const rendered = performance.now();
    t0.current = null;
    const runId = run.id;
    afterPaint(() => {
      if (start !== null) {
        series.btOpen.push(performance.now() - start);
        gauges.set("bt.renderMs", performance.now() - rendered);
      }
      setChartFor(runId); // now the chart may mount
    });
  }, [run]);

  const metricRows = useMemo<MetricLine[]>(() => (run ? METRIC_ROWS.map((row) => ({ row, v: run.metrics[row.key] })) : []), [run]);
  const trades = run?.trades ?? [];
  const chartBits = useMemo(() => (run ? chartData(run) : null), [run]);
  useEffect(() => {
    if (shown === "METRICS" || shown === "TRADES" || shown === "WF") grid.current?.moveTo(0);
  }, [shown, run]);

  const latest = useLatest({ state, view: shown, views, run, metricRows, parsed, job, valJob, valRun, mc, wf });
  const name = run ? `BT_${run.symbols.slice(0, 3).join("-")}` : "BT";
  useCsvExport(panelId, (): CsvTable | null => {
    const { run: r, view: v, metricRows: m } = latest.current;
    if (!r) return null;
    if (v === "METRICS") return gridCsv(`${name}_METRICS`, METRIC_COLS, m, [{ title: "RAW", text: (x) => x.v ?? "" }]);
    if (v === "WF" && latest.current.wf) return gridCsv(`${name}_WALKFORWARD`, WF_COLS, latest.current.wf.windows);
    if (v === "MC" && latest.current.mc) {
      const h = histogram(latest.current.mc.sharpe_samples, HIST_BINS, latest.current.mc.actual_sharpe);
      return { name: `${name}_MONTECARLO`, header: ["SHARPE FROM", "SHARPE TO", "SHUFFLES", "CONTAINS ACTUAL"], rows: h.map((b) => [b.lo, b.hi, b.count, b.actual ? "YES" : ""]) };
    }
    if (v === "TRADES") return gridCsv(`${name}_TRADES`, TRADE_COLS, r.trades);
    const bench = new Map(r.benchmark.map(([t, b]) => [t, b]));
    return {
      name: `${name}_EQUITY`, header: ["DATE", "EQUITY", "BENCHMARK"],
      rows: r.equity.map(([t, e]) => [new Date(t * 1000).toISOString().slice(0, 10), e, bench.get(t) ?? ""]),
    };
  });

  useEffect(
    () =>
      registerPanelKeys(panelId, (e) => {
        if (e.key === "Shift" || e.key === "Control" || e.key === "Alt" || e.key === "Meta") return false;
        const { state: s, view: v, views: vs, run: r, metricRows: m, parsed: p, job: j, valJob: vj, valRun: vr, mc: mcr, wf: wfr } = latest.current;
        // Tab is the global next-panel key and never reaches a panel: V / Shift+V cycle the views, 1-4 pick one.
        if ((e.key === "v" || e.key === "V") && r) {
          const i = vs.indexOf(v);
          setView(vs[(i + (e.key === "V" ? vs.length - 1 : 1)) % vs.length]);
          return true;
        }
        const d = Number(e.key);
        if (r && d >= 1 && d <= vs.length) {
          setView(vs[d - 1]);
          return true;
        }
        if ((v === "METRICS" || v === "TRADES") && r && navKey(e, grid.current, v === "METRICS" ? m.length : r.trades.length)) return true;
        if (v === "WF" && wfr && navKey(e, grid.current, wfr.windows.length)) return true;
        if (v === "CHART" && r) {
          const c = chart.current;
          if (e.key === "h" || e.key === "ArrowLeft") return c?.pan(-10), true;
          if (e.key === "l" || e.key === "ArrowRight") return c?.pan(10), true;
          if (e.key === "+" || e.key === "=") return c?.zoom(0.8), true;
          if (e.key === "-") return c?.zoom(1.25), true;
        }
        const k = e.key.toLowerCase();
        if (k === "r" && isBtRun(p) && s.k !== "running" && s.k !== "submitting") {
          submit(p);
          return true;
        }
        const word = ({ p: "PINE", q: "MQL5", d: "PDF", b: "XLSX" } as Record<string, string>)[k];
        if (word && r) {
          if (BT_EXPORTS[word].rulesOnly && !r.rule) setMsg(`${e.key.toUpperCase()}: ${rulesOnlyRefusal(word)}`);
          else {
            setMsg(`EXPORTING ${word}…`);
            exportAndSave(r.id, word)
              .then((file) => setMsg(`EXPORTED ${file}`))
              .catch((err) => setMsg(`ERR: ${errText(err)}`));
          }
          return true;
        }
        if ((k === "m" || k === "w") && r) {
          const kind = k === "m" ? "MC" : "WF";
          if (vr) setMsg(`${VAL_NAME[vr.kind]} IS STILL RUNNING`);
          else if ((kind === "MC" ? mcr : wfr) != null) setView(kind);
          else startVal(kind);
          return true;
        }
        if (vr && vj && isActive(vj.state) && (k === "x" || e.key === "Escape")) {
          setMsg(`CANCELLING ${vj.id}…`);
          cancelJob(vj.id).catch((err) => setMsg(`ERR: ${errText(err)}`));
          return true;
        }
        if (k === "x" || (e.key === "Escape" && s.k === "running")) {
          if (s.k !== "running" || !j || !isActive(j.state)) return k === "x";
          setMsg(`CANCELLING ${j.id}…`);
          cancelJob(j.id).catch((err) => setMsg(`ERR: ${errText(err)}`));
          return true;
        }
        if (k === "s" && r) {
          setMsg(r.code ? "S: COPY THE CODE FROM THE CODE VIEW INTO BT EDIT <NAME> AND PRESS CTRL+S" : "S: BT SAVE <NAME> <RULE> SAVES THIS RULE; PYTHON STRATEGIES ARE SAVED FROM BT EDIT <NAME>");
          return true;
        }
        return false;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- everything is read through `latest`
    [panelId, latest],
  );

  const press = (key: string) => dispatchPanelKey(panelId, new KeyboardEvent("keydown", { key }));
  if (parsed.ok && parsed.sub === "RUNS") return <BtRuns panelId={panelId} />;
  if (parsed.ok && parsed.sub === "OPT") return <BtOpt panelId={panelId} args={parsed.args} />;
  if (parsed.ok && parsed.sub === "LIVE") return <BtLive panelId={panelId} args={parsed.args} />;
  if (parsed.ok && (parsed.sub === "EDIT" || parsed.sub === "LOAD")) return <BtEditor panelId={panelId} name={parsed.args[0]} />;
  return (
    <div className="fn bt bt-own">
      {!(Tester && state.k === "usage") && <Head parsed={isBtRun(parsed) ? parsed : null} run={run} />}
      {state.k === "usage" && (
        <>
          {/* Nothing open yet: say how to start one (the full usage stays below for reference). */}
          {!Tester && <PanelNote kind="empty" hint="Run one: BT AAPL SMA20>SMA50 1D 5Y. BT RUNS lists stored runs. In Terminal mode the command line at the top takes the same command.">
            NO BACKTEST OPEN
          </PanelNote>}
          <BtStarter key={start} start={start} onRun={runStarter} />
          <BtRuleLazy key={`rule ${start}`} start={start} onRun={runRuleForm} />
          {Tester ? <details className="bt-details"><summary>Typed commands and rule words</summary>{USAGE_LINES}</details> : USAGE_LINES}
        </>
      )}
      {state.k === "bad" && <BadRule {...state} />}
      {state.k === "later" && <div className="warn">{state.text}</div>}
      {state.k === "note" && <div className="dim">{state.text}</div>}
      {state.k === "submitting" && <PanelNote kind="loading">FETCHING BARS AND SUBMITTING…</PanelNote>}
      {state.k === "running" && (
        <div className="line">
          <span className="acc">RUNNING </span>
          {progressText(job?.progress ?? 0)} <span className="dim">{job?.msg ?? job?.state.toUpperCase() ?? "QUEUED"} · {Tester ? <button type="button" className="st-link" onClick={() => press("x")}>Stop</button> : "X CANCEL"}</span>
        </div>
      )}
      {valRun && (
        <div className="line">
          <span className="acc">{VAL_NAME[valRun.kind]} </span>
          {progressText(valJob?.progress ?? 0)} <span className="dim">{valJob?.msg ?? valJob?.state.toUpperCase() ?? "QUEUED"} · {Tester ? <button type="button" className="st-link" onClick={() => press("x")}>Stop</button> : "X CANCEL"}</span>
        </div>
      )}
      {state.k === "loading" && <PanelNote kind="loading">LOADING RUN {state.runId}…</PanelNote>}
      {state.k === "failed" && (
        <PanelNote kind="error" hint="Fix the command and run it again, or BT RUNS to open an earlier run.">
          ERR: {state.error}
        </PanelNote>
      )}
      {msg && <div className="dim">{msg}</div>}
      {run && (
        <>
          <Labels run={run} />
          {Tester ? <Tester panelId={panelId} run={run} views={views} view={shown} onView={(v) => setView(v as View)} /> : (
            <>
              <Headline run={run} />
              <div className="line">
                VIEW <span className="bt-view acc">{shown}</span>
                <span className="dim legend"> · V NEXT VIEW (1-{views.length}: {views.join(" ")}) · M MONTE CARLO · W WALK-FORWARD · R RE-RUN · E EXPORT CSV · P PINE · Q MQL5 · D PDF · B XLSX{shown === "CHART" ? " · H/L PAN · +/- ZOOM" : shown === "MC" || shown === "CODE" ? "" : " · J/K MOVE"}</span>
              </div>
            </>
          )}
          {shown === "CHART" && chartBits && chartFor !== run.id && <div className="dim">DRAWING CHART…</div>}
          {shown === "CHART" && chartBits && chartFor === run.id && (
            <ChartView key={run.id} ref={chart} data={chartBits.data} compare={chartBits.compare} type="LINE" log={false} readoutLabel="EQUITY" lowerPane={chartBits.drawdown} />
          )}
          {shown === "METRICS" && <Grid ref={grid} columns={METRIC_COLS} rows={metricRows} />}
          {shown === "TRADES" && (trades.length ? <Grid ref={grid} columns={TRADE_COLS} rows={trades} /> : <PanelNote kind="empty" hint="The rule never fired in this window. Try a longer range or a looser rule, e.g. BT AAPL SMA20>SMA50 1D 10Y.">NO TRADES IN THIS RUN</PanelNote>)}
          {shown === "CODE" && <pre className="desc">{run.script ? runSource(run) : (run.rule ?? run.code ?? (run.strategy ? `STRATEGY ${run.strategy}` : "—"))}</pre>}
          {shown === "MC" && mc && <McView mc={mc} />}
          {shown === "WF" && wf && (
            <>
              <WfSummary wf={wf} />
              <Grid ref={grid} columns={WF_COLS} rows={wf.windows} />
            </>
          )}
        </>
      )}
    </div>
  );
}

const HIST_BINS = 20;

function McView({ mc }: { mc: BtMcResult }) {
  const rows = useMemo(() => histogram(mc.sharpe_samples, HIST_BINS, mc.actual_sharpe), [mc]);
  const b = mc.bootstrap;
  return (
    <div>
      <div className="line warn">
        {mc.labels.headline} · {mc.labels.validation}
      </div>
      <div className="line">
        ACTUAL SHARPE <span className="acc">{fmtNum(mc.actual_sharpe, 2)}</span> · SHUFFLED MEAN {fmtNum(mc.simulated_sharpe_mean, 2)} (P5 {fmtNum(mc.simulated_sharpe_p5, 2)} · P95{" "}
        {fmtNum(mc.simulated_sharpe_p95, 2)}) · P-VALUE <span className="acc">{fmtP(mc.p_value_sharpe)}</span>
        <span className="dim"> = SHUFFLES WITH A SHARPE AT LEAST AS HIGH</span>
      </div>
      <div className="line">
        ACTUAL MAX DD <span className="acc">{fmtPct(mc.actual_max_dd * 100)}</span> · P-VALUE <span className="acc">{fmtP(mc.p_value_max_dd)}</span>
        <span className="dim"> = SHUFFLES WITH A DRAWDOWN NO DEEPER · {mc.n_trades} TRADES · {mc.n_simulations} SHUFFLES</span>
      </div>
      <div className="line">
        {b.error ? (
          <span className="err">BOOTSTRAP: {b.error.toUpperCase()}</span>
        ) : (
          <>
            BOOTSTRAP SHARPE {fmtNum((b.confidence ?? 0) * 100, 0)}% CI{" "}
            <span className="acc">
              {fmtNum(b.ci_lower, 2)} TO {fmtNum(b.ci_upper, 2)}
            </span>{" "}
            · MEDIAN {fmtNum(b.median_sharpe, 2)} · SHARPE &gt; 0 IN {fmtP(b.prob_positive)} OF {b.n_bootstrap} RESAMPLES
          </>
        )}
      </div>
      <div className="line dim">{MC_NOTE}</div>
      <pre className="desc" data-testid="mc-hist">
        {"SHUFFLED SHARPE          SHUFFLES\n"}
        {rows.map((r) => `${fmtNum(r.lo, 2).padStart(7)} TO ${fmtNum(r.hi, 2).padStart(6)} ${"█".repeat(r.bar).padEnd(40)} ${String(r.count).padStart(4)}${r.actual ? "  ◄ ACTUAL" : ""}`).join("\n")}
      </pre>
    </div>
  );
}

function WfSummary({ wf }: { wf: BtWfResult }) {
  return (
    <>
      <div className="line warn">
        {wf.labels.headline} · {wf.labels.validation}
      </div>
      <div className="line">
        {wf.profitable_windows} OF {wf.n_windows} WINDOWS PROFITABLE ({fmtP(wf.consistency_rate)}) · RETURN MEAN {fmtPct(wf.return_mean * 100)} STD {fmtNum(wf.return_std * 100, 2)}% · SHARPE MEAN{" "}
        {fmtNum(wf.sharpe_mean, 2)} STD {fmtNum(wf.sharpe_std, 2)}
      </div>
    </>
  );
}

function Head({ parsed, run }: { parsed: BtRun | null; run: BtRunFull | null }) {
  const gui = useGuiShell();
  const syms = run?.symbols ?? parsed?.symbols;
  if (!syms) return <div className="line"><span className="acc">BT</span> <span className="dim">BACKTEST</span></div>;
  const rule = run ? runSource(run) : parsed?.rule;
  const sentence = gui && rule ? ruleToSentence(rule) : null;
  return (
    <>
      <div className="line">
        <span className="acc">BT</span> {syms.join(",")} · {rule} · {run?.interval ?? parsed?.interval} {run?.range ?? parsed?.range}
        {run?.engine && (
          <span className="dim"> · <span {...termProps("ENGINE", gui)}>{gui ? "MARKET" : "ENGINE"}</span> {run.engine.toUpperCase()}</span>
        )}
      </div>
      {sentence && <div className="line dim bt-rule-says" data-testid="bt-rule-says">{sentence}</div>}
    </>
  );
}

function BadRule({ error, rule, col }: { error: string; rule?: string; col?: number }) {
  const hasCol = rule !== undefined && col !== undefined && col >= 0;
  return (
    <div>
      <div className="err">
        {hasCol ? "BAD RULE" : "BT"}: {error}
        {hasCol && ` AT COLUMN ${col + 1}`}
      </div>
      {hasCol && (
        <pre className="desc">
          {rule}
          {"\n"}
          <span className="err">{" ".repeat(col) + "^"}</span>
        </pre>
      )}
      {!hasCol && <div className="dim">{BT_USAGE}</div>}
    </div>
  );
}

function Labels({ run }: { run: BtRunFull }) {
  const gui = useGuiShell();
  const l = run.labels;
  const sources = l.sources ?? [];
  return (
    <>
      {gui ? (
        // GUI: the label stays on its own line; the settings behind the run go under "Details" (a native <details>, so
        // Enter/Space on the summary opens it from the keyboard). Same numbers, plainer words, glossary terms.
        <>
          <div className="line bt-sim bt-sim-gui">{l.headline}</div>
          <details className="bt-details">
            <summary>Details of this run</summary>
            <div className="line dim">
              <span {...termProps("ADJUSTED CLOSE", true)}>{l.prices} closes</span> · fees {fmtNum(l.fees_bps, 0)} <span {...termProps("BPS", true)}>bps</span> ·{" "}
              <span {...termProps("SLIPPAGE", true)}>slippage</span> {fmtNum(l.slip_bps, 0)} bps ·{" "}
              <span {...termProps("WARM-UP BARS", true)}>{l.warmup_bars} warm-up bars</span>
              {l.short_rule ? ` · ${l.short_rule.toLowerCase()}` : l.short ? " · shorts allowed" : " · long only"}
            </div>
          </details>
        </>
      ) : (
        <div className="line warn bt-sim">
          {l.headline} · {l.prices} CLOSES · FEES {fmtNum(l.fees_bps, 0)} BPS · SLIP {fmtNum(l.slip_bps, 0)} BPS · WARM-UP {l.warmup_bars} BARS
          {l.short_rule ? ` · ${l.short_rule}` : l.short ? " · SHORTS ALLOWED" : " · LONG ONLY"}
        </div>
      )}
      {l.stops ? <div className="line dim bt-stops">EXITS: {l.stops}</div> : null}
      <div className="line dim bt-data">
        DATA:{" "}
        {sources.length
          ? sources.map((s, i) => (
              <span key={i} className={s.stale ? "warn" : undefined}>
                {i ? " · " : ""}
                {s.symbol ? `${s.symbol} ` : ""}
                {(s.name ?? "UNKNOWN SOURCE").toUpperCase()}
                {s.age_s != null ? ` ${fmtAge(s.age_s)} OLD` : ""}
                {s.stale ? " STALE" : ""}
              </span>
            ))
          : "SOURCE NOT REPORTED"}
        {l.data_note ? <span className="warn"> · {l.data_note}</span> : null}
        {l.benchmark ? ` · BENCH ${l.benchmark}` : ""}
        {l.costs ? ` · COSTS ${l.costs}` : ""}
      </div>
    </>
  );
}

function Headline({ run }: { run: BtRunFull }) {
  const gui = useGuiShell();
  const m = run.metrics;
  // GUI wording: plain labels, each with a glossary entry (hover or keyboard focus). Keyboard only keeps its short codes.
  const L = (term: string, gui_: string, term_: string) => <span className="ps-l" {...termProps(term, gui)}>{(gui ? gui_ : term_) + " "}</span>;
  const item = (term: string, guiLabel: string, termLabel: string, key: string, signed = true) => (
    <>
      {" · "}
      {L(term, guiLabel, termLabel)}<span className={`ps-v ${signed ? (m[key] == null || m[key] === 0 ? "" : m[key]! > 0 ? "up" : "down") : ""}`}>{fmtMetric(key, m[key])}</span>
    </>
  );
  return (
    <>
      {gui && m.final_value != null && m.total_return != null && (
        // One plain sentence first, built only from the numbers already shown below.
        <div className="line bt-sentence" data-testid="bt-sentence">
          The strategy ended at {fmtMetric("final_value", m.final_value)}, {fmtMetric("total_return", m.total_return)} in total
          {m.excess_return != null ? `; against the benchmark that is ${fmtMetric("excess_return", m.excess_return)}` : ""}.
        </div>
      )}
      <div className="line bt-head">
        {L("FINAL VALUE", "FINAL VALUE", "FINAL")}<span className="ps-v">{fmtMetric("final_value", m.final_value)}</span>
        {item("TOTAL RETURN", "TOTAL RETURN", "TOTAL", "total_return")}
        {item("ANNUAL RETURN", "PER YEAR", "ANNUAL", "annual_return")}
        {item("MAX DRAWDOWN", "WORST DROP", "MAX DD", "max_drawdown")}
        {item("SHARPE", "SHARPE", "SHARPE", "sharpe", false)}
        {item("TRADES", "TRADES", "TRADES", "trade_count", false)}
        {item("VS BENCHMARK", "VS BENCHMARK", "VS BENCH", "excess_return")}
      </div>
    </>
  );
}
