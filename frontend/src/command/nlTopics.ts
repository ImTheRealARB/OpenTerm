/**
 * Plain-English phrases about the MARKET or the APP, not about one company: "top gainers", "economic calendar", "us inflation
 * rate", "crypto", "my portfolio", "open settings". Pure data plus one lookup (no React, no network), so vitest can run it.
 *
 * WHY THIS FILE EXISTS: the company search (nlIndex.ts) reads any noun as a company name, so before this table "crypto" offered
 * CCEL, "inflation" offered INFQ and "how is the market" opened MTAK. These phrases are decided first and never reach it.
 *
 * HOW A ROW MATCHES: polite words are cut off both ends ("show me the top gainers today" -> "top gainers"), then the row's pattern
 * must match EVERYTHING that is left. A phrase that also names a company ("apple dividend") therefore never matches a row.
 * To add a phrase, add it to a row's pattern; nlTopics.test.ts checks that every command here is a registered function.
 */

/** Words that say nothing about WHAT is wanted. Cut from the ends only, so "rate of inflation" keeps its middle. */
const POLITE = new Set(
  ("show me the a an my our please get give see view open go to display find list check tell about what whats is are how hows do i can could you " +
    "of for on in at now today todays current currently latest live right this week tomorrow tonight doing want need look looking up let us all some any").split(" "),
);
/** Words that would be cut but carry the meaning in these phrases ("us inflation": US, not the pronoun). */
const KEEP_FIRST = new Set(["us"]);

/** "Show me the top gainers today?" -> "top gainers". */
export function topicCore(text: string): string {
  const w = text.toLowerCase().replace(/[’']s\b/g, "").replace(/[’']/g, "").replace(/[^a-z0-9&/%$. -]+/g, " ").split(/\s+/).map((x) => x.replace(/\.+$/, "")).filter(Boolean);
  while (w.length && POLITE.has(w[0]) && !(KEEP_FIRST.has(w[0]) && w.length > 1)) w.shift();
  while (w.length && POLITE.has(w[w.length - 1])) w.pop();
  return w.join(" ");
}

const CHART_TAIL = "(?: (?:chart|charts|prices?|rates?|list|board|overview|data|news))?";

