import { useEffect, useRef, useState } from "react";
import { editWatchlist, editWatchlistMeta, refreshWatchlists, watchlistList, watchlistVersion } from "../command/watchlists";
import { plainPublisher, plainSource } from "../components/plainSource";
import { fmtAge, fmtBig, fmtChg, fmtChgShort, fmtPct, priceOf } from "../format";
import { chg, high, low, pct, price, vol, type QRow } from "../functions/quoteRows";
import { showsSecurity } from "../functions/registry";
import { useEnvelope } from "../functions/useEnvelope";
import { errMessage } from "../net/errText";
import type { Bars, Envelope, NewsPayload, Watchlist } from "../net/types";
import { marketApi } from "../net/marketApi";
import { FLAG_COLORS, FLAG_HEX, type FlagColor } from "../functions/wlFlags";
import { safeHttpUrl } from "../safeUrl";
import { workspaceApi } from "../net/workspaceApi";
import { pollMs } from "../settings/runtime";
import { loadJSON, saveJSON, useStore } from "../state/store";
import { currentView, workspace } from "../state/workspace";
import { openSearch, run, showSymbol } from "./actions";
import { openPart, symbolMenu } from "./company";
import { Icon } from "./icons";
import { Menu, MenuButton, type MenuSection } from "./Menu";
import { Alerts } from "./Alerts";
import { Objects } from "./Objects";
import { setSideWidth, SIDE_WIDTH, studio, useMainId, type Side } from "./state";
import { sortSymbols, type WlSort } from "./labels";
import { partsFor } from "./pages";
import { dir } from "./Tabs";
import { marketStatus, performance } from "./stats";
import { Ticket } from "./Ticket";
import { useLive } from "./useLive";

const PICK = "openterm.studio.list";

/** Where a quote comes from and how old it is, or why there is none. Always shown: a number without its source is not trusted here. */
export function Source({ row }: { row: QRow }) {
  if (row.error) return <span className="err">{row.error}</span>;
  if (!row.q) return <>Loading…</>;
  const age = row.ageAtFetch + (Date.now() - row.fetchedAt) / 1000;
  return row.stale ? <span className="warn">Stale {fmtAge(age)} · {plainSource(row.q.source)}</span> : <>{plainSource(row.q.source)} · {fmtAge(age)} ago</>;
}

function rowMenu(list: Watchlist, symbol: string): MenuSection[] {
  const flag = list.meta?.flags[symbol];
  return [
    ...symbolMenu(symbol).map((s, i) => (i === 1 ? { ...s, items: s.items.slice(1) } : s)), // it is on a list already
    { title: "Flag", items: [...FLAG_COLORS.map((c) => ({ label: c[0] + c.slice(1).toLowerCase(), swatch: FLAG_HEX[c], on: flag === c, run: () => void editWatchlistMeta(list.name, { kind: "flag", symbol, color: c }) })), ...(flag ? [{ label: "No flag", run: () => void editWatchlistMeta(list.name, { kind: "flag", symbol }) }] : [])] },
    { items: [{ label: "Add a section above…", icon: "plus", run: () => openSearch(`WL ${list.name} SECTION ${symbol} `) }, { label: `Remove ${symbol} from ${list.name}`, icon: "trash", run: () => void editWatchlist(list.name, [], [symbol]) }] },
  ];
}

/** What an empty watchlist shows: the company on the chart is one click away. `name` is made if there is none yet. */
function AddFirst({ name, current, text = "This list is empty." }: { name: string; current?: string; text?: string }) {
  return (
    <div className="st-empty">
      <span>{text}</span>
      {current && <button type="button" className="st-btn pri" onClick={() => void editWatchlist(name, [current], [])}>Add {current}</button>}
      <button type="button" className="st-pill" onClick={() => openSearch(`WL ${name} ADD `)}>{current ? "Add another company" : "Add a company"}</button>
    </div>
  );
}

