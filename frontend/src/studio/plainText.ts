/**
 * GUI mode writes the small text of every screen in normal sentences: "4 OF 11 INDICES · AGE 8M" becomes "4 of 11 indices · Age 8m".
 *
 * The screens print that text in capitals because the two terminal modes do, in about 260 places. Changing each one would give every screen
 * two sets of texts to keep the same. So this works on what is on the page: a MutationObserver calls it after React has written, before the
 * browser paints, and only the letters of a text node change. React keeps its own copy of each text and writes the node again only when its
 * text changes, which calls this again.
 *
 * What must stay in capitals does: tickers, function codes, abbreviations, currency codes, names of API keys, anything with a figure or "=".
 */
import { useEffect, type RefObject } from "react";
import { FUNCTIONS } from "../functions/registry";
import { CAPS, SHORT } from "../components/plainHeading";
import { setCellWords } from "../components/plainCell";
import { workspace, currentView } from "../state/workspace";

const words = (s: string) => s.split(" ");
/** Words of two or three letters that are not abbreviations (longer words are ordinary unless a list below says otherwise). */
const SMALL = new Set([...SHORT, ...words("ADD APP AGO ALL ANY ARE BACK BE BIG BOX BUT CAN CUT DID DO EG ETC FAR FEW GET GO GOT HAD HAS HOW IF ITS LET LOG MAY NOR OFF ONE OUR PAST RAW READ ROW SAY SEE SO TAB TEN TRY UP UPS VIA WE WHO YET BUY SELL BARS OBS DEL DOC MOM LEG WEB GAS PAR TAG NON ERA SEA AIR CAR OIL ZOO")]);
/** Names, and abbreviations that are not written in capitals only. */
const NAMES: Record<string, string> = Object.fromEntries(
  words(
    "Yahoo Nasdaq Treasury Binance CoinGecko TradingView Finnhub MarketAux Alpaca OpenRouter OpenTerm OpenSky Zerodha Kite Etherscan Telegram Polymarket Kalshi Tradier Stooq Bing " +
      "Google Cornell Zillow Census Federal Reserve Congress Jupyter JupyterLab Python Excel America American Americas Asia Asian Europe European India Indian Mumbai London China Chinese Japan " +
      "Canada Germany France Britain British Swiss Brent Black Scholes Heston Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February April June July August September " +
      "October November December English England Scotland Sweden Norway Denmark Finland Poland Singapore Malacca Suez Panama Hormuz Taiwan Korea Ireland Spain Italy Brazil Mexico Russia Australia Netherlands Switzerland Louis Atlanta Chicago Philadelphia Altman Piotroski Beneish Ohlson Merton Parkinson DefiLlama OpenFIGI Fed Inc Corp Ltd Bitcoin Ethereum ETFs ADRs IPOs",
  ).map((w) => [w.toUpperCase(), w]),
);
const KEEP = new Set([...CAPS, ...words("FHFA EDGAR XBRL HTTP HTTPS JSON HTML FOMC CFTC GAAP CBOE CDOR NAICS FINRA NYMEX COMEX USDT USDC OPEX HIBOR TIPS TIBOR SONIA ESTR AAPL MSFT NVDA TSLA GOOG AMZN INFY WASDE ICAO NPORT ASOF OHLCV UCITS SPDR RSI14")]);
/** Function codes that are also ordinary words: as a word in a sentence they are small. */
const ENGLISH = new Set(words("ALERT ALERTS BOARD CHART CORR DEALS FLOWS FUND HELP HOME IMPORT INDEX JOBS LAST LAYOUT LEGAL LINK MODEL NEWS PEERS PERF PORTS PRED QUOTE RATES REPLAY RISK SCAN SCRIPT SETTINGS SHIP SHORTCUTS SKEW SOURCES SYNC THEME THESIS TRADE WATCH BRIEF BETA SCORE FACT MOST AUDIT ALPHA MONITOR ZOO"));
const PHRASES: Record<string, string> = Object.fromEntries(
  ["New York", "New Zealand", "Hong Kong", "United States", "United Kingdom", "Saudi Arabia", "South Korea", "South Africa", "Case-Shiller", "Freddie Mac", "Fannie Mae", "St. Louis"].map((p) => [p.toUpperCase(), p]),
);
const PHRASE = new RegExp(`\\b(${Object.keys(PHRASES).join("|").replace(/\./g, "\\.")})\\b`, "g");
const AGED = /(^|\s)(AGE|STALE)\s*$/i;
const KEY_NAME = /_(KEY|TOKEN|SECRET|ID|AGENT|URL|PATH|DIR|EMAIL)\b/;

/** Warnings whose exact words are a promise of this project (CLAUDE.md): they stay as they are written, capitals and all. */
const WARNINGS = /(HISTORICAL SIMULATION, NOT A FORECAST|UNGROUNDED)/;

/**
 * One piece of text. `start`: the piece begins a sentence, so its first word gets a capital. Pure.
 * Text with no word in capitals comes back as it is, so running it twice changes nothing.
 */