/** [pattern for the whole core phrase, command]. First match wins. */
export const TOPICS: readonly [RegExp, string][] = (
  [
    ["(?:s&p 500|s&p500|sp500|spx) (?:members?|constituents|components|stocks|companies)", "MEMB SPX"],
    ["nasdaq 100 (?:members?|constituents|components|stocks|companies)", "MEMB NDX"],
    ["dow(?: jones)? (?:members?|constituents|components|stocks|companies)", "MEMB DJI"],
    // ---- movers and the market as a whole ----
    ["(?:top|biggest|best|days?|stock|market)* ?(?:gainers?|winners?)(?: stocks?)?|(?:best|top) performing stocks?|stocks? (?:that are )?up(?: the)? most", "MOV GAINERS"],
    ["(?:top|biggest|worst|days?|stock|market)* ?(?:losers?|decliners?)(?: stocks?)?|worst performing stocks?|stocks? (?:that are )?down(?: the)? most", "MOV LOSERS"],
    ["(?:most |top )?(?:active|traded)(?: stocks?| shares?)?|most traded stocks?|highest volume(?: stocks?)?", "MOV ACTIVE"],
    ["(?:top |biggest |market |stock )*movers?(?: and shakers)?|(?:stocks? )?(?:moved|moving)(?: the)?(?: markets?| most)?", "MOV"],
    ["(?:world|global|major|stock|international|share)* ?(?:market|markets|indices|indexes)(?: overview| summary| performance| status)?|market (?:doing|down|up)|why (?:is|are) (?:the )?(?:stock )?markets? (?:down|up)", "WEI"],
    ["(?:top |biggest |market |stock )*(?:indian?|nse|nifty) (?:stock |market |top )*(?:movers?|gainers?|winners?)|(?:top |biggest )*(?:movers?|gainers?) in india", "MOV IN"],
    ["(?:top |biggest |worst )*(?:indian?|nse|nifty) (?:stock |market |top )*losers?|(?:top |biggest )*losers? in india", "MOV IN LOSERS"],
    ["(?:fii|dii|fiis|diis|fpi|foreign|foreign investors?|foreign funds?)(?: ?(?:/|and|&) ?(?:dii|fii|diis|fiis|domestic))?(?: (?:flows?|activity|data|buying|selling|net|cash|investment))*|who is buying(?: in)?(?: india| indian shares)?", "FLOWS"],
    ["(?:bulk|block|large|big)(?: (?:and|&|/) (?:bulk|block))? (?:deals?|trades?)(?: india| nse)?", "DEALS"],
    ["(?:indian?|nse|nifty) (?:results?|earnings)(?: calendar| dates?| season| schedule)?|results? (?:calendar|dates?|season)(?: india)?|board meetings?", "ERN IN"],
    ["(?:gift nifty|index futures|stock futures|market futures|futures market|sgx nifty)(?: price)?|futures", "WEI FUT"],
    ["(?:us|american) sectors?(?: performance| returns?)?", "SECT US"],
    ["(?:indian?|nse) (?:sectors?|industries)(?: performance| returns?)?|sector returns?", "SECT IN"],
    ["(?:indian?|india's) (?:economy|macro|inflation|gdp|interest rates?|economic data)|(?:rbi )?repo rate", "BTMM IN"],
    ["(?:sector|sectors|industry|industries)(?: performance| heat ?map| overview)?", "IMAP SECTOR"],
    ["(?:stock |stocks |market |equity |s&p 500 )*heat ?map|(?:heat ?)?map of the (?:stock )?market", "IMAP"],
    ["crypto(?:currency)? heat ?map", "IMAP CRYPTO"],
    ["etf heat ?map", "IMAP ETF"],

    // ---- calendars ----
    ["my (?:calendar|dates|events|upcoming (?:results|earnings|events|dividends))|(?:what(?:s| is) )?coming up(?: for (?:me|my (?:stocks|shares|companies|portfolio)))?|(?:upcoming |next )?(?:results|earnings|dividends|events) (?:of|for|in) my (?:stocks|shares|companies|portfolio|watch ?list)", "CAL"],
    ["(?:economic|economy|eco|macro) (?:calendar|events?|releases?|data)", "ECO"],
    ["(?:upcoming |next )?earnings(?: calendar| dates?| season| reports?| schedule)?(?: this)?|(?:companies|who|which companies)(?: is| are)? report(?:s|ing)?(?: earnings)?", "ERN"],
    ["(?:upcoming |recent |new |next )*ipos?(?: calendar| list| this month)?", "IPO"],
    ["(?:next |upcoming |when is the next )*(?:fed|fomc) (?:meetings?|decisions?|minutes|statements?|calendar|dates?)|dot plot", "FOMC"],
    ["(?:market|exchange|trading|stock market) (?:holidays?|hours|calendar)", "CDR"],

    // ---- rates and bonds ----
    ["(?:fed )?rate (?:cut|hike)s?(?: odds| probabilit(?:y|ies)| expectations| chances?)?|fed (?:rate )?(?:cut |hike )?(?:odds|probabilit(?:y|ies)|expectations)|fed (?:watch|rate (?:cut|hike)s?)", "WIRP"],
    ["(?:(?:global |world )?(?:central banks?|policy|interest|repo|rbi|fed|federal funds|fed funds|ecb|boj|boe|bank of england|bank of japan))(?: (?:interest|policy|repo|funds))? ?(?:rates?|decisions?|calendar)|central banks?", "CENB"],
    ["risk[ -]free rates?|(?:us )?(?:treasury|treasuries|treasurys)(?: bonds?)?(?: yields?| curve| yield curve| rates?)?|(?:us )?yield curves?|(?:us )?(?:2|5|10|20|30)[ -]?(?:y|yr|year) (?:treasury|treasuries|bond|note|yield|t-?bond)(?: yields?| rates?| notes?| bonds?)?|(?:us )?bond (?:yields?|market)", "RATES"],
    ["(?:world|global|government|sovereign|india|indian|german|uk|japan)* ?(?:government |govt )?bonds?(?: yields?)?|g-?secs?", "WB"],
    ["(?:us )?(?:mortgage rates?|housing(?: market| data| prices)?|home prices|house prices)", "RE"],
    ["(?:corporate )?credit spreads?|high yield spreads?", "CRPR"],
    ["sofr|money market(?: rates?)?|overnight rates?", "MMR"],

    // ---- economies (one country: see ECON below) ----
    ["(?:world |global |country )?(?:inflation|cpi|consumer price index|gdp|gdp growth|unemployment|jobless|economic growth|economies|economy|government debt)(?: rates?| by country| data| growth)?", "WECO"],
    ["gdp ?now(?:cast)?|gdp nowcast", "NOWC"],
    ["(?:economic|economy|gdp|inflation|imf|growth) (?:forecasts?|outlook|projections?)", "ECFC"],
    ["housing starts", "RE"],

    // ---- currencies, commodities, crypto ----
    [`(?:currency|currencies|forex|fx|foreign exchange|exchange)(?: (?:rates?|market))?${CHART_TAIL}`, "FX"],
    [`(?:commodity|commodities)(?: market)?${CHART_TAIL}`, "CMDTY"],
    ["energy(?: prices?| market| board)?|(?:gasoline|petrol|diesel|fuel) prices?", "NRG"],
    ["(?:top |best |all )*(?:crypto|cryptos|cryptocurrency|cryptocurrencies|coins)(?: (?:market|markets|prices?|board|list|overview))?", "CRYP"],
    ["(?:crypto |perp |perpetual )*funding rates?", "FUND"],
    ["(?:crypto )?liquidations?", "LIQ"],
    ["stable ?coins?(?: supply)?", "STBL"],
    ["defi(?: yields?| pools?)?", "DEFI"],

    // ---- news ----
    ["(?:top |breaking |market |markets |stock market |business |financial |world market )+(?:news|headlines)", "N MARKETS"],

    // ---- the user's own things and the app ----
    ["(?:risk of )(?:my )?portfolio|portfolio risk", "RISK"],
    ["portfolio|holdings|positions|investments", "PORT"],
    ["my (?:files|documents|library|pdfs?|reports)|(?:file|document) library|(?:upload|add) (?:a |an |my )?(?:files?|documents?|pdfs?|annual reports?)", "LIB"],
    ["watch ?lists?", "WL"],
    ["(?:price )?alerts?", "ALRT"],
    ["(?:my )?(?:capital gains?|tax report|capital gains? (?:tax|report))(?: report| tax)?", "JRNL TAX"],
    ["(?:trade|trading) journal", "JRNL"],
    ["(?:stocks? |equity |share )?screeners?|screen (?:for )?(?:stocks|shares)", "EQS"],
    ["etfs?(?: screener| list| finder)?", "FSRC"],
    ["(?:best |top )(?:performing )?(?:indian )?(?:mutual )?funds?|(?:mutual )?fund (?:rankings?|categories)|rank(?:ing)?(?: of)? (?:mutual )?funds?", "MF RANK"],
    ...["large cap", "mid cap", "small cap", "flexi cap", "multi cap", "elss", "liquid", "gilt", "index", "hybrid"].map(
      (kind): [string, string] => [`(?:best |top )?(?:performing )?(?:indian )?${kind}s? (?:mutual )?funds?`, `MF RANK ${kind.toUpperCase()}`],
    ),
    ["(?:indian )?mutual funds?", "MF"],
    ["(?:news |trending |hot )(?:trends?|topics?)|trending(?: news| now| today)?|what(?:s| is) trending|what is (?:in the news|the news about)", "N TRENDS"],
    ["prediction markets?|polymarket|kalshi", "PRED"],
    ["weather(?: forecast)?", "WETR"],
    ["world map|map of the world|ships? map", "MAP"],
    ["(?:help|commands|use|use this|use openterm|use this app|manual|guide)", "HELP"],
    ["(?:functions|function list|features)", "FUNC"],
    ["(?:keyboard )?shortcuts?|hot ?keys|key ?bindings?", "SHORTCUTS"],
    ["(?:api|apis) keys?", "APIKEYS"],
    ["(?:change |edit )?(?:settings?|preferences|options menu)", "SETTINGS"],
    ["(?:change |switch |set )*(?:the )?(?:colou?r )?themes?", "THEME"],
    ["(?:turn on |switch to |use )?(?:light|white) (?:mode|theme)", "THEME LIGHT"],
    ["(?:turn on |switch to |use )?(?:dark|black|night) (?:mode|theme)", "THEME AMBER"],
    ["(?:data )?sources", "SOURCES"],
    ["(?:warren )?buffett?s?(?: portfolio| holdings| stocks)", "MGR BERKSHIRE"],
    ["(?:daily|morning|market) brief(?:ing)?", "BRIEF"],
  ] as [string, string][]
).map(([re, cmd]) => [new RegExp(`^(?:${re})$`), cmd]);

