import { useEffect, useState } from "react";
import { ApiError } from "../net/core";
import { systemApi } from "../net/systemApi";
import type { SourcesPayload } from "../net/types";
import { sources } from "../net/sources";
import { sourceOf } from "../components/plainSource";
import { useStudio } from "../settings/runtime";
import type { FunctionProps } from "./registry";
import { useCsvExport } from "./tableExport";

const ms = (v: number | null) => (v == null ? "—" : v.toFixed(0));
const ago = (s: number | null) => (s == null ? "—" : s < 60 ? `${s.toFixed(0)}S` : `${(s / 60).toFixed(0)}M`);
/** "4 min", "35 s": how long a source has been down (GUI mode). */
const down = (s: number) => (s < 60 ? `${s.toFixed(0)} s` : `${Math.round(s / 60)} min`);
/** GUI mode: the real name first, then the id the logs and the settings use (several services can belong to one provider). */
const Name = ({ id }: { id: string }) => {
  const name = sourceOf(id);
  return name ? <>{name} <small className="dim" data-raw>{id}</small></> : <span data-raw>{id}</span>;
};
const cls = (status: string) =>
  status === "OK" ? "up" : status === "DOWN" ? "err" : status === "DEGRADED" ? "warn" : "dim";

export default function Sources({ panelId }: FunctionProps) {
  const studio = useStudio();
  const since = (v: number | null) => (studio ? ago(v).toLowerCase() : ago(v)); // "5m", not "5M": that is five months in a table
  const wait = (v: number | null) => (studio && v != null ? `${v.toFixed(0)} ms` : ms(v));
  const [s, setS] = useState<SourcesPayload | null>(null);
  useCsvExport(panelId, () =>
    s
      ? {
          name: "SOURCES",
          header: ["PROVIDER", "STATUS", "P50_MS", "P95_MS", "CALLS", "ERRORS", "TOKENS", "RATE_PER_S", "LAST_OK_AGE_S", "LAST_ERROR"],
          rows: s.providers.map((p) => [p.name, p.status, p.latency_p50_ms, p.latency_p95_ms, p.calls, p.errors, p.tokens_remaining, p.rate_per_s, p.last_ok_age_s, p.last_error]),
        }
      : null,
  );
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const tick = () =>
      systemApi
        .sources()
        .then((v) => {
          sources.set(() => v); // keep the status bar consistent with this screen
          if (alive) {
            setS(v);
            setErr(null);
          }
        })
        .catch((e: ApiError) => alive && setErr(e.message));
    tick();
    const id = setInterval(tick, 2000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  if (!s) return <div className={err ? "err" : "dim"}>{err ?? "LOADING…"}</div>;
  return (
    <div>
      <h2>DATA SOURCES {err && <span className="err">STALE: {err}</span>}</h2>
      {s.fixtures && <div className="warn">FIXTURE MODE: REPLAYING RECORDED RESPONSES, NOT LIVE DATA</div>}
      <table className="t sources">
        <colgroup>
          {/* `ch` = one character, so the columns fit their text in both type sizes. */}
          <col style={{ width: studio ? "30ch" : "20ch" }} />
          <col style={{ width: "13ch" }} />
          <col style={{ width: studio ? "10ch" : "8ch" }} />
          <col style={{ width: studio ? "10ch" : "8ch" }} />
          <col style={{ width: "13ch" }} />
          <col style={{ width: studio ? "18ch" : "13ch" }} />
          <col style={{ width: "9ch" }} />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th>PROVIDER</th>
            <th>STATUS</th>
            <th className="n" title="Half of the answers came faster than this, in milliseconds">{studio ? "Usual" : "P50 MS"}</th>
            <th className="n" title="95 of 100 answers came faster than this, in milliseconds">{studio ? "Slowest" : "P95 MS"}</th>
            <th className="n">{studio ? "Calls / failed" : "CALLS/ERR"}</th>
            <th className="n" title="How many calls may go out now, and how fast that number grows again">{studio ? "Calls left" : "TOKENS"}</th>
            <th className="n">LAST OK</th>
            <th>LAST ERROR</th>
          </tr>
        </thead>
        <tbody>
          {s.providers.map((p) => (
            <tr key={p.name}>
              <td className="acc">{studio ? <Name id={p.name} /> : p.name.toUpperCase()}</td>
              <td className={cls(p.status)}>
                {studio ? (p.status === "OK" ? "OK" : p.status[0] + p.status.slice(1).toLowerCase()) : p.status}
                {p.status === "DOWN" && (studio ? ` ${down(p.down_for_s)}` : ` ${p.down_for_s.toFixed(0)}S`)}
              </td>
              <td className="n">{wait(p.latency_p50_ms)}</td>
              <td className="n">{wait(p.latency_p95_ms)}</td>
              <td className="n">
                {studio ? `${p.calls} / ${p.errors}` : `${p.calls}/${p.errors}`}
              </td>
              <td className="n">
                {p.tokens_remaining.toFixed(0)} {studio ? <small className="dim" data-raw>+{+p.rate_per_s.toFixed(2)} a second</small> : `@${+p.rate_per_s.toFixed(2)}/S`}
              </td>
              <td className="n" data-raw={studio || undefined}>{since(p.last_ok_age_s)}</td>
              {/* GUI mode: a long error goes on over a second line, it is never cut. */}
              <td className="dim" style={studio ? { whiteSpace: "normal" } : undefined}>{p.last_error ? `${p.last_error} (${studio ? `${since(p.last_error_age_s)} ago` : `${ago(p.last_error_age_s)} AGO`})` : ""}</td>
            </tr>
          ))}
          {s.keyed.map((k) => (
            <tr key={k.name}>
              <td className="dim">{studio ? <Name id={k.name} /> : k.name.toUpperCase()}</td>
              <td className={k.status === "RETIRED" ? "err" : "warn"} colSpan={2}>
                {k.status}
              </td>
              <td className="dim" colSpan={5}>
                {k.note}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>FALLBACK ORDER</h2>
      {Object.entries(s.order).map(([cap, names]) => (
        <div key={cap}>
          <span className="dim">{cap.toUpperCase().padEnd(8)}</span> {studio ? names.map((n) => sourceOf(n) ?? n).filter((n, i, a) => n !== a[i - 1]).join(", then ") : names.join(" → ").toUpperCase()}
        </div>
      ))}
      <h2>CACHE</h2>
      <div>
        HIT {s.cache.hit_pct == null ? "—" : s.cache.hit_pct.toFixed(0) + "%"} · FRESH {s.cache.fresh_hits} · STALE{" "}
        {s.cache.stale_hits} · MISS {s.cache.misses} · IN FLIGHT {s.cache.inflight} · MEM {s.cache.mem_entries}
      </div>
      <h2>COVERAGE AND TERMS</h2>
      {s.providers.map((p) => (
        <div key={p.name}>
          <span className="acc">{p.label}</span> <span className="dim">{p.markets}. {p.terms}</span>
        </div>
      ))}
    </div>
  );
}
