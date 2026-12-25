/**
 * Routing of plain-English input (pure, lazy side; see nlResolve.ts). Order:
 *   1. market-wide and app phrases ("top gainers", "economic calendar", "my portfolio"; nlTopics.ts)
 *   2. actions ("alert me when apple goes above 300", "add apple to my tech watchlist", "correlation between gold and bitcoin")
 *   3. compare ("apple vs microsoft 1 year" -> `AAPL GP 1Y VS MSFT`)
 *   4. a company next to a function code ("apple dcf", "gp tesla 5y")
 *   5. screener ("tech stocks with price under 50" -> `EQS <text>`), only for plural stock words plus a recognised filter
 *   6. company + intent (natural.ts)
 * With `ctx.strict` (the text was also a valid command) only 1, 4 and 6 run, and 6 accepts nothing uncertain.
 */
import { interpretScreener, looksLikeEnglish } from "../functions/eqsNatural";
import { NEWS_SECTIONS } from "../functions/newsArgs";
import { compareCommand, parseCompare, type CompareParse } from "./compareNatural";
import { fxPair } from "./nlAliases";
import { findCompanies, findCompany, isFiller } from "./nlIndex";
import { extractRange } from "./nlRange";
import { interpretNatural, type Lookup, type NlContext } from "./natural";
import { isCountry, parseAction, topicCommand } from "./nlTopics";

export type RouteResult =
  | { kind: "command"; command: string; why: string; verify?: Lookup }
  | { kind: "choices"; choices: { command: string; label: string }[]; verify?: Lookup }
  | { kind: "error"; message: string }
  /** `lookup` and `verify`: see natural.ts Lookup; nlResolve.ts asks Yahoo's name search. */
  | { kind: "none"; lookup?: Lookup };

const STOCK_WORDS = /\b(?:stocks|shares|companies|equities)\b/;

const symbolOf = (command: string): string => command.split(" ")[0];

/**
 * "news tech" -> `N TECH`: the word "news" plus exactly one section word is a news-section request, not a company name.
 * Why a rule here and not a blanket alias "news" -> N in functions/aliases.ts: an alias would also turn "news apple" into
 * `N APPLE` (a keyword search), but "news apple" must stay "AAPL N" (Apple's headlines), which the company + intent
 * path below already does. So we only step in when the second word is a real section.
 * The list is imported from newsArgs.ts (its single home), never copied, so a new section works here automatically.
 */
function newsSection(body: string): string | null {
  const words = body.trim().toUpperCase().split(/\s+/);
  if (words.length !== 2) return null;
  const word = words[0] === "NEWS" ? words[1] : words[1] === "NEWS" ? words[0] : ""; // "news tech" and "tech news"
  return NEWS_SECTIONS.includes(word) ? word : null;
}