/** Country words -> the name ECST takes. Kept to economies people ask about; any other country works with `ECST <COUNTRY> CPI`. */
const COUNTRIES: Record<string, string> = {
  us: "US", usa: "US", american: "US", america: "US", "united states": "US",
  india: "INDIA", indian: "INDIA", uk: "UK", british: "UK", britain: "UK", "united kingdom": "UK",
  china: "CHINA", chinese: "CHINA", japan: "JAPAN", japanese: "JAPAN", germany: "GERMANY", german: "GERMANY",
  france: "FRANCE", french: "FRANCE", canada: "CANADA", canadian: "CANADA", brazil: "BRAZIL", australia: "AUSTRALIA",
  italy: "ITALY", spain: "SPAIN", mexico: "MEXICO", russia: "RUSSIA", turkey: "TURKEY", indonesia: "INDONESIA",
};
export const isCountry = (word: string): boolean => word.toLowerCase() in COUNTRIES;
/** What is asked about a country -> ECST indicator. Growth before GDP: "gdp growth" contains "gdp". */
const INDICATORS: [RegExp, string][] = [
  [/\bgdp growth\b|\beconomic growth\b/, "GDPG"],
  [/\bgdp per capita\b/, "GDPPC"],
  [/\bgdp\b/, "GDP"],
  [/\binflation\b|\bcpi\b|\bconsumer prices?\b/, "CPI"],
  [/\bunemployment\b|\bjobless\b/, "UNEMP"],
  [/\bpopulation\b/, "POP"],
  [/\b(?:government |national |public )?debt\b/, "DEBT"],
];

