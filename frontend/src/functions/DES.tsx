import { useCallback, useEffect, useRef, useState } from "react";
import { useGuiView } from "../chart/guiParts";
import { LivePrice } from "../components/LivePrice";
import { fmtAge, fmtBig, fmtNum, fmtPct, priceOf } from "../format";
import { fallbackText } from "./fallbackText";
import { PanelNote, plainLine, type NoteAction } from "../components/PanelNote";
import { Tile } from "../components/Tile";
import { isKeyRequired, KeyRequiredLine } from "./KeyRequiredLine";
import { termProps } from "../gui/term";
import { runCommand } from "../gui/run";
import { moveNav } from "../home/homeNav";
import { registerPanelKeys } from "../keys/panelKeys";
import { openExternal } from "../safeUrl";
import { useLatest } from "../state/useLatest";
import { saveReport } from "./companyFiles";
import "./des.css";
import { AccountsTile, HoldersTile, NewsTile, RiskLine, YearChart } from "./desTiles";
import { isNse } from "./nse";
import { usePanelRefresh, useStaleFollowUp } from "./panelRefresh";
import { ApiError } from "../net/core";
import { marketApi } from "../net/marketApi";
import type { Envelope, NewsItem, Quote } from "../net/types";
import { useGuiShell } from "../settings/runtime";
import type { FunctionProps } from "./registry";

interface Profile {
  symbol: string;
  name: string | null;
  exchange: string | null;
  currency: string | null;
  quote_type: string | null;
  sector: string | null;
  industry: string | null;
  country: string | null;
  website: string | null;
  employees: number | null;
  description: string | null;
  market_cap: number | null;
  enterprise_value: number | null;
  pe: number | null;
  forward_pe: number | null;
  eps: number | null;
  forward_eps: number | null;
  dividend_yield: number | null;
  beta: number | null;
  shares_out: number | null;
  float_shares: number | null;
  high_52w: number | null;
  low_52w: number | null;
  avg_volume: number | null;
  price_to_book: number | null;
  delay_min: number | null;
  source: string;
}

type Result<T> = { env?: Envelope<T>; error?: string; /** the 424 failure, when the cause is a missing API key */ keyError?: ApiError };

function Range52({ symbol, lo, hi, px, gui }: { gui: boolean; symbol: string; lo: number | null; hi: number | null; px: number | null }) {
  if (lo == null || hi == null || px == null || hi <= lo) return <span>{priceOf(symbol)(lo)} - {priceOf(symbol)(hi)}</span>;
  // GUI mode draws the range as a line with a mark on it; the terminal modes write it with letters.
  if (gui)
    return (
      <span className="des-52">
        {priceOf(symbol)(lo)} <i><b style={{ left: `${Math.max(0, Math.min(100, ((px - lo) / (hi - lo)) * 100))}%` }} /></i> {priceOf(symbol)(hi)}
      </span>
    );
  const width = 20;
  const pos = Math.max(0, Math.min(width - 1, Math.round(((px - lo) / (hi - lo)) * (width - 1))));
  const bar = "-".repeat(pos) + "|" + "-".repeat(width - 1 - pos);
  return (
    <span>
      {priceOf(symbol)(lo)} <span className="dim">{bar}</span> {priceOf(symbol)(hi)}
    </span>
  );
}

/** Row label on the screen -> glossary term (see gui/glossary.ts) shown as a tooltip in Terminal mode. */
const TERM_OF: Record<string, string> = {
  "MKT CAP": "MARKET CAP",
  "ENTERPRISE VALUE": "ENTERPRISE VALUE",
  "P/E (TTM)": "P/E",
  "P/E (FWD)": "FORWARD P/E",
  "EPS (TTM)": "EPS",
  "EPS (FWD)": "FORWARD EPS",
  "DIV YIELD": "DIVIDEND YIELD",
  "BETA": "BETA",
  "P/BOOK": "P/B",
  "SHARES OUT": "SHARES OUTSTANDING",
  "FLOAT": "FLOAT",
  "AVG VOLUME": "AVG VOLUME",
  "DAY RANGE": "DAY RANGE",
};