function WatchRows({ list, current }: { list: Watchlist; current?: string }) {
  const quotes = useLive(list.symbols);
  const [sort, setSort] = useState<WlSort | null>(null);
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<{ symbol: string; x: number; y: number } | null>(null);
  const closeMenu = useRef(() => setMenu(null)).current;
  // Sections belong to the list's own order. A sorted list has none: "Banks" above a random row would be wrong.
  const titles = new Map(sort ? [] : (list.meta?.sections ?? []).map((s) => [s.before, s.title]));
  const value = (s: string, by: WlSort["by"]) => {
    const r = quotes.get(s);
    return !r || r.error || !r.q ? null : by === "last" ? price(r) : by === "chg" ? chg(r) : pct(r);
  };
  const shown = sortSymbols(list.symbols, sort, value);
  // Click a header: biggest first (names A to Z), then the other way, then the list's own order again.
  const next = (by: WlSort["by"]) => setSort(sort?.by !== by ? { by, dir: by === "symbol" ? 1 : -1 } : sort.dir === (by === "symbol" ? 1 : -1) ? { by, dir: -sort.dir as 1 | -1 } : null);
  const head = (by: WlSort["by"], text: string) => <button type="button" aria-label={`Sort by ${text}`} aria-pressed={sort?.by === by} onClick={() => next(by)}>{text}{sort?.by === by && (sort.dir > 0 ? " ↑" : " ↓")}</button>;
  let section = "";
  return (
    <>
      <div className="st-wl-h">{head("symbol", "Symbol")}{head("last", "Last")}{head("chg", "Chg")}{head("pct", "Chg%")}</div>
      <div className="st-wl" role="list">
        {shown.map((s) => {
          const title = titles.get(s);
          if (title !== undefined) section = title;
          const r = quotes.get(s);
          const ok = r && !r.error && r.q ? r : undefined;
          const flag = list.meta?.flags[s] as FlagColor | undefined;
          return (
            <div key={s} role="listitem">
              {title !== undefined && (
                <button type="button" className="st-wl-s" aria-expanded={!shut.has(title)} onClick={() => setShut((x) => { const n = new Set(x); if (!n.delete(title)) n.add(title); return n; })}>
                  <Icon name="caret" size={16} /> {title}
                </button>
              )}
              {!(section && shut.has(section)) && (
                <button
                  type="button" className={"st-wl-r" + (s === current ? " on" : "")} title={ok?.q?.name ?? s} onClick={() => showSymbol(s)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({ symbol: s, x: e.clientX, y: e.clientY });
                  }}
                >
                  <span className="st-wl-n">{flag && <i className="st-flag" style={{ background: FLAG_HEX[flag] }} title={`Flag: ${flag.toLowerCase()}`} />}{s}{r?.stale && <i className="warn" title="Old quote"> D</i>}</span>
                  {ok ? (
                    <>
                      <span>{priceOf(s)(price(ok))}</span>
                      <span className={dir(chg(ok))}>{fmtChgShort(chg(ok), price(ok), s)}</span>
                      <span className={dir(pct(ok))}>{fmtPct(pct(ok))}</span>
                    </>
                  ) : (
                    <span className={"st-wl-e" + (r?.error ? " err" : "")}>{r?.error ?? "…"}</span>
                  )}
                </button>
              )}
            </div>
          );
        })}
        {!shown.length && <AddFirst name={list.name} current={current} />}
      </div>
      {menu && <Menu at={menu} sections={rowMenu(list, menu.symbol)} onClose={closeMenu} dense />}
    </>
  );
}