/** "us inflation rate", "gdp of india" -> `ECST US CPI`. Null when any word is neither a country nor an indicator. */
function countryStat(core: string): string | null {
  const hit = INDICATORS.find(([re]) => re.test(core));
  if (!hit) return null;
  const country = core.replace(hit[0], " ").replace(/\b(?:rates?|data|of|in|for|the|chart|numbers?|figures?)\b/g, " ").replace(/\s+/g, " ").trim();
  return COUNTRIES[country] ? `ECST ${COUNTRIES[country]} ${hit[1]}` : null;
}

/** "weather in new york" -> `WETR new york`; "odds of recession" / "election odds" -> `PRED ...`. */
function withSubject(core: string): string | null {
  const weather = /^weather(?: forecast)? (?:in|for|at) ([a-z .-]+)$/.exec(core) ?? /^([a-z .-]+) weather(?: forecast)?$/.exec(core);
  if (weather) return `WETR ${weather[1].toUpperCase()}`;
  const odds = /^(?:odds|probability|chances?|likelihood) (?:of|for) (?:a |an |the )?([a-z0-9 .-]+)$/.exec(core) ?? /^([a-z0-9 .-]+) (?:odds|probability|chances)$/.exec(core);
  return odds ? `PRED ${odds[1].toUpperCase()}` : null;
}

/** The command for a market-wide or app phrase, or null. `isFunction` guards against a code that is not in this build. */
export function topicCommand(text: string, isFunction: (code: string) => boolean): string | null {
  const core = topicCore(text);
  if (!core) return null;
  // "my" is a polite word ("my portfolio"), but in "my calendar" and "my files" it is the point: a row that names it goes first.
  const own = /\bmy\b/i.test(text) ? `my ${topicCore(text.replace(/^.*?\bmy\b/i, ""))}` : null;
  const row = (own && TOPICS.find(([re]) => re.source.includes("my ") && re.test(own))) || TOPICS.find(([re]) => re.test(core));
  const cmd = row?.[1] ?? countryStat(core) ?? withSubject(core);
  return cmd && isFunction(cmd.split(" ")[0]) ? cmd : null;
}

/** An action on a company, read out of a sentence. `company` still has to be resolved to a symbol. */
export type NlAction =
  | { kind: "alert"; company: string; op: ">" | "<" | null; value: number; pct?: boolean }
  | { kind: "watch"; company: string; list: string | null };

const NUM = String.raw`(?:\$|rs\.? ?|usd |inr )?(\d[\d,]*(?:\.\d+)?)`;
const UP = "above|over|crosses above|goes above|rises above|rises to|goes over|exceeds|>";
const DOWN = "below|under|drops below|falls below|goes below|drops to|falls to|dips below|<";

/** "set an alert for apple above 300", "alert me when tesla hits 500", "add apple to my tech watchlist". */
export function parseAction(text: string): NlAction | null {
  const t = text.toLowerCase().replace(/[?!]+/g, " ").replace(/\s+/g, " ").trim();
  if (/\b(?:alert|alerts|notify|remind|ping|tell me when|tell me if)\b/.test(t)) {
    const m = new RegExp(String.raw`^(.*?) (?:(?:is|goes|gets|trades|price|moves|reaches|hits|at|crosses|touches) )*(${UP}|${DOWN}|hits|reaches|at|crosses|touches)? ?${NUM}(?: dollars| rupees)?$`).exec(t);
    if (m) {
      const company = m[1].replace(/\b(?:set|create|add|make|an?|price|alerts?|me|notify|remind|ping|tell|when|if|for|on|the|stock|share|please|is|goes|hits|reaches|crosses|touches|trades|gets)\b/g, " ").replace(/\s+/g, " ").trim();
      const op = m[2] === undefined ? null : new RegExp(`^(?:${UP})$`).test(m[2]) ? ">" : new RegExp(`^(?:${DOWN})$`).test(m[2]) ? "<" : null;
      if (company) return { kind: "alert", company, op, value: Number(m[3].replace(/,/g, "")) };
    }
  }
  const w = /^(?:please )?(?:add|put) (.+?) (?:to|on|in|into) (?:my |the )?(?:([a-z0-9_.-]+) )?watch ?list$/.exec(t);
  return w ? { kind: "watch", company: w[1], list: w[2] ? w[2].toUpperCase() : null } : null;
}