/** GUI-only plain labels for the ratio rows (Keyboard only keeps the codes). */
const GUI_LABEL: Record<string, string> = {
  "MKT CAP": "Market cap",
  "ENTERPRISE VALUE": "Enterprise value",
  "P/E (TTM)": "P/E (last 12 months)",
  "P/E (FWD)": "P/E (next 12 months)",
  "EPS (TTM)": "EPS (last 12 months)",
  "EPS (FWD)": "EPS (next 12 months)",
  "DIV YIELD": "Dividend yield",
  "BETA": "Beta",
  "P/BOOK": "Price to book",
  "SHARES OUT": "Shares outstanding",
  "FLOAT": "Free float",
  "AVG VOLUME": "Average volume",
  "EMPLOYEES": "Employees",
  "DAY RANGE": "Day range",
};

/**
 * The company blurb. In Terminal mode a long one is clamped to about four lines (CSS `.desc-clamp`) with a "Read more"
 * button (a real <button>, so Tab and Enter work). Keyboard only shows the whole text, as before.
 */
function Description({ text, gui }: { text: string; gui: boolean }) {
  const [open, setOpen] = useState(false);
  const long = gui && text.length > 280;
  return (
    <>
      <div className={long && !open ? "desc desc-clamp" : "desc"}>{text}</div>
      {long && (
        <button type="button" className="desc-more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? "Show less" : "Read more"}
        </button>
      )}
    </>
  );
}

/** Things with a price but no company behind them: no accounts and no holders to ask for. Yahoo's names; a source that names no type gets both tiles. */
const NOT_A_COMPANY = new Set(["ETF", "MUTUALFUND", "INDEX", "CURRENCY", "CRYPTOCURRENCY", "FUTURE", "OPTION"]);

/**
 * The company page: price and one-year chart, key figures, accounts, news, holders and what the company does, on one screen. A bare
 * ticker opens it. Every tile links to the full screen behind it.
 * Keys: J/K move through the headlines, Enter opens the article, PageUp/PageDown scroll, P saves a PDF report, F5 refreshes.
 */
