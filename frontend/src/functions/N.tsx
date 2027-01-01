/** News: market top stories (RSS), a security's headlines (Yahoo RSS, GDELT), a keyword search (Bing News, then GDELT), or the curated feeds filtered by section / country / sector / commodity / text. */
import { pollMs } from "../settings/runtime";
import { useEffect, useMemo, useRef, useState } from "react";
import { checkNewsItems } from "../command/alerts";
import { Grid, type Column, type GridHandle } from "../components/Grid";
import { PanelNote } from "../components/PanelNote";
import { isKeyRequired, KeyRequiredLine } from "./KeyRequiredLine";
import { fmtAge, fmtTime } from "../format";
import { registerPanelKeys } from "../keys/panelKeys";
import { usePanelRefresh } from "./panelRefresh";
import { marketApi } from "../net/marketApi";
import type { NewsItem, NewsPayload } from "../net/types";
import { newsEmptyHint, newsFilterLine, newsParams, newsQuery, newsTitle } from "./newsArgs";
import { sentimentClass, sentimentText } from "./newsSentiment";
import { navKey } from "../keys/gridNav";
import { useLatest } from "../state/useLatest";
import type { FunctionProps } from "./registry";
import { navigate } from "../state/workspace";
import NewsTrends from "./newsTrends";
import { useEnvelope } from "./secPanel";
import { openExternal } from "../safeUrl";
import { gridCsv, useCsvExport } from "./tableExport";
import { startVisibleInterval } from "./visibleInterval";
import { useStudio } from "../settings/runtime";


interface Row extends NewsItem {
  fresh: boolean;
}

const COLUMNS: Column<Row>[] = [
  { title: "TIME", width: 8, text: (r) => fmtTime(r.published ? r.published * 1000 : null), color: (r) => (r.fresh ? "acc" : "dim") },
  { title: "AGE", width: 5, text: (r) => (r.published ? fmtAge(Math.max(0, Date.now() / 1000 - r.published)) : ""), color: (r) => (r.fresh ? "acc" : "dim") },
  { title: "SOURCE", width: 16, text: (r) => (r.publisher ?? "").toUpperCase(), color: () => "dim" },
  { title: "HEADLINE", width: 160, text: (r) => r.title, color: (r) => (r.fresh ? "acc" : "val") },
];

/** GUI mode: the age says enough about the time, and the room goes to the headline. The CSV keeps every column. */
const SHORT_COLUMNS = COLUMNS.slice(1);

function openArticle(url: string): void {
  // Article bodies are never fetched or shown here: the publisher's page opens in a new tab.
  openExternal(url); // http/https only (audit C-05)
}

export default function N(props: FunctionProps) {
  return props.args.length === 1 && props.args[0].toUpperCase() === "TRENDS" ? <NewsTrends {...props} /> : <NewsList {...props} />;
}

