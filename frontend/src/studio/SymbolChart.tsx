import { useEffect, useMemo, useRef, useState } from "react";
import type { SymbolChartProps } from "../chart/guiParts";
import { DEFAULT_LOOK, type ChartLook } from "../chart/look";
import { plainSource } from "../components/plainSource";
import { fmtAge, fmtPct, priceOf } from "../format";
import { errMessage } from "../net/errText";
import { marketApi } from "../net/marketApi";
import type { BarsAdj, Envelope } from "../net/types";
import { RANGES, rangeChange, type RangeId } from "./ranges";
import { dir } from "./Tabs";

/** A quiet chart: no volume and no grid across. Its own look, not the main chart's settings. */
const LOOK: ChartLook = { ...DEFAULT_LOOK, volume: false, gridV: false, right: 2 };

/**
 * The chart library is the largest file of the app, and this is the only place where the shell itself needs it. So it is asked for with the prices
 * and not at the start: GUI mode opens without it when no chart is on the screen.
 */
let lib: typeof import("../chart/ChartView") | undefined;
const loadLib = () => import("../chart/ChartView").then((m) => (lib = m));

type Answer = { env: Envelope<BarsAdj> } | { error: string };

/** The large chart of a symbol page, with the change over each range on its own button. */
export function SymbolChart({ symbol, quote, reload }: SymbolChartProps) {
  const [range, setRange] = useState<RangeId>("1Y");
  const [got, setGot] = useState<Record<string, Answer>>({});
  const at = useRef<HTMLSpanElement>(null);
  const [chart, setChart] = useState(() => lib);
  const [failed, setFailed] = useState("");
  useEffect(() => {
    if (!chart) loadLib().then(setChart, (e) => setFailed(errMessage(e)));
  }, [chart]);
  const asked = useRef(new Set<string>());
  // Another symbol or a refresh starts again. Five years of daily prices are always asked for: the changes on the buttons come from them.
  const version = `${symbol} ${reload}`;
  useEffect(() => {
    let alive = true;
    for (const r of new Set<RangeId>(["5Y", range])) {
      const key = `${version} ${r}`;
      if (asked.current.has(key)) continue;
      asked.current.add(key);
      marketApi.history(symbol, r, r === "5Y" ? "1d" : undefined, reload > 0).then(
        (env) => setGot((g) => ({ ...g, [key]: { env } })),
        (e) => setGot((g) => ({ ...g, [key]: { error: errMessage(e) } })),
      ).finally(() => alive || asked.current.delete(key));
    }
    return () => {
      alive = false;
    };
  }, [symbol, range, reload, version]);

  const now = got[`${version} ${range}`];
  const env = now && "env" in now ? now.env : undefined;
  const data = useMemo(() => env && chart?.toBarData(env.data), [env, chart]);
  const long = got[`${version} 5Y`];
  const daily = useMemo(() => (long && "env" in long ? chart?.toBarData(long.env.data) : undefined), [long, chart]);
  const change = (id: RangeId): number | null => {
    if (id === "1D") return quote?.data.change_pct ?? null;
    const all = got[`${version} MAX`];
    if (id === "MAX") return all && "env" in all && data && range === "MAX" && data.c.length > 1 ? (data.c[data.c.length - 1] / data.c[0] - 1) * 100 : null;
    return daily ? rangeChange(daily.t, daily.c, id) : null;
  };
  const px = priceOf(symbol);
  return (
    <section className="st-sch" aria-label={`Price of ${symbol}`} data-testid="symbol-chart">
      <div className="st-src">
        <span ref={at} />
        {env && <> {plainSource(env.source)} · {env.stale ? <span className="warn">old data, {fmtAge(env.age_s)}</span> : `${fmtAge(env.age_s)} ago`} · price only, dividends not added</>}
      </div>
      <div className="st-sch-c">
        {chart && data && data.c.length > 1 ? (
          <chart.ChartView key={`${version} ${range}`} data={data} type="AREA" log={false} look={LOOK} onBar={(b) => { if (at.current) at.current.textContent = `${b.date}  ${px(b.c)}  · `; }} />
        ) : (
          <div className="st-empty">{failed ? <span className="err">{failed}</span> : !now || !chart ? "Loading…" : "error" in now ? <span className="err">{now.error}</span> : "Not enough prices for a chart."}</div>
        )}
      </div>
      <div className="st-rgs" role="group" aria-label="Range">
        {RANGES.map((r) => {
          const c = change(r.id);
          return <button key={r.id} type="button" aria-pressed={r.id === range} onClick={() => setRange(r.id)}><span>{r.label}</span><b className={dir(c)}>{c === null ? "–" : fmtPct(c)}</b></button>;
        })}
      </div>
    </section>
  );
}