export function plainText(text: string, start = true, tickers?: ReadonlySet<string>): string {
  if (WARNINGS.test(text)) return text.split(WARNINGS).map((t, i) => (i % 2 ? t : plainText(t, i === 0 && start, tickers))).join("");
  let head = start;
  let aged = false;
  // One token = a run without spaces. "·", "." and ":" end a sentence or a part of the line.
  return text.replace(PHRASE, (p) => PHRASES[p]).replace(/\S+/g, (token) => {
    const first = head;
    head = /^[·|]$/.test(token) || /[.!?]$/.test(token);
    const age = aged;
    aged = AGED.test(token);
    if (age && /^\d+[SMHD]$/.test(token)) return token.toLowerCase(); // after AGE or STALE, 8M is eight minutes; anywhere else it is eight months
    if (/^\d+(ST|ND|RD|TH)[,;.:)]*$/.test(token)) return token.toLowerCase();
    if (/[=@<>[\]/\\^$]/.test(token) && !/^[A-Z]+(\/[A-Z]+)+[,;.:)]*$/.test(token)) return token;
    let begin = first;
    return token.replace(/[A-Za-z0-9_&']+(\.[A-Z]{1,3}\b)?/g, (w) => {
      const cap = begin;
      begin = false;
      if (!/^[A-Z][A-Z_']*$/.test(w) || KEY_NAME.test(w) || KEEP.has(w) || tickers?.has(w)) return w;
      if (w.includes("_")) return w.split("_").some((p) => p.length < 2) ? w : w.split("_").map((p, i) => one(p, cap && i === 0)).join(" ");
      if (FUNCTIONS.has(w) && !ENGLISH.has(w) && !SMALL.has(w)) return w;
      return one(w, cap);
    });
  }).replace(/\b(\d+)([SMHD]) old\b/g, (_, n: string, unit: string) => `${n}${unit.toLowerCase()} old`);
}

setCellWords((t) => plainText(t));

function one(w: string, cap: boolean): string {
  if (NAMES[w]) return NAMES[w];
  if (KEEP.has(w) || (w.length < 4 && !SMALL.has(w))) return w;
  return cap ? w[0] + w.slice(1).toLowerCase() : w.toLowerCase();
}

/** The places that hold small text. Tables are canvases, so their cells are not here; their headings have their own rule (plainHeading). */
const WHERE = ".line, .notes, .keyreq, .pnote, .warn, .err, .dim, .acc, .summary, .map-side, .kv span:first-child, .t th, h2, h3";
const NOT = "pre, textarea, input, select, button, .cm-editor, .t td, .hn, .st-code, [data-raw]";

const ROWS = "div, p, li, th, h2, h3, section";

/** Rewrites one block. A sentence may run over several elements ("LAST <b>2.16</b> OF 65"), so the block is read from its first text on. */
function rewrite(block: Element, tickers: ReadonlySet<string>): void {
  const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let start = true;
  let before = "";
  let row: Element | null = null;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const was = n.nodeValue ?? "";
    if (!was.trim()) continue;
    const at = n.parentElement!.closest(ROWS); // a new line of text begins a new sentence
    if (at !== row) start = true;
    row = at;
    const skip = n.parentElement?.closest(NOT);
    if (!skip || !block.contains(skip)) {
      const now = AGED.test(before) && /^\d+[SMHD]$/.test(was) ? was.toLowerCase() : plainText(was, start, tickers);
      if (now !== was) n.nodeValue = now;
    }
    before = was;
    start = /(^|\s)[·|]\s*$|[.!?]\s*$/.test(was);
  }
}

function openTickers(): Set<string> {
  const out = new Set<string>();
  for (const p of Object.values(workspace.get().panels)) {
    const v = currentView(p);
    for (const w of [v.security?.symbol ?? "", ...v.args]) for (const part of w.toUpperCase().split(/[^A-Z0-9&]+/)) if (part.length > 1 && !ENGLISH.has(part) && !SMALL.has(part)) out.add(part);
  }
  return out;
}

/** Keeps the small text under `ref` in plain words while `on`. Not for the chart screens: their texts change with every mouse move. */
export function usePlainText(ref: RefObject<Element | null>, on: boolean): void {
  useEffect(() => {
    const root = ref.current;
    if (!root || !on) return;
    const blockOf = (n: Node): Element | null => {
      let el = (n.nodeType === Node.ELEMENT_NODE ? (n as Element) : n.parentElement)?.closest(WHERE) ?? null;
      if (!el || !root.contains(el) || el.closest(NOT)) return null;
      // The outermost one: a dim span inside a line is a part of that line's sentence.
      for (let up = el.parentElement?.closest(WHERE); up && root.contains(up); up = up.parentElement?.closest(WHERE)) el = up;
      return el;
    };
    const run = (nodes: Iterable<Node>) => {
      const blocks = new Set<Element>();
      for (const n of nodes) {
        const own = blockOf(n);
        if (own) blocks.add(own);
        else if (n.nodeType === Node.ELEMENT_NODE) for (const el of (n as Element).querySelectorAll(WHERE)) { const b = blockOf(el); if (b) blocks.add(b); }
      }
      if (!blocks.size) return;
      const tickers = openTickers();
      for (const b of blocks) rewrite(b, tickers);
      seen.takeRecords(); // what this wrote itself
    };
    const seen = new MutationObserver((ms) => run(ms.flatMap((m) => (m.type === "childList" ? [...m.addedNodes] : [m.target]))));
    run([root]);
    seen.observe(root, { childList: true, subtree: true, characterData: true });
    return () => seen.disconnect();
  }, [ref, on]);
}
