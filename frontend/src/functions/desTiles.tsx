/**
 * The company page's own data tiles (DES): the one-year chart, accounts, headlines and holders. Each one loads by itself, so a slow or
 * failed source holds up nobody else, and each prints its own source, age and error. The full screens stay one click away (`FA >`).
 */
import { useEffect, useState } from "react";
import { Headline } from "../components/Headline";
import { Tile } from "../components/Tile";
import { fmtAge, fmtPct, priceOf } from "../format";
import type { ApiError } from "../net/core";
import { marketApi } from "../net/marketApi";
import { researchApi } from "../net/researchApi";
import { secApi } from "../net/secApi";
import type { Envelope, NewsItem } from "../net/types";
import { pollMs } from "../settings/runtime";
import { accountRows, miniChart } from "./desData";
import { sourceName } from "./panelStatus";
import { fmtFrac } from "./secTables";
import { useEnvelope } from "./useEnvelope";

const HEADLINES = 8; // as tall as the accounts tile next to it
const HOLDERS = 5;

export interface TileArgs {
  panelId: number;
  symbol: string;
  gui: boolean;
  /** Goes up by one on every refresh (F5): the tile then asks for a new copy. */
  reload: number;
}

/** `useEnvelope`, plus a fresh load each time the page is refreshed. */
function useTile<T>(symbol: string, reload: number, load: (fresh: boolean) => Promise<Envelope<T>>, refreshMs = 0) {
  const r = useEnvelope<T>(symbol, load, refreshMs);
  const again = r.reload;
  useEffect(() => {
    if (reload > 0) void again(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a refresh asks again; a new symbol is useEnvelope's own job
  }, [reload]);
  return r;
}

/** Who answered and how old the answer is, for the tile's header strip (or the line under the chart). */
function Meta({ env, note }: { env: Envelope<unknown> | null; note?: string }) {
  if (!env) return null;
  return (
    <span className="hb-meta dim">
      {note && `${note} · `}
      {sourceName(env.source)} {fmtAge(env.age_s)}
      {env.stale && <span className="warn"> STALE</span>}
    </span>
  );
}

/** Loading, "nothing there" (a plain answer, so not red) or the failure. With older data still on screen the failure says so. */
function Status({ env, error, loading }: { env: Envelope<unknown> | null; error: ApiError | null; loading: boolean }) {
  if (error) {
    if (error.kind === "not_found" && !env) return <div className="des-note dim">{error.message}</div>;
    return <div className="des-note err">ERR {error.message}{env && <span className="warn"> · SHOWING THE OLDER COPY</span>}</div>;
  }
  return loading && !env ? <div className="des-note dim">LOADING…</div> : null;
}

interface Risk {
  flags: { level: "warn" | "info"; text: string }[];
  checked: string[];
  missing: { check: string; why: string }[];
}

/** Warnings about an Indian company (trading ban, pledged shares, exchange watch lists). It also says what could not be checked:
 *  "no warning" and "not looked at" must never look the same. */
export function RiskLine({ symbol, reload }: Pick<TileArgs, "symbol" | "reload">) {
  const { env, error } = useTile<Risk>(symbol, reload, (fresh) => researchApi.risk(symbol, fresh) as Promise<Envelope<Risk>>);
  if (error) return <div className="dim" data-testid="des-risk">WARNINGS NOT CHECKED: {error.message}</div>;
  if (!env) return null;
  const { flags, checked, missing } = env.data;
  return (
    <div data-testid="des-risk">
      {flags.map((f) => (
        <div key={f.text} className={f.level === "warn" ? "warn" : undefined}>{f.text}</div>
      ))}
      <div className="dim">
        {!flags.length && checked.length > 0 && `NO WARNINGS IN: ${checked.join(", ")}`}
        {missing.length > 0 && `${!flags.length && checked.length ? " · " : ""}NOT CHECKED: ${missing.map((m) => m.check).join(", ")} (${missing[0].why})`}
      </div>
    </div>
  );
}

/** One year of daily closes as a line, inside the price tile. The range (high, low) is on the right, the change under it. */
export function YearChart({ symbol, gui, reload }: Omit<TileArgs, "panelId">) {
  const { env, error, loading } = useTile(symbol, reload, (fresh) => marketApi.history(symbol, "1Y", undefined, fresh));
  const chart = env && miniChart(env.data);
  return (
    <div data-testid="des-chart">
      <Status env={env} error={error} loading={loading} />
      {env && !chart && <div className="des-note dim">NOT ENOUGH DAILY PRICES FOR A CHART</div>}
      {chart && (
        <>
          <div className="des-chart">
            <div className="des-plot">
              <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-label={`${symbol}: daily closes for one year, low ${priceOf(symbol)(chart.low)}, high ${priceOf(symbol)(chart.high)}`}>
                {chart.ticks.map((t) => (
                  <line key={t.x} x1={t.x} x2={t.x} y1={0} y2={100} className="des-tick" />
                ))}
                <polyline points={chart.points} className={chart.changePct < 0 ? "down" : "up"} />
              </svg>
              {chart.ticks.map((t) => (
                <span key={t.x} className="des-month dim" style={{ left: `${t.x / 10}%` }}>
                  {t.label}
                </span>
              ))}
            </div>
            <div className="des-range dim">
              <span>{priceOf(symbol)(chart.high)}</span>
              <span>{priceOf(symbol)(chart.low)}</span>
            </div>
          </div>
          <div>
            <span className="dim">{gui ? "1 year " : "1Y "}</span>
            <span className={chart.changePct < 0 ? "down" : "up"}>{fmtPct(chart.changePct)}</span> <Meta env={env} />
          </div>
        </>
      )}
    </div>
  );
}

/** The last four financial years. Money is in the currency the company reports in, named in the header strip. */
export function AccountsTile({ panelId, symbol, gui, reload }: TileArgs) {
  const { env, error, loading } = useTile(symbol, reload, (fresh) => secApi.fa(symbol, "A", fresh));
  const t = env && accountRows(env.data);
  return (
    <Tile title={gui ? "Accounts" : "ACCOUNTS"} code="FA" security={symbol} panelId={panelId} testId="des-tile-accounts" meta={<Meta env={env} note={t?.unit} />}>
      <Status env={env} error={error} loading={loading} />
      {t && (
        <table className="des-table">
          <thead>
            <tr>
              <th />
              {t.years.map((y) => (
                <th key={y}>{y}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r) => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                {r.cells.map((c, i) => (
                  <td key={t.years[i]} className={r.negative[i] ? "down" : undefined}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Tile>
  );
}

/** The newest headlines. `onItems` hands them to the page, which owns the keyboard cursor (`cursor` = the row it is on, or null). */
export function NewsTile({ panelId, symbol, gui, reload, cursor, onItems, onPick }: TileArgs & { cursor: number | null; onItems: (items: NewsItem[]) => void; onPick: (row: number) => void }) {
  const { env, error, loading } = useTile(symbol, reload, (fresh) => marketApi.news({ symbol }, fresh), pollMs("news"));
  const [items, setItems] = useState<NewsItem[]>([]);
  useEffect(() => {
    const next = env?.data.items.slice(0, HEADLINES) ?? [];
    setItems(next);
    onItems(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new answer changes the list
  }, [env]);
  return (
    <Tile title={gui ? "News" : "NEWS"} code="N" security={symbol} panelId={panelId} className="des-rows" testId="des-tile-news" meta={<Meta env={env} />}>
      <Status env={env} error={error} loading={loading} />
      {items.map((it, i) => (
        <Headline key={it.id} item={it} on={cursor === i} onPick={() => onPick(i)} />
      ))}
    </Tile>
  );
}

/** Who owns it: the split between insiders and institutions, then the biggest institutions with the date of their filing. */
export function HoldersTile({ panelId, symbol, gui, reload }: TileArgs) {
  const { env, error, loading } = useTile(symbol, reload, (fresh) => secApi.holders(symbol, fresh));
  const b = env?.data.breakdown;
  return (
    <Tile title={gui ? "Holders" : "HOLDERS"} code="HDS" security={symbol} panelId={panelId} testId="des-tile-holders" meta={<Meta env={env} />}>
      <Status env={env} error={error} loading={loading} />
      {env && b && (
        <table className="des-table des-names">
          <tbody>
            <tr>
              <th scope="row">Insiders</th>
              <td>{fmtFrac(b.insiders_pct)}</td>
              <td />
            </tr>
            <tr>
              <th scope="row">Institutions</th>
              <td>{fmtFrac(b.institutions_pct)}</td>
              <td className="dim">{b.institutions_count != null && `${b.institutions_count.toLocaleString("en-US")} holders`}</td>
            </tr>
            {env.data.institutions.slice(0, HOLDERS).map((h) => (
              <tr key={h.holder}>
                <th scope="row" className="des-sub">
                  {h.holder}
                </th>
                <td>{fmtFrac(h.pct_held)}</td>
                <td className="dim">{h.report_date}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Tile>
  );
}