/** Words -> the one certain company they name, or null. Every word must be part of the name (polite words at the ends aside). */
function certain(words: string[], ctx: NlContext): string | null {
  const none: ReadonlySet<string> = new Set();
  const w = words.map((x) => x.toLowerCase().replace(/[’']s$/, "").replace(/[?!,]+/g, "")).filter(Boolean);
  while (w.length && isFiller(w[0], none)) w.shift();
  while (w.length && isFiller(w[w.length - 1], none)) w.pop();
  const f = w.length ? findCompany(w, ctx.companies, none) : null;
  return f && f.len === w.length && f.res.kind === "one" && f.res.strong ? f.res.symbol : null;
}

/** Codes that take the panel's security although the registry does not say they need one. */
export const TAKES_SECURITY = new Set(["BETA", "ESG", "MA", "TAS", "BIGT", "FOOT", "TPO"]);

/**
 * A company name where the grammar wants a ticker: "apple dcf" -> `AAPL DCF`, "apple fa q is" -> `AAPL FA q is`, and the code first:
 * "gp tesla", "dcf of apple" -> `AAPL DCF`. Only codes that take a security, so "home depot" is not HOME.
 */
function nameWithCode(body: string, ctx: NlContext): RouteResult | null {
  const tokens = body.trim().split(/\s+/);
  if (tokens.length < 2) return null;
  const takes = (t: string): boolean => {
    const c = t.toUpperCase();
    return c.length > 1 && ctx.isFunction(c) && (TAKES_SECURITY.has(c) || (ctx.needsSecurity?.(c) ?? false));
  };
  const at = tokens.findIndex((t, i) => i > 0 && takes(t));
  if (at > 0) {
    const symbol = certain(tokens.slice(0, at), ctx);
    if (symbol) {
      const rest = tokens.slice(at + 1).filter((t) => !isFiller(t.toLowerCase(), new Set()));
      const code = tokens[at].toUpperCase();
      return { kind: "command", command: [symbol, code, ...rest].join(" "), why: `${symbol} ${code}` };
    }
  }
  const code = tokens[0].toUpperCase();
  if (code === "TRADE" && !isCountry(tokens[1])) {
    // TRADE is trade flows between countries; "trade apple" is about the company. OpenTerm places no orders, so open the company.
    const symbol = certain(tokens.slice(1), ctx);
    if (symbol) return { kind: "command", command: symbol, why: symbol };
  }
  if (!takes(code)) return null;
  // The longest name first; what follows it stays as arguments ("gp tesla 5y").
  for (let end = tokens.length; end > 1; end--) {
    const symbol = certain(tokens.slice(1, end), ctx);
    if (symbol) return { kind: "command", command: [symbol, code, ...tokens.slice(end)].join(" "), why: `${symbol} ${code}` };
  }
  return null;
}

/** Alerts, watchlists and correlation: sentences that DO something with a company. Null when the text is none of these. */
function routeAction(body: string, ctx: NlContext): RouteResult | null {
  const a = parseAction(body);
  if (a) {
    const symbol = certain(a.company.split(" "), ctx);
    if (!symbol) return { kind: "error", message: `WHICH SECURITY IS "${a.company.toUpperCase()}"? TYPE ITS TICKER` };
    if (a.kind === "watch") {
      if (!a.list) return { kind: "error", message: `WHICH WATCHLIST? NAME IT, E.G. WL TECH ADD ${symbol}` };
      return { kind: "command", command: `WL ${a.list} ADD ${symbol}`, why: "WL ADD" };
    }
    // "hits 500" does not say from which side, and an alert on the wrong side would fire at once: ask.
    if (a.op) return { kind: "command", command: `ALRT ${symbol} ${a.op} ${a.value}`, why: "ALRT" };
    return {
      kind: "choices",
      choices: [
        { command: `ALRT ${symbol} > ${a.value}`, label: `ALERT WHEN ${symbol} RISES ABOVE ${a.value}` },
        { command: `ALRT ${symbol} < ${a.value}`, label: `ALERT WHEN ${symbol} FALLS BELOW ${a.value}` },
      ],
    };
  }
  const corr = /^(?:show |what is |whats )?(?:me )?(?:the )?correlations? (?:between |of |for )?(.+)$/i.exec(body.trim());
  if (corr && ctx.isFunction("CORR")) {
    const names = corr[1].split(/\s*,\s*|\s+(?:and|vs|versus|with|to)\s+/i).filter(Boolean);
    const symbols = names.map((n) => certain(n.split(/\s+/), ctx));
    if (symbols.length >= 2 && symbols.every((s) => s !== null)) return { kind: "command", command: `CORR ${symbols.join(" ")}`, why: "CORR" };
  }
  return null;
}

function route(body: string, ctx: NlContext): RouteResult {
  const topic = topicCommand(body, ctx.isFunction);
  if (topic) return { kind: "command", command: topic, why: topic };
  if (ctx.strict) return nameWithCode(body, ctx) ?? interpretNatural(body, ctx);
  const test = /^(?:please )?back ?test (.+)$/i.exec(body.trim());
  if (test && ctx.isFunction("BT")) {
    // A backtest needs an exact rule, which a sentence rarely gives: open the tester, or let the AI write the rule (own key).
    const ai = ctx.isFunction("AI") ? [{ command: `AI BT ${test[1]}`, label: "LET THE AI WRITE THE RULE (NEEDS A KEY)" }] : [];
    return { kind: "choices", choices: [{ command: "BT", label: "OPEN THE BACKTESTER" }, ...ai] };
  }
  const action = routeAction(body, ctx);
  if (action) return action;
  const section = newsSection(body);
  if (section) return { kind: "command", command: `N ${section}`, why: "N SECTION" };
  const side = body.replace(SIDE_BY_SIDE, " ").replace(/\s+/g, " ").trim();
  if (side !== body.trim() && parseCompare(side)) return asCompanyTable(routeCompare(side, ctx));
  const cmp = parseCompare(body);
  if (cmp && !isCurrencyPair(cmp)) return routeCompare(body, ctx);
  const coded = nameWithCode(body, ctx);
  if (coded) return coded;
  if (STOCK_WORDS.test(body.toLowerCase()) && looksLikeEnglish(body) && interpretScreener(body).args.length) {
    return { kind: "command", command: `EQS ${body.trim()}`, why: "EQS" };
  }
  return interpretNatural(body, ctx);
}

/** "dollar vs rupee", "usd vs inr": two currencies are one exchange rate, not a comparison of two securities. */
const isCurrencyPair = (c: CompareParse): boolean => c.more.length === 0 && fxPair(`${c.a} ${c.b}`) !== null;

/** Words that ask for the companies' figures and not for their price chart: "compare tcs and infosys side by side". */
const SIDE_BY_SIDE = /\b(?:side by side|as companies|fundamentals|financials|by the numbers|which is (?:better|cheaper)|valuations?)\b[?.!]*/gi;

/** `TCS.NS GP VS INFY.NS` -> `TCS.NS COMP INFY.NS`: the names are found the same way, only the screen differs. */
function asCompanyTable(r: RouteResult): RouteResult {
  const swap = (command: string): string => command.replace(/^(\S+) GP(?: \S+)? VS /, "$1 COMP ");
  if (r.kind === "command") return { ...r, command: swap(r.command), why: "COMP" };
  if (r.kind === "choices") return { ...r, choices: r.choices.map((c) => ({ ...c, command: swap(c.command) })) };
  return r;
}

function routeCompare(original: string, ctx: NlContext): RouteResult {
  // The range is read by the shared reader (nlRange: word numbers, "18 months", "since 2021" -> the closest GP range) and cut out
  // of the sentence first; compareNatural then only has to split the names. If cutting it leaves no two names ("apple vs 3m"),
  // the original sentence is used and compareNatural's own range reading applies.
  const st = { s: original.toLowerCase() };
  const found = extractRange(st, ctx.now ?? new Date());
  const cut = found && parseCompare(st.s) ? st.s : null;
  const body = cut ?? original;
  const range = cut ? found!.range : undefined;
  const note = cut ? found!.note : undefined;
  /** Puts the range into `AAPL GP VS MSFT` -> `AAPL GP 5Y VS MSFT`. */
  const withRange = (command: string): string => (range ? command.replace(/^(\S+) GP/, `$1 GP ${range}`) : command);
  const parse = parseCompare(body)!;
  // "apple microsoft and google" splits into "apple microsoft" + "google": a part that names several companies gives all of them.
  const parts = [parse.a, parse.b, ...parse.more].map((p) => findCompanies(p.toLowerCase().split(/\s+/), ctx.companies) ?? certain(p.split(/\s+/), ctx));
  if (parts.some(Array.isArray) && parts.every((p) => p !== null)) {
    const symbols = [...new Set(parts.flatMap((p) => (typeof p === "string" ? [p] : p!.flatMap((f) => (f.res.kind === "one" ? [f.res.symbol] : [])))))].slice(0, 4);
    return { kind: "command", command: withRange(`${symbols[0]} GP VS ${symbols.slice(1).join(" ")}`), why: ["GP VS", note].filter(Boolean).join(" · ") };
  }
  const picked = new Map<string, string>();
  let ambiguous: { phrase: string; hits: { symbol: string; label: string }[] } | null = null;
  for (const phrase of [parse.a, parse.b, ...parse.more]) {
    const r = interpretNatural(phrase, ctx);
    if (r.kind === "command") picked.set(phrase, symbolOf(r.command));
    else if (r.kind === "choices") {
      picked.set(phrase, symbolOf(r.choices[0].command));
      ambiguous ??= { phrase, hits: r.choices.map((c) => ({ symbol: symbolOf(c.command), label: c.label })) };
    }
  }
  const build = (swap?: { phrase: string; symbol: string }) =>
    compareCommand(body, (p) => (swap && p === swap.phrase ? swap.symbol : (picked.get(p) ?? null)));
  const base = build();
  if (base.error) return { kind: "error", message: base.error };
  if (!ambiguous) return { kind: "command", command: withRange(base.command!), why: ["GP VS", note].filter(Boolean).join(" · ") };
  const { phrase, hits } = ambiguous;
  const choices = hits.flatMap((h) => {
    const c = build({ phrase, symbol: h.symbol }).command;
    return c ? [{ command: withRange(c), label: h.label }] : [];
  });
  return choices.length ? { kind: "choices", choices } : { kind: "error", message: base.error ?? "COMPARE NEEDS TWO DIFFERENT NAMES" };
}

export { route as routeNatural };