function NewsList({ panelId, args, security, source }: FunctionProps) {
  const words = useStudio();
  const query = useMemo(() => newsQuery(args, security), [args, security]);
  const [sel, setSel] = useState(0);
  const firstIds = useRef<Set<string> | null>(null);
  const grid = useRef<GridHandle>(null);

  const { env, error, loading, reload: load } = useEnvelope<NewsPayload>(JSON.stringify([query, source ?? ""]), (fresh) => {
    // A mistyped filter never reaches the network: the panel says what was wrong (below).
    if (query.kind === "error") return Promise.reject(new Error(query.message));
    return marketApi.news({ ...newsParams(query), source }, fresh).then((e) => {
      if (query.kind === "top" || query.kind === "symbol") checkNewsItems(query.kind === "symbol" ? query.symbol.toUpperCase() : null, e.data.items);
      return e;
    });
  });

  useEffect(() => {
    firstIds.current = null;
  }, [query]);

  useEffect(() => {
    return startVisibleInterval(() => void load(false), pollMs("news"));
  }, [load]);

  const rows = useMemo<Row[]>(() => {
    const items = env?.data.items ?? [];
    if (!firstIds.current && items.length) firstIds.current = new Set(items.map((i) => i.id));
    const first = firstIds.current;
    return items.map((i) => ({ ...i, fresh: !!first && !first.has(i.id) }));
  }, [env]);
  const latest = useLatest(rows);
  useCsvExport(panelId, () => gridCsv("NEWS", COLUMNS, rows, [{ title: "URL", text: (r) => r.url }]));

  usePanelRefresh(panelId, () => { void load(true); });
  useEffect(
    () =>
      registerPanelKeys(panelId, (e) => {
        const g = grid.current;
        const cur = latest.current;
        if (navKey(e, g, cur.length)) return true;
        switch (e.key) {
          case "Enter": {
            const r = cur[g?.selected() ?? -1];
            if (r) openArticle(r.url);
            return true;
          }
          case "t":
          case "T":
            navigate(panelId, { fn: "N", args: ["TRENDS"] });
            return true;
        }
        return false;
      }),
    [panelId, latest],
  );

  const title = newsTitle(query);
  const filterLine = newsFilterLine(query);
  const d = env?.data;
  const pick = rows[Math.min(sel, rows.length - 1)];
  return (
    <div className="fn">
      <div className="line">
        <span className="acc">{title}</span>
        {d && (
          <>
            {" · "}
            <b className="pv">{d.items.length}</b> HEADLINES · <span className="dim">{(env.source ?? "").toUpperCase()}</span>
          </>
        )}
        {env?.stale && <span className="warn"> · STALE {fmtAge(env.age_s)}</span>}
        {d && d.feeds_total != null && (
          <span className="dim"> · {d.feeds_ok}/{d.feeds_total} FEEDS OK</span>
        )}
        {d && d.failed.length > 0 && <span className="warn"> · NOT ANSWERING: {d.failed.join(", ")}</span>}
        {loading && <span className="dim"> · LOADING…{query.kind === "keyword" && " (THE BACKUP SOURCE, GDELT, CAN TAKE 5-15 S)"}</span>}
        <span className="dim legend"> · J/K MOVE · ENTER OPEN ARTICLE · T TRENDS · E CSV · F5 REFRESH</span>
      </div>
      {/* The active filters, always visible, so a short list is never a mystery. */}
      {filterLine && (
        <div className="line" data-testid="news-filter">
          <span className="dim">FILTER </span>
          {filterLine}
        </div>
      )}
      {/* A failed fetch with nothing to show is a full-panel error; with old headlines on screen it stays one line above them. */}
      {error && isKeyRequired(error) && <KeyRequiredLine error={error} />}
      {error && !env && !isKeyRequired(error) && (
        <PanelNote kind="error" hint={query.kind === "keyword" ? "Neither news search answered. Wait a moment, then F5. N SEARCH words looks through the built-in feeds instead." : "Press F5 to retry. The reason is given above."}>
          {error.message}
          {error.detail && <span className="dim"> ({error.detail})</span>}
        </PanelNote>
      )}
      {error && env && (
        <div className="err">
          {error.message}
          {error.detail && <span className="dim"> ({error.detail})</span>}
          <span className="warn"> · SHOWING THE LAST HEADLINES</span>
        </div>
      )}
      {!error && !loading && env && rows.length === 0 && (
        <PanelNote kind="empty" hint={newsEmptyHint(query)}>
          NO HEADLINES
        </PanelNote>
      )}
      {rows.length > 0 || !error ? <Grid ref={grid} columns={words ? SHORT_COLUMNS : COLUMNS} rows={rows} onSelect={setSel} /> : null}
      {pick && (
        <div className="summary">
          <span className="dim">{pick.publisher} · </span>
          {pick.sentiment != null && <span className={sentimentClass(pick.sentiment)}>{sentimentText(pick.sentiment)} · </span>}
          {pick.summary ?? <span className="dim">NO SUMMARY IN THE FEED</span>}
        </div>
      )}
    </div>
  );
}