export default function DES({ panelId, security, args, source }: FunctionProps) {
  const symbol = security!.symbol;
  const gui = useGuiShell();
  const BigChart = useGuiView("symbolChart");
  const [prof, setProf] = useState<Result<Profile>>({});
  const [quote, setQuote] = useState<Result<Quote>>({});
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setProf({});
    setQuote({});
    marketApi.profile(symbol, source).then(
      (env) => alive && setProf({ env: env as Envelope<Profile> }),
      (e: ApiError) => alive && setProf({ error: e.message, keyError: isKeyRequired(e) ? e : undefined }),
    );
    marketApi.quotes([symbol], source).then(
      ({ results }) => {
        if (!alive) return;
        const r = Object.values(results)[0];
        setQuote(r && !("error" in r) ? { env: r } : { error: r && "error" in r ? r.error : "NO DATA FOR SYMBOL" });
      },
      (e: ApiError) => alive && setQuote({ error: e.message, keyError: isKeyRequired(e) ? e : undefined }),
    );
    return () => {
      alive = false;
    };
  }, [symbol, reload, source]);

  usePanelRefresh(panelId, () => { setReload((n) => n + 1); });
  // Only the price is asked again, and the old one stays on screen meanwhile: a full reload would blank the page.
  const shown = useRef("");
  shown.current = `${symbol} ${source ?? ""}`;
  useStaleFollowUp(quote.env, !!quote.env?.stale, () => {
    const asked = shown.current;
    marketApi.quotes([symbol], source, true).then(
      ({ results }) => {
        const r = Object.values(results)[0];
        // The panel may show another company by now; an answer for the old one is dropped.
        if (shown.current === asked && r && !("error" in r)) setQuote({ env: r });
      },
      // Ignored on purpose: the price on screen already carries its STALE label, which stays.
      () => {},
    );
  });

  // Unknown symbol (Terminal mode): both requests said "no data". Offer the closest company names as one-click next steps.
  const noData = (e?: string) => !!e && /NO DATA|NOT FOUND/i.test(e);
  const unknown = gui && noData(quote.error) && noData(prof.error);
  const [near, setNear] = useState<NoteAction[]>([]);
  useEffect(() => {
    if (!unknown) {
      setNear([]);
      return;
    }
    let alive = true;
    // The stock list is loaded only now (import + fetch), never at startup.
    void import("../gui/suggestData")
      .then((m) => m.closest(symbol))
      .then((hits) => alive && setNear(hits.map((h) => ({ label: `Try ${h.symbol}`, onClick: () => void runCommand(h.symbol) }))))
      // Ignored on purpose: the "Try <ticker>" buttons are extra help; the panel above already shows the real error.
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [unknown, symbol]);

  // The keyboard cursor over the headlines. None until J or K is pressed, so Enter on a page just opened does nothing surprising.
  const [news, setNews] = useState<NewsItem[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  useEffect(() => setCursor(null), [symbol]);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (cursor !== null) root.current?.querySelector(".hr.on")?.scrollIntoView({ block: "nearest" });
  }, [cursor]);
  // P (or the button): the page as a PDF file. `DES PDF` does it as the page opens.
  const [pdf, setPdf] = useState("");
  const save = useCallback(() => {
    setPdf("Making the PDF…");
    saveReport(symbol).then(
      (file) => setPdf(`Saved ${file}`),
      (e: Error) => setPdf(`No PDF: ${e.message}`),
    );
  }, [symbol]);
  const wantsPdf = args[0]?.toUpperCase() === "PDF";
  useEffect(() => {
    setPdf("");
    if (wantsPdf) save();
  }, [save, wantsPdf]);
  const live = useLatest({ news, cursor, save });
  useEffect(
    () =>
      registerPanelKeys(panelId, (e) => {
        const { news: items, cursor: cur, save: savePdf } = live.current;
        if (e.key === "p") {
          savePdf();
          return true;
        }
        if (e.key === "PageDown" || e.key === "PageUp") {
          const body = root.current?.closest(".pb");
          body?.scrollBy({ top: (e.key === "PageDown" ? 0.9 : -0.9) * body.clientHeight });
          return true;
        }
        if (!items.length) return false;
        if (e.key === "Enter") {
          if (cur === null) return false;
          openExternal(items[cur].url); // http/https only; the publisher's page opens in a new tab
          return true;
        }
        // The first J or K lands on the first headline, the next ones move from there.
        const next = moveNav([items.length], { b: 0, r: cur ?? -1 }, e.key);
        if (!next) return false;
        setCursor(next.r);
        return true;
      }),
    [panelId, live],
  );

  const p = prof.env?.data;
  // Known only once the profile is in. When the profile itself failed (not "no such symbol") the other sources may still answer, so ask.
  const isCompany = p ? !NOT_A_COMPANY.has((p.quote_type ?? "").toUpperCase()) : !!prof.error && !noData(prof.error);
  const tile = { panelId, symbol, gui, reload };
  const q = quote.env?.data;
  const name = p?.name ?? q?.name ?? symbol;
  const kv: [string, React.ReactNode][] = p
    ? [
        ["MKT CAP", fmtBig(p.market_cap)],
        ["ENTERPRISE VALUE", fmtBig(p.enterprise_value)],
        ["P/E (TTM)", fmtNum(p.pe)],
        ["P/E (FWD)", fmtNum(p.forward_pe)],
        ["EPS (TTM)", fmtNum(p.eps)],
        ["EPS (FWD)", fmtNum(p.forward_eps)],
        ["DIV YIELD", p.dividend_yield == null ? "—" : fmtPct(p.dividend_yield * 100).replace("+", "")],
        ["BETA", fmtNum(p.beta)],
        ["P/BOOK", fmtNum(p.price_to_book)],
        ["SHARES OUT", fmtBig(p.shares_out)],
        ["FLOAT", fmtBig(p.float_shares)],
        ["AVG VOLUME", fmtBig(p.avg_volume)],
        ["EMPLOYEES", p.employees == null ? "—" : p.employees.toLocaleString("en-US")],
        ["DAY RANGE", q ? `${priceOf(symbol)(q.low)} - ${priceOf(symbol)(q.high)}` : "—"],
      ]
    : [];

  const range52 = p && (
    <div className="des-range52">
      <span className="dim" {...termProps("52-WEEK RANGE", gui)}>{gui ? "52-week range " : "52W RANGE "}</span>
      <Range52 symbol={symbol} lo={p.low_52w ?? q?.low_52w ?? null} hi={p.high_52w ?? q?.high_52w ?? null} px={q?.price ?? null} gui={!!BigChart} />
    </div>
  );
  const delay = p && <div className="des-delay dim">Prices from the exchange are delayed {p.delay_min} min (per source).</div>;
  return (
    <div className="des" ref={root}>
      <h2>
        {/* The GUI shell shows the name above its tabs, so it hides this one there (studio.css). */}
        <span className="des-who">
          {name} <span className="acc">{symbol}</span>{" "}
          <span className="dim">
            {[p?.exchange ?? q?.exchange, p?.quote_type, p?.currency ?? q?.currency].filter(Boolean).join(" · ")}
          </span>{" "}
        </span>
        {!unknown && <button type="button" className="desc-more des-pdf" onClick={save} title="Save this page as a PDF report (P)">{gui ? "Save as PDF" : "[P] PDF"}</button>}
        {pdf && <span className="dim" role="status"> {pdf}</span>}
      </h2>
      {isNse(symbol) && !unknown && <RiskLine symbol={symbol} reload={reload} />}
      {BigChart && !unknown && <BigChart symbol={symbol} quote={quote.env} reload={reload} />}
      {/* Pairs, left to right: price | key figures, accounts | news, holders | company. In a narrow panel they stack in that order.
          Each tile links to the full screen behind it. The forward P/E and EPS come from analyst estimates, so key figures link to EE. */}
      <div className="des-grid">
        {/* GUI mode has the price in the head and the chart above, so this tile stands there only while there is something to say about it. */}
        {(!BigChart || unknown || !q || quote.error || quote.env?.fallback_from.length) ? <Tile title={gui ? "Price" : "PRICE"} code="GP" security={symbol} panelId={panelId} testId="des-tile-price">
          {q && quote.env && <LivePrice quote={q} stale={quote.env.stale} ageS={quote.env.age_s} />}
          {quote.env?.fallback_from.length ? <div className="warn">QUOTE: {fallbackText(quote.env.fallback_from, quote.env.fallback_notes)}</div> : null}
          {quote.keyError && <KeyRequiredLine error={quote.keyError} />}
          {quote.error && !quote.keyError && <div className="err">QUOTE: {quote.error}</div>}
          {gui && quote.error && !unknown && prof.error && (
            <PanelNote kind="error" plain={plainLine("error", `${quote.error} ${prof.error}`)} onRetry={() => setReload((n) => n + 1)}>
              Could not load this stock.
            </PanelNote>
          )}
          {!q && !quote.error && <div className="dim">LOADING QUOTE…</div>}
          {p?.delay_min ? (
            gui ? delay : <div className="warn">EXCHANGE DATA DELAYED {p.delay_min} MIN (PER SOURCE)</div>
          ) : null}
          {range52}
          {!unknown && !BigChart && <YearChart symbol={symbol} gui={gui} reload={reload} />}
        </Tile> : null}

        {p && (
          <Tile title={gui ? "Key figures" : "KEY FIGURES"} code="EE" security={symbol} panelId={panelId} testId="des-tile-figures">
            {BigChart && range52}
            <div className="kv">
              {kv.map(([k, v]) => (
                <div key={k}>
                  <span {...(TERM_OF[k] ? termProps(TERM_OF[k], gui) : {})}>{gui ? (GUI_LABEL[k] ?? k) : k}</span>
                  <span>{v}</span>
                </div>
              ))}
            </div>
            {BigChart && !!p.delay_min && delay}
          </Tile>
        )}
        {isCompany && <AccountsTile {...tile} />}
        {!unknown && <NewsTile {...tile} cursor={cursor} onItems={setNews} onPick={setCursor} />}
        {isCompany && <HoldersTile {...tile} />}
        {p && (
          <Tile title={gui ? "Company" : "COMPANY"} panelId={panelId} testId="des-tile-company">
            <div>
              {[p.sector, p.industry, p.country].filter(Boolean).join(" · ")}
              {p.website && <span className="acc"> · {p.website}</span>}
            </div>
            {p.description && <Description text={p.description} gui={gui} />}
          </Tile>
        )}
      </div>
      {prof.keyError && !quote.keyError && <KeyRequiredLine error={prof.keyError} />}
      {prof.error && !prof.keyError && <div className="err">PROFILE: {prof.error}</div>}
      {unknown && (
        <PanelNote kind="error" plain="" actions={near}>
          {`There is no stock called ${symbol}.`}
        </PanelNote>
      )}
      {!p && !prof.error && <div className="dim">LOADING PROFILE…</div>}
      <div className="dim" style={{ marginTop: 6 }}>
        {prof.env && `PROFILE: ${prof.env.source?.toUpperCase()} · ${fmtAge(prof.env.age_s)} OLD${prof.env.stale ? " (STALE)" : ""}`}
        {prof.env?.fallback_from.length ? ` · ${fallbackText(prof.env.fallback_from, prof.env.fallback_notes)}` : ""}
        {!gui && " · J/K HEADLINES · ENTER OPEN · P PDF · F5 REFRESH"}
      </div>
    </div>
  );
}