/** What the company does, in three lines, with its size and price-earnings ratio. */
function About({ symbol }: { symbol: string }) {
  const { env, error } = useEnvelope<AboutData>(symbol, () => marketApi.profile(symbol) as Promise<Envelope<AboutData>>);
  if (!env) return error ? <><h3>About</h3><div className="st-src err">{errMessage(error)}</div></> : null;
  const d = env.data;
  const rows: [string, string | null][] = [["Market value", d.market_cap == null ? null : fmtBig(d.market_cap)], ["Price / earnings", d.pe == null ? null : d.pe.toFixed(1)], ["Sector", d.sector], ["Industry", d.industry]];
  return (
    <div className="st-about" data-testid="studio-about">
      <h3>About</h3>
      {d.description && <p>{d.description}</p>}
      <button type="button" className="st-link" onClick={() => openPart(symbol, "DES")}>Read more</button>
      <div className="st-stats">{rows.map(([k, v]) => v && <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
      <div className="st-src">{plainSource(env.source)}{env.stale && <span className="warn"> · old data, {fmtAge(env.age_s)}</span>}</div>
    </div>
  );
}
type AboutData = { description: string | null; sector: string | null; industry: string | null; market_cap: number | null; pe: number | null };

/** Uses the panels' loader, so an old copy is replaced a moment later and the list refreshes while it is on screen. */
function HeadlineList({ symbol }: { symbol: string }) {
  const { env, error } = useEnvelope<NewsPayload>(symbol, (fresh) => marketApi.news({ symbol, limit: "5" }, fresh), pollMs("news"));
  if (!env) return error ? <span className="err">{errMessage(error)}</span> : <>Loading…</>;
  if (!env.data.items.length) return <>No recent headlines.</>;
  return (
    <>
      {error && <span className="err">{errMessage(error)}. These are the last headlines.</span>}
      {env.data.items.map((n) => {
        const url = safeHttpUrl(n.url);
        const meta = <span>{[plainPublisher(n.publisher ?? n.source ?? ""), n.published && `${fmtAge(Math.max(0, Date.now() / 1000 - n.published))} ago`].filter(Boolean).join(" · ")}</span>;
        return url ? <a key={n.id} href={url} target="_blank" rel="noopener noreferrer">{n.title}{meta}</a> : <div key={n.id}>{n.title}{meta}</div>;
      })}
    </>
  );
}

function Watch({ current }: { current?: string }) {
  const lists = useStore(watchlistList, (l) => l);
  const version = useStore(watchlistVersion, (v) => v);
  const [picked, setPicked] = useState<string | null>(() => loadJSON<string | null>(PICK, null));
  const [list, setList] = useState<Watchlist | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const name = lists?.some((l) => l.name === picked) ? picked! : lists?.[0]?.name;
  useEffect(() => {
    refreshWatchlists().then(() => setError(null), (e) => setError(errMessage(e)));
  }, [version, again]);
  useEffect(() => {
    if (!name) return setList(null);
    let alive = true;
    workspaceApi.watchlist(name).then((l) => alive && setList(l), (e) => alive && setError(errMessage(e)));
    return () => {
      alive = false;
    };
  }, [name, version, again]);
  const pick = (n: string) => {
    saveJSON(PICK, n);
    setPicked(n);
  };
  return (
    <section className={"st-watch" + (lists && !name && !error && current ? " none" : "")} aria-label="Watchlist" data-testid="studio-watch">
      <header className="st-ph">
        <MenuButton label="Choose a watchlist" className="st-name" sections={() => [{ items: (lists ?? []).map((l) => ({ label: l.name, hint: String(l.count), on: l.name === name, run: () => pick(l.name) })) }, { items: [{ label: "New watchlist…", icon: "plus", run: () => openSearch("WL ") }] }]}>
          <b>{name ?? "Watchlist"}</b> <Icon name="caret" size={18} />
        </MenuButton>
        <span className="st-fill" />
        {name && <button type="button" className="st-i" aria-label="Add symbol" title="Add symbol" onClick={() => openSearch(`WL ${name} ADD `)}><Icon name="plus" size={24} /></button>}
        {name && <button type="button" className="st-i" aria-label="Open the full watchlist" title="Open the full watchlist" onClick={() => run(`WL ${name}`)}><Icon name="tab" size={24} /></button>}
        {name && (
          <MenuButton label="Watchlist options" className="st-i" dense sections={() => [{ items: [{ label: "New watchlist…", icon: "plus", run: () => openSearch("WL ") }, { label: "All watchlists", icon: "watchlist", run: () => run("WL") }] }, { items: [{ label: `Delete ${name}…`, icon: "trash", hint: "press Enter to confirm", run: () => openSearch(`WL DEL ${name}`) }] }]}>
            <Icon name="dots" size={24} />
          </MenuButton>
        )}
      </header>
      {error ? (
        <div className="st-empty"><span className="err">{error}</span><button type="button" className="st-pill" onClick={() => setAgain((n) => n + 1)}>Try again</button></div>
      ) : lists && !name ? (
        <AddFirst name="MAIN" current={current} text="You have no watchlist yet. It keeps the prices you follow in view." />
      ) : (
        <>
          {list && <WatchRows key={list.name} list={list} current={current} />}
        </>
      )}
    </section>
  );
}

/** How the price did over the last year, from finished daily closes and the price now. */
function Performance({ symbol, now }: { symbol: string; now: number | null }) {
  const { env, error } = useEnvelope<Bars>(symbol, () => marketApi.history(symbol, "1Y", "1D"));
  if (error) return <><h3>Performance</h3><div className="st-src err">{error.message}</div></>;
  if (!env) return null;
  const rows = performance(env.data.t, env.data.c, now, Date.now() / 1000);
  if (!rows.length) return null;
  return (
    <>
      <h3>Performance</h3>
      <div className="st-stats" data-testid="studio-performance" title={`Price change without dividends. Daily closes: ${env.source}${env.stale ? ", old data" : ""}`}>
        {rows.map((r) => <div key={r.label}><span>{r.label}</span><b className={r.pct > 0 ? "up" : r.pct < 0 ? "down" : ""}>{fmtPct(r.pct)}</b></div>)}
      </div>
      {env.stale && <div className="st-src warn">Old data from {plainSource(env.source)}</div>}
    </>
  );
}

function Details({ symbol }: { symbol: string }) {
  // The news and the description are asked for only once the symbol has stayed for a moment: walking down a list asks for none. (A new symbol is a new Details.)
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSettled(true), 500);
    return () => clearTimeout(t);
  }, []);
  const row = useLive([symbol]).get(symbol);
  const q = row?.q;
  const px = priceOf(symbol);
  const status = marketStatus(q?.session, q?.tz ?? null, Date.now() / 1000);
  const stat = (label: string, v: string | null) => v && <div key={label}><span>{label}</span><b>{v}</b></div>;
  const num = (v: number | null | undefined) => (v == null ? null : px(v));
  return (
    <section className="st-det" aria-label={`Details of ${symbol}`} data-testid="studio-details">
      <div className="st-det-h"><button type="button" className="st-det-s" title={`About ${q?.name ?? symbol}`} onClick={() => openPart(symbol, "DES")}>{symbol}</button>{q?.exchange && <span className="st-chip">{q.exchange}</span>}</div>
      <div className="st-det-n">{q?.name}</div>
      {row && !row.error && q && (
        <div className="st-det-p">
          <b>{px(price(row))}</b> <small>{q.currency}</small>
          <div className={dir(chg(row))}>{fmtChg(chg(row), price(row), symbol)} ({fmtPct(pct(row))})</div>
        </div>
      )}
      {status && <div className="st-mkt" data-testid="studio-market"><i className={status.open ? "up" : "dim"} />{status.text}</div>}
      <div className="st-src">{row ? <Source row={row} /> : "Loading…"}</div>
      <div className="st-acts">
        {partsFor(symbol).slice(0, 3).map((g) => <button key={g.name} type="button" className="st-pill" onClick={() => openPart(symbol, g.tabs[0].fn)}>{g.name}</button>)}
      </div>
      {row && !row.error && q && (
        <>
          <h3>Key stats</h3>
          <div className="st-stats">
            {stat("Volume", vol(row) == null ? null : fmtBig(vol(row)))}
            {stat("Open", num(q.open))}
            {stat("Day high", num(high(row)))}
            {stat("Day low", num(low(row)))}
            {stat("Previous close", num(q.prev_close))}
            {stat("52-week high", num(q.high_52w))}
            {stat("52-week low", num(q.low_52w))}
          </div>
          <Performance symbol={symbol} now={price(row)} />
        </>
      )}
      {settled && partsFor(symbol).some((g) => g.name === "Overview") && <About symbol={symbol} />}
      <div className="st-news" data-testid="studio-headlines">
        <h3>News</h3>
        {settled ? <HeadlineList symbol={symbol} /> : "Loading…"}
      </div>
    </section>
  );
}

/** Drag (or arrow keys) to change the panel's width. */
function Resizer({ width }: { width: number }) {
  return (
    <div
      className="st-rz" role="separator" aria-orientation="vertical" aria-label="Panel width" tabIndex={0}
      aria-valuenow={width} aria-valuemin={SIDE_WIDTH.min} aria-valuemax={SIDE_WIDTH.max}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.stopPropagation(); // the arrows would also move the chart
        setSideWidth(width + (e.key === "ArrowLeft" ? 20 : -20));
      }}
      onPointerDown={(e) => {
        const [x, el] = [e.clientX, e.currentTarget];
        el.setPointerCapture(e.pointerId);
        el.onpointermove = (m) => setSideWidth(width + x - m.clientX);
        el.onpointerup = () => (el.onpointermove = null);
      }}
    />
  );
}

/** The panel at the right: the watchlist with the main tab's security below it, the alerts, the chart's objects, or a new paper order. */
export function SidePanel({ side }: { side: Side }) {
  const width = useStore(studio, (s) => s.width);
  const id = useMainId();
  const symbol = useStore(workspace, (s) => {
    const v = currentView(s.panels[id]);
    return showsSecurity(v) ? v.security?.symbol : undefined;
  });
  return (
    <aside className="st-side" data-testid="studio-side" data-side={side} style={{ width }}>
      <Resizer width={width} />
      {side === "alerts" ? <Alerts symbol={symbol} /> : side === "objects" ? <Objects panelId={id} /> : side === "order" ? <Ticket /> : (
        <>
          <Watch current={symbol} />
          {symbol && <Details key={symbol} symbol={symbol} />}
        </>
      )}
    </aside>
  );
}
