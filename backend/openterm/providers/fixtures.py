"""Replays responses recorded from the real endpoints (backend/tests/fixtures). Exact matches only:
anything not recorded is a 404, so fixture mode can never invent data for an unknown symbol.

Routing: many small checkers (`_route_*`), tried in the order of `ROUTE_TABLE` at the bottom of this file; the first to answer wins."""

import asyncio
import base64
import json
import os
from collections import defaultdict
from collections.abc import Callable
from datetime import date, datetime
from pathlib import Path

import httpx

from .filings_fixtures import route_filings  # Phase 29: FTS, MA, LEGAL, BIO, RELS, ESG
from .macrod_fixtures import route_macrod  # Phase 30: macro, rates and commodities depth

# "Today" for every screen that uses DataService.today() in fixture mode: the day the PortWatch rows were recorded, eight days after
# the newest recorded Fed statement. When you record those again, move this date to the new recording day.
RECORDED_ON = date(2026, 11, 5)
FIXTURES = Path(__file__).resolve().parents[2] / "tests" / "fixtures"

ROUTES = {
    ("/v8/finance/chart/AAPL", "1y", "1d"): "yahoo_chart_aapl_1y_1d",
    ("/v8/finance/chart/RELIANCE.NS", "1d", "5m"): "yahoo_chart_reliance_1d_5m",
    # Recorded in the hours after the NSE close, when Yahoo sends the newest daily bar with `close: null`.
    ("/v8/finance/chart/RELIANCE.NS", "1mo", "1d"): "yahoo_chart_reliance_1mo_1d_noclose",
    ("/v1/finance/search", "relian"): "yahoo_search_relian",
    ("/api/quote/AAPL/info", "stocks"): "nasdaq_info_aapl",
}
SUMMARIES = {"AAPL": "yahoo_summary_aapl", "RELIANCE.NS": "yahoo_summary_reliance_ns", "MSFT": "yahoo_summary_msft", "META": "yahoo_summary_meta"}
# Path-only routes (one recording each). Unrecorded queries on these hosts are 404s.
PATHS = {
    "/rs/search/combinedcms/view.xml": "rss_cnbc",
    "/public/rss/mw_topstories": "rss_marketwatch",
    "/news/business/rss.xml": "rss_bbc",
    "/markets/rssfeeds/1977021501.cms": "rss_et",
    "/rss/markets": "rss_mint",
    "/api/marketmovers": "nasdaq_movers",
    "/api/v3/ticker/24hr": "binance_24hr",
}
# Phase 12: Binance klines / funding (BTCUSDT only; any other symbol is a 404, never invented data).
BINANCE_KLINES = {"/api/v3/klines": "binance_spot_klines_btcusdt_1d", "/fapi/v1/klines": "binance_perp_klines_btcusdt_1d",
                  "/fapi/v1/fundingRate": "binance_perp_funding_btcusdt"}
YAHOO_RSS = {"AAPL": "yahoo_rss_aapl"}
BING_NEWS = {"oil prices": "bing_news_oil_prices"}  # HAND-MADE items (Bing does not allow its results to be republished)
GDELT = {"nvidia": "gdelt_nvidia"}
COINGECKO = {"usd": "coingecko_markets_usd"}
# Simulated upstream latency (bench "cold network" budget). 0 = instant.
LATENCY_S = float(os.environ.get("OPENTERM_FIXTURE_LATENCY_MS", "0")) / 1000


def _load(name: str) -> httpx.Response:
    rec = json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))
    if "b64" in rec:  # binary answers (the Ken French zips) are recorded as base64
        return httpx.Response(rec["status"], content=base64.b64decode(rec["b64"]), headers={"content-type": rec["content_type"]})
    if "text" in rec:  # XML feeds and plain-text answers are recorded as text
        return httpx.Response(rec["status"], text=rec["text"], headers={"content-type": rec["content_type"]})
    return httpx.Response(rec["status"], json=rec["body"])


def _keyed(table: dict[str, str], key: str) -> httpx.Response:
    return _load(table[key]) if key in table else httpx.Response(404, text="not recorded")


async def _handler(request: httpx.Request) -> httpx.Response:
    if LATENCY_S:
        await asyncio.sleep(LATENCY_S)
    return _route(request)


RECORDED_FEEDS = {"CNBC", "MARKETWATCH", "BBC BUSINESS", "ECONOMIC TIMES", "MINT"}


def _news_table_feed(request: httpx.Request) -> httpx.Response | None:
    """Feeds of the curated table (providers/news_feeds.py) that have no recording: a tiny HAND-MADE RSS, every headline
    labelled FIXTURE so it can never be mistaken for real news. The first five feeds replay real recordings instead (PATHS)."""
    from .news_feeds import FEEDS

    feed = next((f for f in FEEDS if f.name not in RECORDED_FEEDS and f.url == str(request.url)), None)
    if feed is None:
        return None
    items = "".join(
        f"<item><title>FIXTURE {feed.name} headline {n}</title><link>https://fixture.invalid/{feed.name.replace(' ', '-').lower()}/{n}</link>"
        f"<pubDate>Thu, 05 Nov 2026 1{n}:00:00 GMT</pubDate><description>Hand-made test item, not real news.</description></item>"
        for n in (1, 2)
    )
    return httpx.Response(200, text=f'<?xml version="1.0"?><rss version="2.0"><channel>{items}</channel></rss>',
                          headers={"content-type": "application/rss+xml"})


# --- Nasdaq replacements (2026-11-26): Yahoo screener + predefined screens, REAL trimmed recordings (scripts/record_nasdaq_replacements.py).
# The fields recording lists only the three recorded industries, so fixture mode builds a 36-row universe; any other industry is a 404.
YAHOO_SCREENER_INDUSTRIES = {"Consumer Electronics": "yahoo_screener_consumer_electronics",
                             "Software\u2014Infrastructure": "yahoo_screener_software_infrastructure",
                             "Semiconductors": "yahoo_screener_semiconductors"}
YAHOO_PREDEFINED = {"day_gainers", "day_losers", "most_actives"}


def _route_yahoo_screens(request: httpx.Request) -> httpx.Response | None:
    p = request.url.path
    if p == "/v1/finance/screener/instrument/equity/fields":
        return _load("yahoo_screener_fields")
    if p == "/v1/finance/screener/predefined/saved":
        scr = request.url.params.get("scrIds", "")
        return _load(f"yahoo_predefined_{scr}") if scr in YAHOO_PREDEFINED else httpx.Response(404, text="not recorded")
    if p == "/v1/finance/screener" and request.method == "POST":
        try:
            body = json.loads(request.content)
            ops = body["query"]["operands"]
            industry = next(o["operands"][1] for o in ops if o.get("operands", [None])[0] == "industry")
        except (ValueError, KeyError, StopIteration, TypeError):
            return httpx.Response(404, text="not recorded")
        name = YAHOO_SCREENER_INDUSTRIES.get(industry)
        return _load(name) if name and body.get("offset", 0) == 0 else httpx.Response(404, text="not recorded")
    return None


# TradingView scanner (recorded 2026-11-26 by scripts/record_tradingview.py). Every scan is a POST to one path, so a recording
# is matched on its request body: each tv_*.json keeps the exact body it was recorded with under "request". A body nobody
# recorded (a changed query in the adapter) is a 404, never a near match: rerun the recorder after changing a scan.
_TV_RECORDINGS: list[tuple[object, str]] = []


def _route_tradingview(request: httpx.Request) -> httpx.Response | None:
    if request.url.host != "scanner.tradingview.com" or request.url.path not in ("/america/scan", "/india/scan", "/global/scan", "/futures/scan"):
        return None
    if not _TV_RECORDINGS:  # read once, on the first scan request
        _TV_RECORDINGS.extend((json.loads(f.read_text(encoding="utf-8"))["request"], f.stem)
                              for f in sorted(FIXTURES.glob("tv_*.json")))
    try:
        body = json.loads(request.content or b"null")
    except ValueError:
        return httpx.Response(404, text="not recorded")
    india = request.url.path == "/india/scan"  # the same body means another list on the other path
    name = next((n for req, n in _TV_RECORDINGS if req == body and n.startswith("tv_india_") == india), None)
    return _load(name) if name else httpx.Response(404, text="not recorded")


def _route_base(request: httpx.Request) -> httpx.Response:
    p = request.url.path
    q = request.url.params
    if request.url.host == "fc.yahoo.com":
        return httpx.Response(404, text="")
    if p == "/v1/test/getcrumb":
        return httpx.Response(200, text="fixturecrumb")
    if p.startswith("/v10/finance/quoteSummary/"):
        sym = p.rsplit("/", 1)[1]
        if sym in SUMMARIES:
            return _load(SUMMARIES[sym])
        return httpx.Response(404, json={"quoteSummary": {"result": None, "error": {"code": "Not Found"}}})
    if p.startswith("/ws/fundamentals-timeseries/"):  # accounts of Indian companies (scripts/record_india.py)
        name = "yahoo_fa_" + p.rsplit("/", 1)[1].lower().replace(".", "_")
        if (FIXTURES / f"{name}.json").exists():
            return _load(name)
        return httpx.Response(200, json={"timeseries": {"result": [], "error": None}})  # Yahoo's own answer for an unknown symbol
    if p in PATHS:
        return _load(PATHS[p])
    if p in BINANCE_KLINES:
        return _load(BINANCE_KLINES[p]) if q.get("symbol") == "BTCUSDT" else httpx.Response(400, json={"code": -1121})
    if p == "/rss/2.0/headline":
        return _keyed(YAHOO_RSS, q.get("s", ""))
    if p == "/news/search" and request.url.host == "www.bing.com":
        return _keyed(BING_NEWS, q.get("q", "").lstrip("+").lower())
    if p == "/api/v2/doc/doc":
        return _keyed(GDELT, (q.get("query") or "").split(" ")[0].strip('"').lower())
    if p == "/api/v3/coins/markets":
        return _keyed(COINGECKO, q.get("vs_currency", ""))
    if p == "/api/company/AAPL/company-profile":
        return _load("nasdaq_profile_aapl")
    if p == "/v7/finance/quote":
        rec = json.loads((FIXTURES / "yahoo_quote_dates.json").read_text(encoding="utf-8"))
        wanted = set(q.get("symbols", "").split(","))
        rec["body"]["quoteResponse"]["result"] = [r for r in rec["body"]["quoteResponse"]["result"] if r["symbol"] in wanted]
        return httpx.Response(200, json=rec["body"])
    if p == "/v7/finance/spark":
        # range=2d is the board sparkline call (a real recording, 30 minute closes); the one-day call carries the quotes.
        rec = json.loads((FIXTURES / ("yahoo_spark_2d.json" if q.get("range") == "2d" else "yahoo_spark.json")).read_text(encoding="utf-8"))
        wanted = set(q.get("symbols", "").split(","))
        rec["body"]["spark"]["result"] = [r for r in rec["body"]["spark"]["result"] if r["symbol"] in wanted]
        return httpx.Response(200, json=rec["body"])
    for key in [(p, q.get("range"), q.get("interval")), (p, (q.get("q") or "").lower()), (p, q.get("assetclass"))]:
        if key in ROUTES:
            return _load(ROUTES[key])
    if p.startswith("/v8/finance/chart/"):
        return _load("yahoo_chart_404")
    # Nasdaq answers unknown symbols / wrong asset class with 200 and data: null.
    return httpx.Response(200, json={"data": None, "status": {"rCode": 400}})


def fixture_transport() -> httpx.MockTransport:
    return httpx.MockTransport(_handler)


# --- Phase 21: Binance 1 second candles (spot host only; a REAL recording of 120 seconds of BTCUSDT, taken 2026-11-24) ---
def _route_binance_1s(request: httpx.Request) -> httpx.Response | None:
    """The `BINANCE_KLINES` route above answers every interval with the 1 day recording; 1 second asks get this one instead.
    BTCUSDT only, like the others (any other symbol is Binance's own 400 for an unknown pair, never invented data)."""
    q = request.url.params
    if request.url.path != "/api/v3/klines" or q.get("interval") != "1s":
        return None
    return _load("binance_spot_klines_btcusdt_1s_real") if q.get("symbol") == "BTCUSDT" else httpx.Response(400, json={"code": -1121})


# --- Phase 23: Binance spot aggregated trades (a REAL recording of the newest 1000 BTCUSDT trades, taken 2026-11-24 by scripts/record_phase23.py) ---
def _route_aggtrades(request: httpx.Request) -> httpx.Response | None:
    """BTCUSDT only (any other pair is Binance's own 400 for an unknown symbol, never invented trades). Binance's paging rules are
    applied to the one recording: `fromId` = the first `limit` trades with id >= fromId, otherwise the newest `limit`."""
    if request.url.host != "api.binance.com" or request.url.path != "/api/v3/aggTrades":
        return None
    q = request.url.params
    if q.get("symbol") != "BTCUSDT":
        return httpx.Response(400, json={"code": -1121, "msg": "Invalid symbol."})
    rows = json.loads((FIXTURES / "binance_aggtrades_btcusdt.json").read_text(encoding="utf-8"))["body"]
    limit = int(q.get("limit", "500"))
    if "fromId" in q:
        rows = [r for r in rows if r["a"] >= int(q["fromId"])][:limit]
    else:
        rows = rows[-limit:]
    return httpx.Response(200, json=rows)


# --- Phase 6: SEC EDGAR + Yahoo ownership ---
# sec_facts_*: us-gaap tags in sec_parse.TAGS only, 10-K/10-Q facts ending 2014 or later.
# sec_subs_*: filings.recent cut to the first 60 entries. sec_company_tickers: AAPL, MSFT, BRK-B only.
# sec_form4/<accession>: raw Form 4 XML of the 20 latest AAPL Form 4s in sec_subs_aapl.
SEC_FACTS = {320193: "sec_facts_aapl", 789019: "sec_facts_msft", 1326801: "sec_facts_meta",
             # Phase 29 gaps (CUST): AMD and Badger Meter, trimmed to the customer-concentration concepts (record_phase29_gaps2.py cust)
             2488: "sec_facts_amd_cust", 9092: "sec_facts_bmi_cust"}
SEC_SUBS = {2488: "sec_subs_amd_cust", 320193: "sec_subs_aapl",789019: "sec_subs_msft", 884394: "sec_subs_spy_trust", 1067983: "sec_subs_berkshire"}
YAHOO_OWN = {("AAPL", "holders"): "yahoo_holders_aapl", ("AAPL", "insiders"): "yahoo_insiders_aapl"}


def _route_phase6(request: httpx.Request) -> httpx.Response | None:
    host, p = request.url.host, request.url.path
    if host == "www.sec.gov" and p == "/files/company_tickers.json":
        return _load("sec_company_tickers")
    if host == "data.sec.gov":
        for prefix, table in (("/api/xbrl/companyfacts/CIK", SEC_FACTS), ("/submissions/CIK", SEC_SUBS)):
            if p.startswith(prefix) and p.endswith(".json"):
                cik = p[len(prefix):-5]
                return _keyed({str(k): v for k, v in table.items()}, str(int(cik)) if cik.isdigit() else cik)
        if p.startswith("/api/xbrl/frames/us-gaap/"):
            # Phase 29 (IBQ, FRM, EQS BT): /api/xbrl/frames/us-gaap/<tag>/<unit>/<period>.json -> sec_frame_<tag>_<period>.json,
            # REAL recordings (scripts/record_phase29_fund.py) trimmed to cik/accn/end/val/entityName.
            parts = p[len("/api/xbrl/frames/us-gaap/"):].removesuffix(".json").split("/")
            name = f"sec_frame_{parts[0]}_{parts[-1]}" if len(parts) == 3 else ""
            if name and (FIXTURES / f"{name}.json").exists():
                return _load(name)
        return httpx.Response(404, text="not recorded")
    if host == "www.sec.gov" and p.startswith("/Archives/edgar/full-index/") and p.endswith("/xbrl.idx"):
        # Phase 29 gaps: /Archives/edgar/full-index/<year>/QTR<q>/xbrl.idx -> sec_xbrlidx_<year>q<q>.json, REAL indexes trimmed to the
        # accessions of the recorded frames (scripts/record_phase29_gaps2.py idx). An unrecorded quarter is a 404.
        parts = p.split("/")  # ['', 'Archives', 'edgar', 'full-index', '<year>', 'QTR<q>', 'xbrl.idx']
        name = f"sec_xbrlidx_{parts[4]}q{parts[5].removeprefix('QTR')}" if len(parts) == 7 else ""
        if name and (FIXTURES / f"{name}.json").exists():
            return _load(name)
        return httpx.Response(404, text="not recorded")
    if host == "www.sec.gov" and p.startswith("/Archives/edgar/data/"):
        parts = p.split("/")  # /Archives/edgar/data/<cik>/<accession without dashes>/<document>
        acc = parts[5] if len(parts) > 6 else ""
        dashed = f"{acc[:10]}-{acc[10:12]}-{acc[12:]}" if len(acc) == 18 else ""
        if dashed and (FIXTURES / "sec_form4" / f"{dashed}.json").exists():
            return _load(f"sec_form4/{dashed}")
        # CUST option B (record_phase29_gaps2.py dim): a 10-K folder's index.json and its extracted XBRL instance, both trimmed.
        doc = parts[6] if len(parts) > 6 else ""
        if dashed and doc == "index.json" and (FIXTURES / f"sec_index_{dashed}.json").exists():
            return _load(f"sec_index_{dashed}")
        if dashed and doc.endswith("_htm.xml") and (FIXTURES / f"sec_xbrl_{dashed}.json").exists():
            return _load(f"sec_xbrl_{dashed}")
        return httpx.Response(404, text="not recorded")
    if p.startswith("/v10/finance/quoteSummary/"):
        mods = request.url.params.get("modules", "")
        kind = "holders" if "institutionOwnership" in mods else "insiders" if "insiderTransactions" in mods else None
        if kind:
            name = YAHOO_OWN.get((p.rsplit("/", 1)[1], kind))
            if name:
                return _load(name)
            return httpx.Response(404, json={"quoteSummary": {"result": None, "error": {"code": "Not Found"}}})
    return None

# --- Phase 7: macro (FRED CSV + API, Treasury curve, Nasdaq earnings, BLS/BEA ICS) ---
# Recorded 2026-10-17. fred_csv_<ID>: real fredgraph.csv answers (cosd=2021-10-01, GDP full history);
# fred_csv_dgs_curve: real multi-series answer trimmed to rows since 2025-09-01; fred_csv_404: real 404, body trimmed.
# fred_api_no_key: real answer without a key. fred_api_docshape_*: BUILT from the documented API shape (no key was
# available to record), with values copied from the real CSV / BLS recordings. Routed only when a key is sent.
_PHASE7_DGS = "DGS1MO,DGS3MO,DGS6MO,DGS1,DGS2,DGS3,DGS5,DGS7,DGS10,DGS20,DGS30"
_PHASE7_API = {
    ("series", "GDP"): "fred_api_docshape_series_GDP",
    ("series/observations", "GDP"): "fred_api_docshape_observations_GDP",
    ("releases/dates", None): "fred_api_docshape_releases_dates",
}


def _route_phase7(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if host == "fred.stlouisfed.org" and p == "/graph/fredgraph.csv":
        sid = q.get("id", "")
        name = "fred_csv_dgs_curve" if sid == _PHASE7_DGS else f"fred_csv_{sid}"
        return _load(name if (FIXTURES / f"{name}.json").exists() else "fred_csv_404")
    if host == "api.stlouisfed.org" and p.startswith("/fred/"):
        if not q.get("api_key"):
            return _load("fred_api_no_key")
        path = p.removeprefix("/fred/")
        if path == "series/search":
            if "inflation" in (q.get("search_text") or "").lower():
                return _load("fred_api_docshape_search_inflation")
            return httpx.Response(200, json={"count": 0, "offset": 0, "limit": 50, "seriess": []})
        name = _PHASE7_API.get((path, q.get("series_id")))
        if name:
            return _load(name)
        # Documented FRED error shape for an unknown series id.
        return httpx.Response(400, json={"error_code": 400, "error_message": "Bad Request.  The series does not exist."})
    if host == "home.treasury.gov" and "/daily-treasury-rates.csv/" in p:
        year = p.split("/daily-treasury-rates.csv/", 1)[1].split("/", 1)[0]
        return _keyed({"2025": "treasury_curve_2025", "2026": "treasury_curve_2026"}, year)
    if p == "/api/calendar/earnings":
        day = q.get("date", "")
        name = f"nasdaq_earnings_{day}"
        return _load(name) if (FIXTURES / f"{name}.json").exists() else httpx.Response(404, text="not recorded")
    if host == "www.bls.gov" and p == "/schedule/news_release/bls.ics":
        return _load("bls_schedule_ics")
    if host == "www.bea.gov" and p == "/news/schedule/ics/online-calendar-subscription.ics":
        return _load("bea_schedule_ics")
    return None


# --- Phase 9: screener + peers ---
# nasdaq_screener_trimmed.json is the real 2026-10-17 answer (7,002 rows) trimmed to 476 rows: the 250 largest by
# market cap plus every 30th of the rest, kept in the original order. Nothing else was edited.
PATHS.update({
    "/api/screener/stocks": "nasdaq_screener_trimmed",
    "/v6/finance/recommendationsbysymbol/AAPL": "yahoo_recs_aapl",
    # Real answer for an unknown symbol (ZZZZNOPE): 200 with an empty result list.
    "/v6/finance/recommendationsbysymbol/ZZZZNOPE": "yahoo_recs_empty",
})


# --- Phase 11: key tests (APIKEYS) ---
# keytest_*_401: real answers to a made-up key, recorded 2026-10-18 with no account. keytest_openrouter_ok is built
# from OpenRouter's docs for GET /api/v1/key (no key was available), marked "doc_shaped" in the file.
# Which recording answers which key test, by key-store name (the names in keys.TESTS).
_KEY_TEST_FILES = {
    "finnhub": "keytest_finnhub_401",
    "openai": "keytest_openai_401",
    "anthropic": "keytest_anthropic_401",
    "openrouter": "keytest_openrouter_ok",
}


def _key_test_routes() -> dict[tuple[str, str], str]:
    """(host, path) of each key test -> its recording. The URL comes from keys.TESTS itself (the real test builds it from the
    key), so this table cannot drift from the call the APIKEYS "test" button makes. Dummy key values are enough to build the URL."""
    from ..keys import TESTS

    routes = {}
    for key_name, recording in _KEY_TEST_FILES.items():
        url = httpx.URL(TESTS[key_name](defaultdict(lambda: "fixture-key"))[1])
        routes[(url.host, url.path)] = recording
    return routes


KEY_TESTS = _key_test_routes()


def _route_key_tests(request: httpx.Request) -> httpx.Response | None:
    if (name := KEY_TESTS.get((request.url.host, request.url.path))) is not None:
        return _load(name)
    return None


# --- Phase 11 step 5: LLM gateway ---
# Nothing listens for Ollama in fixture mode. OpenRouter chat replays the one recorded stream when it exists
# (llm_openrouter_stream.txt, raw SSE); every other LLM call is "not recorded".
LLM_HOSTS = {"openrouter.ai", "api.openai.com", "api.anthropic.com", "opencode.ai", "api.deepseek.com", "api.groq.com",
             "api.mistral.ai", "api.x.ai", "api.together.xyz", "api.fireworks.ai", "generativelanguage.googleapis.com"}


def _route_llm(request: httpx.Request) -> httpx.Response | None:
    url = request.url
    if url.host in ("127.0.0.1", "localhost") and url.port == 11434:
        raise httpx.ConnectError("fixture mode: nothing listens on the Ollama port", request=request)
    if url.host == "openrouter.ai" and url.path == "/api/v1/models" and (FIXTURES / "llm_openrouter_models.json").exists():
        # Phase 16: the price list the gateway needs before any call, cut to the five models SETTINGS AI offers (recorded 2026-10-18).
        return httpx.Response(200, content=(FIXTURES / "llm_openrouter_models.json").read_bytes(), headers={"content-type": "application/json"})
    if url.host == "openrouter.ai" and url.path == "/api/v1/chat/completions":
        # Phase 16: a request that offers tools replays the recorded tool turn (call, then the answer once a tool result is in the messages);
        # anything else replays the plain stream. The recordings are real OpenRouter answers about AAPL, labelled RECORDED in the panel.
        body = json.loads(request.content or b"{}")
        if body.get("tools"):
            done = any(m.get("role") == "tool" for m in body.get("messages") or [])
            tool_rec = FIXTURES / ("llm_tool_turn2.txt" if done else "llm_tool_turn1.txt")
            if tool_rec.exists():
                return httpx.Response(200, content=tool_rec.read_bytes(), headers={"content-type": "text/event-stream"})
        rec = FIXTURES / "llm_openrouter_stream.txt"
        if rec.exists():
            return httpx.Response(200, content=rec.read_bytes(), headers={"content-type": "text/event-stream"})
    if url.host in LLM_HOSTS and (url.host, url.path) not in KEY_TESTS:
        return httpx.Response(404, text="not recorded")
    return None

# --- Keyed market data: Twelve Data, Alpha Vantage, Polygon (Massive), Financial Modeling Prep ---
# A key that does not start with "docshape" gets what each service says to a made-up key (real recordings: keytest_*_401, and Alpha Vantage's
# 200-with-a-limit-text). With a "docshape" key: Twelve Data and Alpha Vantage replay REAL recordings made with their public demo keys
# (AAPL on Twelve Data, IBM on Alpha Vantage); Polygon and FMP have no public key, so they replay DOC-SHAPED files (NOT A RECORDING inside).
# Anything else is "not recorded".
_TD = {("quote", ""): "twelvedata_real_quote_aapl", ("time_series", "1day"): "twelvedata_real_series_aapl_1day",
       ("time_series", "5min"): "twelvedata_real_series_aapl_5min"}
_AV = {"GLOBAL_QUOTE": "alphavantage_real_quote_ibm", "TIME_SERIES_DAILY": "alphavantage_docshape_daily_ibm", "OVERVIEW": "alphavantage_real_overview_ibm",
       "INCOME_STATEMENT": "alphavantage_real_income_ibm", "BALANCE_SHEET": "alphavantage_real_balance_ibm", "CASH_FLOW": "alphavantage_real_cashflow_ibm"}
_FMP = {"quote": "fmp_docshape_quote_aapl", "historical-price-eod/full": "fmp_docshape_history_aapl", "income-statement": "fmp_docshape_income_aapl",
        "balance-sheet-statement": "fmp_docshape_balance_aapl", "cash-flow-statement": "fmp_docshape_cashflow_aapl", "search-symbol": "fmp_docshape_search_apple",
        "earnings": "fmp_real_earnings_aapl",  # earnings: a REAL recording (scripts/record_nasdaq_replacements.py)
        # profile + dividends: REAL recordings of AAPL (scripts/record_fmp_research.py); other symbols fall to `missing` below
        "profile": "fmp_real_profile_AAPL", "dividends": "fmp_real_dividends_AAPL"}
# MOV's three lists: REAL recordings (scripts/record_fmp_movers.py), no symbol parameter
_FMP_MOVERS = {"biggest-gainers": "fmp_real_movers_gainers", "biggest-losers": "fmp_real_movers_losers",
               "most-actives": "fmp_real_movers_active"}
_KEYED_MARKET_HOSTS = ("api.twelvedata.com", "www.alphavantage.co", "api.massive.com", "financialmodelingprep.com")


def _route_keyedmarket(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if host not in _KEYED_MARKET_HOSTS:
        return None
    missing = httpx.Response(404, json={"message": "not recorded"})
    if host == "api.twelvedata.com":
        if not request.headers.get("authorization", "").removeprefix("apikey ").startswith(_DOCSHAPE_KEY):
            return _load("keytest_twelvedata_401")
        endpoint = p.strip("/")
        if endpoint == "symbol_search":
            return _load("twelvedata_real_search_aapl") if q.get("symbol", "").upper() == "AAPL" else missing
        name = _TD.get((endpoint, q.get("interval", "") if endpoint == "time_series" else ""))
        return _load(name) if name and q.get("symbol") == "AAPL" else missing
    if host == "www.alphavantage.co":
        if not q.get("apikey", "").startswith(_DOCSHAPE_KEY):
            return _load("keytest_alphavantage_bad_key")
        fn = q.get("function", "")
        if q.get("symbol") != "IBM":
            return missing
        if fn == "TIME_SERIES_INTRADAY":
            return _load("alphavantage_real_intraday_ibm") if q.get("interval") == "5min" else missing
        return _load(_AV[fn]) if fn in _AV else missing
    if host == "api.massive.com":
        if not request.headers.get("authorization", "").removeprefix("Bearer ").startswith(_DOCSHAPE_KEY):
            return _load("keytest_polygon_401")
        if p == "/v2/aggs/ticker/AAPL/prev":
            return _load("polygon_docshape_prev_aapl")
        if p.startswith("/v2/aggs/ticker/AAPL/range/1/day/"):
            return _load("polygon_docshape_aggs_aapl_1d")
        if p.startswith("/v2/aggs/ticker/AAPL/range/5/minute/"):
            return _load("polygon_docshape_aggs_aapl_5m")
        if p == "/v3/reference/tickers" and q.get("search", "").lower() == "apple":
            return _load("polygon_docshape_tickers_search_apple")
        return missing
    if not q.get("apikey", "").startswith(_DOCSHAPE_KEY):
        return _load("keytest_fmp_401")
    if (movers := _FMP_MOVERS.get(p.removeprefix("/stable/"))) is not None:
        return _load(movers)
    name = _FMP.get(p.removeprefix("/stable/"))
    if name and q.get("period") == "quarter":
        return _load("fmp_docshape_402_premium")  # a free key is refused the quarterly view
    ok = q.get("symbol") == "AAPL" or q.get("query", "").lower() == "apple"
    return _load(name) if name and ok else missing


# --- Phase 12: BT (10-year daily bars, recorded 2026-10-19 by scripts/record_phase12.py) ---
ROUTES.update({
    ("/v8/finance/chart/AAPL", "10y", "1d"): "yahoo_chart_aapl_10y_1d",
    ("/v8/finance/chart/SPY", "10y", "1d"): "yahoo_chart_spy_10y_1d",
    ("/v8/finance/chart/RELIANCE.NS", "10y", "1d"): "yahoo_chart_reliance_10y_1d",
    ("/v8/finance/chart/^NSEI", "10y", "1d"): "yahoo_chart_nsei_10y_1d",
})

# --- Phase 13: research (recorded 2026-10-18 by scripts/record_phase13.py) ---
# Yahoo quoteSummary answers are matched on the exact module list a provider method asks for; the profile call
# ("assetProfile,summaryDetail,...") never matches. yahoo_summary_aapl_ratings is trimmed to the newest 40 rating changes.
YAHOO_RESEARCH = {
    ("AAPL", "earningsTrend,earningsHistory"): "yahoo_summary_aapl_estimates",
    ("AAPL", "recommendationTrend,upgradeDowngradeHistory,financialData"): "yahoo_summary_aapl_ratings",
    ("AAPL", "assetProfile"): "yahoo_summary_aapl_profile",
    ("AAPL", "defaultKeyStatistics,summaryDetail"): "yahoo_summary_aapl_keystats",
    ("SPY", "topHoldings,fundProfile,quoteType"): "yahoo_summary_spy_fund",
}
_YAHOO_RESEARCH_MODULES = {m for _, m in YAHOO_RESEARCH}


def _route_phase13(request: httpx.Request) -> httpx.Response | None:
    p, q = request.url.path, request.url.params
    if p.startswith("/v10/finance/quoteSummary/") and q.get("modules") in _YAHOO_RESEARCH_MODULES:
        name = YAHOO_RESEARCH.get((p.rsplit("/", 1)[1], q.get("modules", "")))
        if name:
            return _load(name)
        return httpx.Response(404, json={"quoteSummary": {"result": None, "error": {"code": "Not Found"}}})
    if request.url.host == "api.nasdaq.com":
        quote = {"/api/quote/AAPL/dividends": "nasdaq_dividends_aapl", "/api/quote/AAPL/short-interest": "nasdaq_shortinterest_aapl",
                 "/api/company/AAPL/earnings-surprise": "nasdaq_earnings_surprise_aapl"}
        if p in quote:
            return _load(quote[p])
        if p == "/api/ipo/calendar":
            name = f"nasdaq_ipo_{q.get('date')}"
            return _load(name) if (FIXTURES / f"{name}.json").exists() else httpx.Response(200, json={"data": None, "status": {"rCode": 400}})
    if request.url.host == "www.sec.gov":
        # Archives: N-PORT primary_doc (SPY trust) and 13F information tables (Berkshire), looked up by accession
        parts = p.split("/")
        if p == "/files/company_tickers_mf.json":
            return _load("sec_company_tickers_mf")
        if p.startswith("/Archives/edgar/data/") and len(parts) > 6:
            acc, doc = parts[5], parts[6]
            dashed = f"{acc[:10]}-{acc[10:12]}-{acc[12:]}" if len(acc) == 18 else ""
            hits = sorted(FIXTURES.glob(f"sec_nport_*_{dashed}.json")) if dashed else []
            if doc == "primary_doc.xml" and hits:
                return _load(hits[0].stem)
            if doc == "index.json" and (FIXTURES / f"sec_index_{dashed}.json").exists():
                return _load(f"sec_index_{dashed}")
            for name in ((f"sec_13f_primary_{dashed}",) if doc == "primary_doc.xml" else (f"sec_13f_{dashed}",)):
                if dashed and (FIXTURES / f"{name}.json").exists():
                    return _load(name)
    if request.url.host == "cdn.finra.org" and p.startswith("/equity/regsho/daily/CNMSshvol"):
        name = "finra_shvol_" + p.rsplit("CNMSshvol", 1)[1].removesuffix(".txt")
        return _load(name) if (FIXTURES / f"{name}.json").exists() else httpx.Response(404, text="not recorded")
    if p.startswith("/v8/finance/chart/") and q.get("events") == "div,splits":
        return _load("yahoo_chart_aapl_events") if p.endswith("/AAPL") else _load("yahoo_chart_404")
    return None


# --- Phase 13 step 6: keyed sources (doc-shaped fixtures, labelled in each file; only AAPL and the market feed) ---
# A request without the key header is answered 401 like the real services do.
KEYED_ROUTES = {
    ("finnhub.io", "/api/v1/company-news", "AAPL"): "finnhub_company_news_aapl",
    ("finnhub.io", "/api/v1/news", None): "finnhub_news_general",
    ("finnhub.io", "/api/v1/stock/recommendation", "AAPL"): "finnhub_recommendation_aapl",
    ("finnhub.io", "/api/v1/stock/earnings", "AAPL"): "finnhub_earnings_aapl",
    ("data.alpaca.markets", "/v1beta1/news", "AAPL"): "alpaca_news_aapl",
    ("data.alpaca.markets", "/v1beta1/news", None): "alpaca_news_all",
}


# Nasdaq replacements (2026-11-26): REAL Finnhub recordings by scripts/record_nasdaq_replacements.py, keyed on (from, to).
FINNHUB_CALENDARS = {
    "/api/v1/calendar/earnings": {("2026-11-24", "2026-11-24"): "finnhub_earnings_calendar_2026-11-24"},
    "/api/v1/calendar/ipo": {("2026-11-01", "2026-11-30"): "finnhub_ipo_calendar_2026-11"},
}


def _route_keyed(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if (host == "finnhub.io" and p != "/api/v1/quote") or host == "data.alpaca.markets":
        authed = request.headers.get("x-finnhub-token") if host == "finnhub.io" else request.headers.get("apca-api-key-id")
        if not authed:
            return httpx.Response(401, json={"error": "Invalid API key"})
        if p in FINNHUB_CALENDARS:  # earnings / IPO calendars: only the recorded window answers
            name = FINNHUB_CALENDARS[p].get((q.get("from"), q.get("to")))
            return _load(name) if name else httpx.Response(404, json={"error": "not recorded"})
        name = KEYED_ROUTES.get((host, p, q.get("symbol") or q.get("symbols")))
        if name:
            return _load(name)
        return httpx.Response(200, json=[] if host == "finnhub.io" else {"news": [], "next_page_token": None})
    return None

# --- Phase 14: options, rates, futures (recorded 2026-10-18 by scripts/record_phase14.py) ---
# yahoo_options_aapl_<expiry epoch>: the eight expiries pick_expiries chooses, strikes trimmed to 65%..135% of spot. Any other symbol
# or expiry is a 404 (never invented). Tradier fixtures are DOC-SHAPED (marked in each file): no sandbox token was available.
OPTION_NEAREST = "1792368000"


def _route_phase14(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if p.startswith("/v7/finance/options/"):
        name = f"yahoo_options_aapl_{q.get('date') or OPTION_NEAREST}"
        if p.endswith("/AAPL") and (FIXTURES / f"{name}.json").exists():
            return _load(name)
        return httpx.Response(404, json={"optionChain": {"result": None, "error": {"code": "Not Found"}}})
    if host == "sandbox.tradier.com":
        if not request.headers.get("authorization", "").startswith("Bearer ") or len(request.headers["authorization"]) < 12:
            return httpx.Response(401, json={"fault": {"faultstring": "Invalid Access Token"}})
        if p == "/v1/markets/options/expirations" and q.get("symbol") == "AAPL":
            return _load("tradier_expirations_aapl")
        if p == "/v1/markets/options/chains" and q.get("symbol") == "AAPL" and q.get("expiration") == "2026-12-18":
            return _load("tradier_chain_aapl_2026-12-18")
        if p == "/v1/markets/quotes" and q.get("symbols") == "AAPL":
            return _load("tradier_quote_aapl")
        return httpx.Response(404, text="not recorded")
    return None


# --- Phase 14 step 5: Deribit (BTC only; four expiries kept in deribit_book_btc, any other currency is a 400 like the real API) ---


def _route_deribit(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if host == "www.deribit.com":
        if p.endswith("/get_book_summary_by_currency") and q.get("currency") == "BTC":
            return _load("deribit_book_btc")
        if p.endswith("/get_index_price") and q.get("index_name") == "btc_usd":
            return _load("deribit_index_btc")
        return httpx.Response(400, json={"error": {"message": "Invalid params", "code": -32602}})
    return None


# --- Phase 14 step 6: rates views (ECB, BoE, BoC, MoF, TreasuryDirect; FRED OAS goes through the fred_csv_<ID> route above) ---


def _route_rates(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if host == "data-api.ecb.europa.eu":
        return _load("ecb_yc_spot") if p.startswith("/service/data/YC/") and "SR_10Y" in p else httpx.Response(404, text="not recorded")
    if host == "www.bankofengland.co.uk":
        ok = p.endswith("/_iadb-fromshowcolumns.asp") and q.get("SeriesCodes") == "IUDSNPY,IUDMNPY,IUDLNPY"
        return _load("boe_par_yields") if ok else httpx.Response(404, text="not recorded")
    if host == "www.bankofcanada.ca":
        return _load("boc_yields") if p.endswith("/observations/group/bond_yields_benchmark/json") else httpx.Response(404, text="not recorded")
    if host == "www.mof.go.jp":
        return _load("mof_jgb") if p.endswith("/jgbcme_all.csv") else httpx.Response(404, text="not recorded")
    if host == "www.treasurydirect.gov":
        if p.endswith("/securities/auctioned"):
            return _load("treasurydirect_auctioned")
        if p.endswith("/securities/upcoming"):
            return _load("treasurydirect_upcoming")
        return httpx.Response(404, text="not recorded")
    return None


# --- Phase 14 step 7: futures contracts (CT, WIRP), CFTC COT, FOMC calendar ---
# yahoo_chart_fut_<symbol>: one recorded v8/chart per contract (a contract that was not recorded is a 404, like Yahoo's). cftc_legacy_<tag>:
# four markets by contract code. cftc_markets answers the distinct-name query. fomc_calendar: the recorded federalreserve.gov page.
_COT_TAGS = {"13874A": "es", "067651": "cl", "088691": "gc", "043602": "zn"}


def _route_futures(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if p.startswith("/v8/finance/chart/") and (FIXTURES / f"yahoo_chart_fut_{p.rsplit('/', 1)[-1].replace('.', '_')}.json").exists():
        return _load(f"yahoo_chart_fut_{p.rsplit('/', 1)[-1].replace('.', '_')}")
    if host == "publicreporting.cftc.gov":
        if q.get("$group"):
            return _load("cftc_markets")
        code = next((c for c in _COT_TAGS if f"'{c}'" in q.get("$where", "")), None)
        return _load(f"cftc_legacy_{_COT_TAGS[code]}") if code else httpx.Response(200, json=[])
    if host == "www.federalreserve.gov" and p.endswith("/fomccalendars.htm"):
        return _load("fomc_calendar")
    return None


# --- Phase 15 step 3: 20y daily charts (RISK stress windows) and the SPDR sector ETFs (PORT ATTR) ---
# Exact recordings first (the routes above win). A shorter DAILY range of a symbol that has a longer recorded daily chart is sliced
# from it, newest bar backwards: so 1y/2y/3y/5y answer for SPY, AAPL (20y) and the 11 SPDR ETFs (3y).
ROUTES.update({
    ("/v8/finance/chart/SPY", "20y", "1d"): "yahoo_chart_spy_20y_1d",
    ("/v8/finance/chart/AAPL", "20y", "1d"): "yahoo_chart_aapl_20y_1d",
    **{(f"/v8/finance/chart/{e.upper()}", "3y", "1d"): f"yahoo_chart_{e}_3y_1d"
       for e in ("xlk", "xlf", "xlv", "xly", "xlp", "xle", "xli", "xlb", "xlu", "xlre", "xlc")},
})
_SLICE_DAYS = {"1y": 366, "2y": 731, "3y": 1096, "5y": 1827, "10y": 3653}


def _sliced_chart(path: str, rng: str) -> httpx.Response | None:
    days = _SLICE_DAYS[rng]
    for longer in ("20y", "10y", "5y", "3y"):
        if _SLICE_DAYS.get(longer, 7305) <= days:
            continue
        name = ROUTES.get((path, longer, "1d"))
        if name is None:
            continue
        rec = json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))
        res = rec["body"]["chart"]["result"][0]
        ts = res["timestamp"]
        cut = ts[-1] - days * 86400
        keep = [i for i, t in enumerate(ts) if t >= cut]
        res["timestamp"] = [ts[i] for i in keep]
        for block in res["indicators"].values():
            for series in block:
                for k, v in series.items():
                    series[k] = [v[i] for i in keep]
        res.setdefault("meta", {})["range"] = rng
        return httpx.Response(rec["status"], json=rec["body"])
    return None


def _route_slice(request: httpx.Request) -> httpx.Response | None:
    p, q = request.url.path, request.url.params
    wanted = (p, q.get("range"), "1d")
    if p.startswith("/v8/finance/chart/") and q.get("interval") == "1d" and q.get("range") in _SLICE_DAYS and not q.get("events")             and wanted not in ROUTES:
        sliced = _sliced_chart(p, q["range"])
        if sliced is not None:
            return sliced
    return None


# --- Phase 15 step 4: Ken French daily factor zips (FACT), recorded as base64 ---
_KEN_FRENCH = {"F-F_Research_Data_5_Factors_2x3_daily_CSV.zip": "kenfrench_ff5_daily", "F-F_Momentum_Factor_daily_CSV.zip": "kenfrench_mom_daily"}


def _route_kenfrench(request: httpx.Request) -> httpx.Response | None:
    if request.url.host == "mba.tuck.dartmouth.edu":
        name = _KEN_FRENCH.get(request.url.path.rsplit("/", 1)[-1])
        return _load(name) if name else httpx.Response(404, text="not recorded")
    return None


# --- Phase 15 steps 6-7: Zerodha Kite Connect (READ-ONLY). Fixtures are DOC-SHAPED, labelled NOT A RECORDING in each file. ---
# POST /session/token answers only for the test trio below (checksum = sha256(api_key + request_token + api_secret)), else 403
# InputException. With env OPENTERM_KITE_EXPIRED=1 every authenticated call answers the TokenException fixture with 403.
KITE_KEY, KITE_SECRET, KITE_REQUEST_TOKEN = "docshape_api_key", "docshape_secret", "docshape_request_token"
KITE_HISTORICAL = {"738561": "kite_historical_reliance_day_docshape", "9000001": "kite_historical_nifty_fut_day_oi_docshape"}


def _kite_json(name: str, status: int | None = None) -> httpx.Response:
    rec = json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))
    code = status or rec["status"]
    if "text" in rec:
        return httpx.Response(code, text=rec["text"], headers={"content-type": rec.get("content_type", "text/csv")})
    return httpx.Response(code, json=rec["body"])


def _kite_error(status: int, error_type: str, message: str) -> httpx.Response:
    return httpx.Response(status, json={"status": "error", "message": message, "data": None, "error_type": error_type})


def _route_kite(request: httpx.Request) -> httpx.Response | None:
    if request.url.host != "api.kite.trade":
        return None
    import hashlib
    from urllib.parse import parse_qs

    p, q = request.url.path, request.url.params
    if request.method == "POST" and p == "/session/token":
        form = {k: v[0] for k, v in parse_qs(request.content.decode("utf-8")).items()}
        want = hashlib.sha256((form.get("api_key", "") + form.get("request_token", "") + KITE_SECRET).encode()).hexdigest()
        if form.get("api_key") == KITE_KEY and form.get("request_token") == KITE_REQUEST_TOKEN and form.get("checksum") == want:
            return _kite_json("kite_session_token_docshape")
        return _kite_error(403, "InputException", "Invalid `checksum` or `request_token`.")
    if os.environ.get("OPENTERM_KITE_EXPIRED") == "1" or not request.headers.get("authorization", "").startswith("token "):
        return _kite_json("kite_error_token_real", 403)  # REAL TokenException answer (recorded 2026-11-05), same body the docs show
    if request.method != "GET":
        return httpx.Response(405, text="not recorded")
    if p == "/instruments":
        return _kite_json("kite_instruments_docshape")
    if p == "/quote":
        data = json.loads((FIXTURES / "kite_quote_nifty_docshape.json").read_text(encoding="utf-8"))["body"]["data"]
        # REAL recording (2026-11-05) of RELIANCE and SENSEX fills in keys the doc-shaped chain file lacks. NIFTY 50 stays doc-shaped
        # (25000.0) because the option-chain tests are built on that spot price.
        data = json.loads((FIXTURES / "kite_quote_reliance_nifty_sensex_real.json").read_text(encoding="utf-8"))["body"]["data"] | data
        return httpx.Response(200, json={"status": "success", "data": {k: data[k] for k in q.get_list("i") if k in data}})
    if p.startswith("/instruments/historical/"):
        token = p.split("/")[3] if len(p.split("/")) > 3 else ""
        if token == "738561" and p.endswith("/5minute"):
            return _kite_json("kite_historical_reliance_5m_real")  # REAL recording, 3 days of RELIANCE 5 minute bars
        return _kite_json(KITE_HISTORICAL[token]) if token in KITE_HISTORICAL else _kite_error(400, "InputException", "Invalid instrument token.")
    return httpx.Response(404, text="not recorded")


# --- Phase 19 step 4: OpenFIGI mapping (openfigi_mapping.json = real answers per identifier; anything else is not recorded, never invented) ---


def _route_phase19(request: httpx.Request) -> httpx.Response | None:
    if request.url.host == "api.openfigi.com" and request.url.path == "/v3/mapping" and request.method == "POST":
        table = json.loads((FIXTURES / "openfigi_mapping.json").read_text(encoding="utf-8"))["body"]
        jobs = json.loads(request.content)
        answers = [table.get(f"{j.get('idType')}:{j.get('idValue')}") for j in jobs]
        if any(a is None for a in answers):
            return httpx.Response(404, text="not recorded")
        return httpx.Response(200, json=answers)
    return None


# --- Phase 19 step 5: World Bank, DBnomics, Nager.Date, policy rates (recordings from scripts/record_phase19.py 5) ---
_WB_WECO = {"NY.GDP.MKTP.KD.ZG": "gdp_growth", "FP.CPI.TOTL.ZG": "inflation", "SL.UEM.TOTL.ZS": "unemployment",
            "GC.DOD.TOTL.GD.ZS": "debt_gdp", "BN.CAB.XOKA.GD.ZS": "current_account"}


def _route_phase19b(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if host == "api.worldbank.org":
        parts = p.strip("/").split("/")  # v2/country/<codes>[/indicator/<code>]
        if len(parts) == 3:
            return _load("worldbank_countries_g20") if ";" in parts[2] else httpx.Response(404, text="not recorded")
        if len(parts) == 5 and ";" in parts[2] and q.get("mrnev") and parts[4] in _WB_WECO:
            return _load("worldbank_g20_" + _WB_WECO[parts[4]])
        if len(parts) == 5 and parts[2] == "USA" and parts[4] == "NY.GDP.MKTP.KD.ZG":
            return _load("worldbank_usa_gdp_growth")
        if len(parts) == 5 and parts[2] == "USA" and parts[4] == "NY.GDP.PCAP.CD":
            return _load("worldbank_usa_gdppc")
        if len(parts) == 5 and parts[3] == "indicator":  # World Bank answers an unknown pairing with an error message list
            return httpx.Response(200, json=[{"message": [{"id": "175", "key": "Invalid format", "value": "not recorded (fixture)"}]}])
        return httpx.Response(404, text="not recorded")
    if host == "api.db.nomics.world":
        return _load("dbnomics_imf_weo_usa_ngdp_rpch") if p.endswith("/IMF/WEO:latest/USA.NGDP_RPCH") else httpx.Response(404, text="not recorded")
    if host == "date.nager.at":
        cc = p.rsplit("/", 1)[-1].lower()
        year = p.rsplit("/", 2)[-2]
        if year == "2026" and cc in ("gb", "jp", "hk"):
            return _load(f"nager_{cc}_2026")
        return httpx.Response(204) if cc == "in" else httpx.Response(404, text="not recorded")
    if host == "data-api.ecb.europa.eu" and "MRR_FR" in p:
        return _load("ecb_policy_rate_mrr")
    if host == "www.bankofcanada.ca" and p.endswith("/observations/V39079/json"):
        return _load("boc_policy_rate")
    if host == "www.bankofengland.co.uk" and q.get("SeriesCodes") == "IUDBEDR":
        return _load("boe_bank_rate")
    return None


# --- Phase 19 step 6: Open-Meteo, NWS alerts (recordings from scripts/record_phase19.py 6; FRED energy CSVs go through the fred_csv_<ID> route) ---
_NWS_POINTS = {(29.76, -95.37): "nws_alerts_houston", (34.1471, -98.5971): "nws_alerts_point"}  # matched within 0.01 degrees


def _route_phase19c(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if host == "api.open-meteo.com" and p == "/v1/forecast":
        lat = q.get("latitude", "")
        if "," in lat:
            return _load("openmeteo_forecast_basket")
        return _load("openmeteo_forecast_houston") if lat.startswith("29.76") else httpx.Response(404, text="not recorded")
    if host == "geocoding-api.open-meteo.com":
        name = q.get("name", "").strip().lower()
        return _load({"houston": "openmeteo_geocode_houston", "zzqqxxvv": "openmeteo_geocode_nowhere"}[name]) if name in ("houston", "zzqqxxvv") else httpx.Response(404, text="not recorded")
    if host == "api.weather.gov" and p == "/alerts/active":
        try:
            lat, lon = (float(x) for x in q.get("point", "").split(","))
        except ValueError:
            return httpx.Response(404, text="not recorded")
        name = next((n for (a, b), n in _NWS_POINTS.items() if abs(a - lat) < 0.01 and abs(b - lon) < 0.01), None)
        return _load(name) if name else httpx.Response(404, text="not recorded")
    return None


# --- Phase 19 step 8: Polymarket and Kalshi (recordings from scripts/record_phase19.py 8; one market and its history each, anything else is not recorded) ---
_POLY_ID, _POLY_TOKEN_OF = "665374", "polymarket_market_665374"
_KALSHI_TICKER = "KXOAIANTH-40-ANTH"


def _route_phase19e(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if host == "gamma-api.polymarket.com":
        if p == "/markets":
            return _load("polymarket_markets_closed" if q.get("closed") == "true" else "polymarket_markets")
        if p == f"/markets/{_POLY_ID}":
            return _load(_POLY_TOKEN_OF)
        return httpx.Response(404, text="not recorded")
    if host == "clob.polymarket.com" and p == "/prices-history":
        token = json.loads(json.loads((FIXTURES / f"{_POLY_TOKEN_OF}.json").read_text(encoding="utf-8"))["body"]["clobTokenIds"])[0]
        return _load("polymarket_prices_history") if q.get("market") == token else httpx.Response(404, text="not recorded")
    if host == "api.elections.kalshi.com":
        if p == "/trade-api/v2/markets":
            return _load("kalshi_markets")
        if p == f"/trade-api/v2/markets/{_KALSHI_TICKER}":
            return _load(f"kalshi_market_{_KALSHI_TICKER}")
        if p == f"/trade-api/v2/series/KXOAIANTH/markets/{_KALSHI_TICKER}/candlesticks":
            return _load("kalshi_candlesticks")
        return httpx.Response(404, text="not recorded")
    return None


# --- Phase 19 step 9: NSE bhavcopy day files and AMFI NAVAll.txt (recordings from scripts/record_phase19.py 9). A day with no recording answers
# the recorded 404 (so it reads as a holiday: fixture mode never invents a day file). NAVAll.txt answers 302 first, as the real host does. ---


def _route_phase19f(request: httpx.Request) -> httpx.Response | None:
    host, p = request.url.host, request.url.path
    if host == "nsearchives.nseindia.com":
        stem = p.rsplit("/", 1)[-1]  # BhavCopy_NSE_CM_0_0_0_<YYYYMMDD>_F_0000.csv.zip
        ymd = stem[len("BhavCopy_NSE_CM_0_0_0_"):][:8] if stem.startswith("BhavCopy_NSE_CM_0_0_0_") else ""
        return _load(f"nse_bhavcopy_{ymd}") if ymd.isdigit() and (FIXTURES / f"nse_bhavcopy_{ymd}.json").exists() else _load("nse_bhavcopy_404")
    if host == "www.amfiindia.com" and p == "/spages/NAVAll.txt":
        return httpx.Response(302, headers={"location": "https://portal.amfiindia.com/spages/NAVAll.txt"}, text="Object moved")
    if host == "portal.amfiindia.com" and p == "/spages/NAVAll.txt":
        return _load("amfi_navall")
    if host == "portal.amfiindia.com" and p == "/DownloadNAVHistoryReport_Po.aspx":
        name = f"amfi_history_{datetime.strptime(request.url.params['frmdt'], '%d-%b-%Y'):%Y%m%d}"
        return _load(name) if (FIXTURES / f"{name}.json").exists() else httpx.Response(200, text="")  # a day without prices is an empty file
    return None


# --- Phase 19 step 7: Binance depth / premium / funding info, OKX v5 public, DefiLlama stablecoins + yields (recordings from scripts/record_phase19.py 7).
# BTCUSDT / BTC-USDT only; OKX single-instrument answers are the matching row of the recorded all-instrument answer. `fapi/v1/fundingRate` keeps its Phase 12 route. ---
_BINANCE_19H = {("/api/v3/depth", "BTCUSDT"): "binance_depth_btcusdt", ("/fapi/v1/premiumIndex", "BTCUSDT"): "binance_premium_btcusdt",
                ("/fapi/v1/premiumIndex", ""): "binance_premium_all", ("/fapi/v1/fundingInfo", ""): "binance_funding_info"}
_OKX_ALL = {"/api/v5/public/funding-rate": "okx_funding_any", "/api/v5/public/mark-price": "okx_mark_swap", "/api/v5/market/index-tickers": "okx_index_usdt"}
_OKX_NONE = {"code": "51001", "msg": "Instrument ID does not exist (not recorded)", "data": []}


def _okx_rows(name: str, inst: str) -> httpx.Response:
    body = json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))["body"]
    rows = [x for x in body["data"] if x.get("instId") == inst]
    return httpx.Response(200, json={**body, "data": rows}) if rows else httpx.Response(200, json=_OKX_NONE)


def _route_phase19h(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if host in ("api.binance.com", "fapi.binance.com") and p in ("/api/v3/depth", "/fapi/v1/premiumIndex", "/fapi/v1/fundingInfo"):
        name = _BINANCE_19H.get((p, q.get("symbol", "")))
        return _load(name) if name else httpx.Response(400, json={"code": -1121, "msg": "Invalid symbol."})
    if host == "www.okx.com":
        if p == "/api/v5/market/books":
            return _load("okx_books_btcusdt") if q.get("instId") == "BTC-USDT" else httpx.Response(200, json=_OKX_NONE)
        if p in _OKX_ALL:
            inst = q.get("instId", "")
            if p == "/api/v5/public/funding-rate" and inst == "ANY" or p != "/api/v5/public/funding-rate" and not inst:
                return _load(_OKX_ALL[p])
            return _okx_rows(_OKX_ALL[p], inst)
        if p == "/api/v5/public/funding-rate-history":
            return _load("okx_funding_history_btc") if q.get("instId") == "BTC-USDT-SWAP" else httpx.Response(200, json=_OKX_NONE)
        if p == "/api/v5/public/liquidation-orders":
            return _load("okx_liq_btcusdt") if q.get("uly") == "BTC-USDT" else httpx.Response(200, json=_OKX_NONE)
        if p == "/api/v5/public/instruments":
            return _load("okx_instruments_btcusdt") if q.get("uly") == "BTC-USDT" else httpx.Response(200, json=_OKX_NONE)
        return httpx.Response(404, text="not recorded")
    if host == "stablecoins.llama.fi":
        return _load("llama_stablecoins") if p == "/stablecoins" else httpx.Response(404, text="not recorded")
    if host == "yields.llama.fi":
        return _load("llama_yields") if p == "/pools" else httpx.Response(404, text="not recorded")
    if host == "api.llama.fi" and p.startswith("/emissions"):
        return _load("llama_emissions_probe")
    return None


# --- SHIP: IMF PortWatch chokepoints (recorded 2026-11-05 from the real ArcGIS layer; where= is ignored, one page of 868 rows) ---


def _route_portwatch(request: httpx.Request) -> httpx.Response | None:
    if request.url.host == "services9.arcgis.com" and request.url.path.endswith("/Daily_Chokepoints_Data/FeatureServer/0/query"):
        q = request.url.params
        if q.get("resultOffset", "0") != "0":
            return httpx.Response(200, json={"features": []})  # the recording fits in one page
        if q.get("where", "").startswith("portid="):
            return _load("portwatch_probe")
        return _load("portwatch_chokepoints_daily")
    return None


# --- Trade + US macro family (UN Comtrade, BLS, BEA, Census): doc-shaped, EXCEPT the BEA data tables and the Comtrade India-USA answer, which are
# real recordings made with the owner's keys on 2026-11-05 (`bea_real_*`, `comtrade_real_*`). ---
# Every file is marked `doc_shaped` and its numbers are invented. A request without a key gets the 401 (or in-body error) the real
# service gives; the key value "invalid-fixture-key" gets the "wrong key" answer. Unrecorded combinations are 404 / 204 / empty.
_BAD_KEY = "invalid-fixture-key"


def _route_tradeus(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if host == "comtradeapi.un.org":
        key = request.headers.get("ocp-apim-subscription-key", "")
        if not key or key == _BAD_KEY:
            return httpx.Response(401, json={"statusCode": 401, "message": "Access denied due to invalid subscription key (fixture text)."})
        if q.get("maxrecords"):  # the APIKEYS key test (1 record): any data proves the key
            return _load("comtrade_docshape_usa_chn_total")
        ok = q.get("reporterCode") == "842" and q.get("partnerCode") == "156" and q.get("cmdCode") == "TOTAL"
        return _load("comtrade_docshape_usa_chn_total" if ok else "comtrade_docshape_empty")
    if host == "api.bls.gov":
        try:
            body = json.loads(request.content or b"{}")
        except ValueError:
            return httpx.Response(400, text="bad json")
        key = body.get("registrationkey", "")
        if not key or key == _BAD_KEY:
            return _load("bls_docshape_bad_key")
        rec = json.loads((FIXTURES / "bls_docshape_series.json").read_text(encoding="utf-8"))
        wanted = set(body.get("seriesid", []))
        rec["body"]["Results"]["series"] = [s for s in rec["body"]["Results"]["series"] if s["seriesID"] in wanted]
        return httpx.Response(200, json=rec["body"])
    if host == "apps.bea.gov" and p == "/api/data":
        if not q.get("UserID") or q.get("UserID") == _BAD_KEY:
            return _load("bea_docshape_bad_userid")
        if q.get("method", "").upper() == "GETDATASETLIST":
            return _load("bea_docshape_datasetlist")
        ds, table, ind = q.get("datasetname"), q.get("TableName"), q.get("Indicator")
        if ds == "NIPA" and table in ("T10101", "T10105"):
            return _load(f"bea_real_nipa_{table}")  # REAL recordings (2026-11-05), filtered rows
        if ds == "ITA" and ind in ("BalGds", "BalServ", "BalCurrAcct"):
            return _load(f"bea_real_ita_{ind}")
        if ds == "GDPbyIndustry":
            return _load("bea_real_gdpbyindustry")
        return httpx.Response(200, json={"BEAAPI": {"Results": {"Data": []}}})
    if host == "api.census.gov" and p.startswith("/data/timeseries/"):
        if not q.get("key") or q.get("key") == _BAD_KEY:
            return httpx.Response(401, text="Invalid Key (fixture text)")
        if p.endswith("/eits/marts"):
            rec = json.loads((FIXTURES / "census_docshape_marts.json").read_text(encoding="utf-8"))
            wanted = set((q.get("category_code") or "").split(","))
            head, rows = rec["body"][0], rec["body"][1:]
            i = head.index("category_code")
            return httpx.Response(200, json=[head, *[r for r in rows if not wanted or r[i] in wanted]])
        for flow, col in (("exports", "E_COMMODITY"), ("imports", "I_COMMODITY")):
            if p.endswith(f"/intltrade/{flow}/hs"):
                if q.get(col) == "85" and q.get("CTY_CODE") == "5700":
                    return _load(f"census_docshape_{flow}_hs85_china")
                return httpx.Response(204)
        return httpx.Response(404, text="not recorded")
    return None


# --- Frankfurter (real recording), Companies House, Marketaux, Etherscan (doc-shaped, marked in each file) ---
# Fixture mode accepts only keys that start with "docshape" for the three keyed hosts and answers every other key with that service's
# invalid-key answer (Etherscan's is a real recording, Marketaux's status is real, Companies House's is a placeholder).
_DOCSHAPE_KEY = "docshape"
_ETHERSCAN = {("account", "balance"): "etherscan_balance_docshape", ("account", "txlist"): "etherscan_txlist_docshape",
              ("gastracker", "gasoracle"): "etherscan_gasoracle_docshape"}
_CH_PATHS = {"/search/companies": "companies_house_search_docshape", "/company/09999999": "companies_house_profile_docshape",
             "/company/09999999/officers": "companies_house_officers_docshape", "/company/09999999/filing-history": "companies_house_filings_docshape"}


def _ch_user(request: httpx.Request) -> str:
    """The user-name half of a basic-auth header (Companies House: the API key), or '' when absent or malformed."""
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "basic":
        return ""
    try:
        return base64.b64decode(token).decode("utf-8").partition(":")[0]
    except ValueError:
        return ""


def _route_freesrc(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if host == "api.frankfurter.dev":
        if p == "/v2/rates" and q.get("base") == "EUR" and q.get("providers") == "ecb":
            wanted = set((q.get("quotes") or "").split(","))
            rows = [r for r in json.loads((FIXTURES / "frankfurter_rates_eur_usd_inr.json").read_text(encoding="utf-8"))["body"] if r["quote"] in wanted]
            if rows:
                return httpx.Response(200, json=rows)
        return httpx.Response(404, json={"status": 404, "message": "not recorded"})
    if host == "api.etherscan.io":
        if not q.get("apikey", "").startswith(_DOCSHAPE_KEY):
            return _load("keytest_etherscan_invalid")
        if q.get("chainid") == "8453":  # Base: a REAL recording of what a free key gets for a chain outside its plan (also OP and BSC live)
            return _load("etherscan_real_chain_not_on_free_plan")
        name = _ETHERSCAN.get((q.get("module"), q.get("action")))
        return _load(name) if name else httpx.Response(404, text="not recorded")
    if host == "api.marketaux.com":
        if not q.get("api_token", "").startswith(_DOCSHAPE_KEY):
            return _load("keytest_marketaux_401")
        name = "marketaux_news_aapl_docshape" if q.get("symbols") == "AAPL" else "marketaux_news_top_docshape" if not q.get("symbols") else None
        return _load(name) if name else httpx.Response(200, json={"meta": {"found": 0, "returned": 0, "limit": 3, "page": 1}, "data": []})
    if host == "api.company-information.service.gov.uk":
        if not _ch_user(request).startswith(_DOCSHAPE_KEY):
            return _load("keytest_companies_house_401")
        name = _CH_PATHS.get(p)
        return _load(name) if name else httpx.Response(404, json={"errors": [{"type": "ch:service", "error": "company-profile-not-found"}]})
    return None


# --- DBSRCH: DBnomics dataset and series search (REAL recordings from scripts/record_dbsearch.py) ---
# Recorded: datasets for "france inflation" / "OECD unemployment" / a no-match word, and the series of BDF/ICP and OECD/DSD_TAXBEN_NRR@DF_NRR
# (first page only). Every other search, other page or other dataset answers 404 "not recorded", like the rest of this file.
_DBS_DATASETS = {"france inflation": "dbnomics_search_france_inflation", "oecd unemployment": "dbnomics_search_oecd_unemployment",
                 "zzqxjw": "dbnomics_search_nomatch"}
_DBS_SERIES = {("BDF", "ICP", "france inflation"): "dbnomics_series_bdf_icp_france_inflation",
               ("OECD", "DSD_TAXBEN_NRR@DF_NRR", "oecd unemployment"): "dbnomics_series_oecd_nrr_oecd_unemployment"}


def _route_dbsearch(request: httpx.Request) -> httpx.Response | None:
    if request.url.host != "api.db.nomics.world":
        return None
    p, q = request.url.path, request.url.params
    if q.get("offset", "0") != "0":
        return httpx.Response(404, text="not recorded")  # only the first page of each search was recorded
    words = (q.get("q") or "").lower()
    if p == "/v22/search":
        name = _DBS_DATASETS.get(words)
        return _load(name) if name else httpx.Response(404, text="not recorded")
    parts = p.split("/")  # ["", "v22", "series", provider, dataset] for a series LIST (a 5th part would be one series: older routes answer)
    if len(parts) == 5 and parts[1:3] == ["v22", "series"]:
        name = _DBS_SERIES.get((parts[3], parts[4], words))
        return _load(name) if name else httpx.Response(404, text="not recorded")
    return None


# --- PORTS: IMF PortWatch daily port activity (recorded 2026-11-05 from the real ArcGIS layers) ---
# Daily_Ports_Data: the max(date) answer, the 25-busiest-ports sum, and the daily rows of those 25 ports (the route filters them by the
# ids and the date in the request, as the real service would). PortWatch_ports_database: only ROTTERDAM and BELGIUM were recorded; any
# other words answer with no ports, which is what a search that matches nothing gets.


def _route_ports(request: httpx.Request) -> httpx.Response | None:
    if request.url.host != "services9.arcgis.com":
        return None
    p, q = request.url.path, request.url.params
    where = q.get("where", "")
    if p.endswith("/Daily_Ports_Data/FeatureServer/0/query"):
        if q.get("outStatistics"):
            kind = json.loads(q["outStatistics"])[0]["statisticType"]
            return _load("portwatch_ports_newest" if kind == "max" else "portwatch_ports_top25")
        if q.get("resultOffset", "0") != "0" or "IN (" not in where:
            return httpx.Response(200, json={"features": []})
        ids = set(where.split("IN (")[1].split(")")[0].replace("'", "").split(","))
        since = where.split("DATE '")[1][:10]  # ISO dates compare correctly as text
        rec = json.loads((FIXTURES / "portwatch_ports_daily_top25.json").read_text(encoding="utf-8"))
        rows = [f for f in rec["body"]["features"] if f["attributes"]["portid"] in ids and f["attributes"]["date"] >= since]
        return httpx.Response(200, json={"features": rows})
    if p.endswith("/PortWatch_ports_database/FeatureServer/0/query"):
        if "'%ROTTERDAM%'" in where:
            return _load("portwatch_ports_db_rotterdam")
        if "'%BELGIUM%'" in where:
            return _load("portwatch_ports_db_belgium")
        return httpx.Response(200, json={"features": []})
    return None


# --- MAP: ports list by ids (the 25 ports of the PORTS fixture), USGS M4.5+ week feed, NASA EONET open events without wildfires (all real recordings, 2026-11-05) ---


def _route_map(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if host == "earthquake.usgs.gov" and p.endswith("/4.5_week.geojson"):
        return _load("usgs_quakes_4_5_week")
    if host == "eonet.gsfc.nasa.gov" and p == "/api/v3/events":
        return _load("eonet_open_no_wildfires")
    if host == "services9.arcgis.com" and p.endswith("/PortWatch_ports_database/FeatureServer/0/query") and "portid IN (" in q.get("where", ""):
        ids = set(q["where"].split("IN (")[1].split(")")[0].replace("'", "").split(","))
        rec = json.loads((FIXTURES / "portwatch_ports_db_top25.json").read_text(encoding="utf-8"))
        return httpx.Response(200, json={"features": [f for f in rec["body"]["features"] if f["attributes"]["portid"] in ids]})
    return None


# --- MF: MFapi.in Indian mutual funds (recorded 2026-11-05 from the real service; see world/mfund.py for the shapes) ---
# /mf/search: the recorded "parag parikh" answer (15 real schemes) filtered by every word of the request, as the real service matches (all words, any
# order, case-insensitive); other words match nothing. /mf/<code>: only scheme 122639 was recorded (its history trimmed to the newest 30 points);
# every other code answers the recorded "unknown scheme" shape (HTTP 200, empty meta, no rows). An empty q is the real service's HTTP 400.


def _route_mf(request: httpx.Request) -> httpx.Response | None:
    if request.url.host != "api.mfapi.in":
        return None
    p = request.url.path
    if p == "/mf/search":
        words = request.url.params.get("q", "").lower().split()
        if not words:
            return httpx.Response(400, json={"status": "ERROR", "message": "q is required"})
        rows = json.loads((FIXTURES / "mfapi_real_search_parag.json").read_text(encoding="utf-8"))["body"]
        return httpx.Response(200, json=[r for r in rows if all(w in r["schemeName"].lower() for w in words)])
    if p == "/mf/122639/latest":  # the liveness probe: the newest row of the recorded fund (the real /latest answers exactly that one row)
        rec = json.loads((FIXTURES / "mfapi_real_fund_122639.json").read_text(encoding="utf-8"))["body"]
        return httpx.Response(200, json={**rec, "data": rec["data"][:1]})
    if p.startswith("/mf/") and p[4:].isdigit():
        return _load("mfapi_real_fund_122639" if p == "/mf/122639" else "mfapi_real_fund_unknown")
    return None


# --- Kraken + Coinbase Exchange (keyless second crypto exchanges; recorded 2026-11-05 from the real public APIs) ---
# Kraken: the USD board Ticker (22 coins), BTC-USD daily (last 400 of 721 rows) and hourly (last 200), BTC-USDT daily (last 200), the BTC-USD and
# BTC-USDT order books (100 levels). Coinbase: BTC-USD daily (298 rows) and hourly (265), BTC-USDT daily, both books cut to 100 levels, and the 24h
# stats of the 21 board products (one file, keyed by product id, each entry a real answer). Any pair or length that was not recorded answers the
# way the real API answers an unknown pair (Kraken: HTTP 200 with an error list; Coinbase: 404), so a test sees "not listed", never fake data.
_KRAKEN_OHLC = {("XBTUSD", "1440"): "kraken_ohlc_xbtusd_1440", ("XBTUSD", "60"): "kraken_ohlc_xbtusd_60", ("XBTUSDT", "1440"): "kraken_ohlc_xbtusdt_1440"}
_KRAKEN_DEPTH = {"XBTUSD": "kraken_depth_xbtusd", "XBTUSDT": "kraken_depth_xbtusdt"}
_COINBASE_CANDLES = {("BTC-USD", "86400"): "coinbase_candles_btcusd_86400", ("BTC-USD", "3600"): "coinbase_candles_btcusd_3600",
                     ("BTC-USDT", "86400"): "coinbase_candles_btcusdt_86400"}
_COINBASE_BOOK = {"BTC-USD": "coinbase_book_btcusd", "BTC-USDT": "coinbase_book_btcusdt"}


def _route_cryptoex(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if host == "api.kraken.com":
        pair = q.get("pair", "")
        if p == "/0/public/Ticker":
            # the recorded board is the USD one; every pair of it must end in USD or Kraken would not know it
            return _load("kraken_ticker_usd") if pair and all(x.endswith("USD") for x in pair.split(",")) else _load("kraken_error_unknown_pair")
        if p == "/0/public/OHLC":
            return _load(_KRAKEN_OHLC[(pair, q.get("interval", ""))]) if (pair, q.get("interval", "")) in _KRAKEN_OHLC else _load("kraken_error_unknown_pair")
        if p == "/0/public/Depth":
            return _load(_KRAKEN_DEPTH[pair]) if pair in _KRAKEN_DEPTH else _load("kraken_error_unknown_pair")
        return httpx.Response(404, text="not recorded")
    if host == "api.exchange.coinbase.com":
        parts = p.strip("/").split("/")  # products / <id> / <stats|candles|book>
        if len(parts) != 3 or parts[0] != "products":
            return httpx.Response(404, text="not recorded")
        product, what = parts[1], parts[2]
        if what == "stats":
            stats = json.loads((FIXTURES / "coinbase_stats_usd.json").read_text(encoding="utf-8"))["body"]
            return httpx.Response(200, json=stats[product]) if product in stats else _load("coinbase_error_notfound")
        if what == "candles":
            key = (product, q.get("granularity", ""))
            return _load(_COINBASE_CANDLES[key]) if key in _COINBASE_CANDLES else _load("coinbase_error_notfound")
        if what == "book":
            return _load(_COINBASE_BOOK[product]) if product in _COINBASE_BOOK else _load("coinbase_error_notfound")
    return None


# --- FSRC: the ETF list (Nasdaq Trader symbol file) and one fund's profile (Yahoo quoteSummary fundProfile + summaryDetail) ---
# Both are REAL recordings, trimmed (scripts/record_fsrc.py): 30 ETFs of the symbol file, and each one's real Yahoo answer. A fund that is not
# among the 30 is Yahoo's own "Quote not found" 404. The modules string must equal providers/etf.py FUND_MODULES.
_NSE_FILES = {"/content/equities/bulk.csv": "nse_bulk.csv", "/content/equities/block.csv": "nse_block.csv", "/content/fo/fo_secban.csv": "nse_secban.csv",
              "/products/content/sec_bhavdata_full_24122026.csv": "nse_delivery.csv", "/content/nsccl/fao_participant_oi_24122026.csv": "nse_participant_oi.csv"}
_NSE_PAGES = {"fiidiiTradeReact": "fiidii", "reportASM": "asm", "reportGSM": "gsm", "event-calendar": "events"}
_NSE_COMPANY = {"corporate-announcements": "announcements_INFY", "corporate-share-holdings-master": "shareholding_INFY", "corporates-pit": "pit_INFY",
                "corporate-pledgedata": "pledge_ADANIENT"}


_NSE_DEEP = {"integrated-filing-results": "new", "corporates-financial-results": "old", "corporate-share-holdings-master": "held"}


def _route_nse_site(request: httpx.Request) -> httpx.Response | None:
    """NSE reports, recorded on 24 Dec 2026 by scripts/record_nse.py (trimmed; private people's names replaced). A company without a
    recording gets NSE's own answer for "nothing on file": an empty list."""
    host, p, q = request.url.host, request.url.path, request.url.params

    def raw(name: str) -> httpx.Response:
        return httpx.Response(200, text=(FIXTURES / name).read_text(encoding="utf-8"))

    # ABS Marine, for FA's deeper views: its three lists and every filing in them, cut to their numbers (scripts/record_deep.py, 2 Jan 2027)
    def deep() -> dict:
        return json.loads((FIXTURES / "nse_deep_ABSMARINE.json").read_text(encoding="utf-8"))

    if host == "nsearchives.nseindia.in":
        if p in _NSE_FILES:
            return raw(_NSE_FILES[p])
        if p in (files := deep()["files"]):
            return httpx.Response(200, text=files[p])
        if p.startswith("/corporate/xbrl/"):
            rows = json.loads((FIXTURES / "nse_shareholding_INFY.json").read_text(encoding="utf-8"))
            n = next((i for i, r in enumerate(rows[:2]) if r["xbrl"].endswith(p)), None)
            return raw(f"nse_shp_INFY_{n}.xml") if n is not None else httpx.Response(404, text="not recorded")
        return httpx.Response(404, text="not recorded")
    if host != "www.nseindia.in":
        return None
    page, sym = p.removeprefix("/api/"), q.get("symbol", "")
    if (name := _NSE_DEEP.get(page)) and sym == "ABSMARINE":
        return httpx.Response(200, json=deep()[name] if q.get("index") == "sme" else {"data": []} if name == "new" else [])
    if page in _NSE_PAGES:
        return raw(f"nse_{_NSE_PAGES[page]}.json")
    if page in _NSE_COMPANY:
        name = _NSE_COMPANY[page]
        return raw(f"nse_{name}.json") if name.endswith(f"_{sym}") else httpx.Response(200, json={"data": []} if page in ("corporates-pit", "corporate-pledgedata") else [])
    part = {"NIFTY": ("info", "v3"), "RELIANCE": ("info_eq", "eq")}.get(sym)
    if part and page == "option-chain-contract-info":
        return raw(f"nse_chain_{part[0]}.json")
    if part and page == "option-chain-v3" and q.get("expiry") == "29-Dec-2026":
        return raw(f"nse_chain_{part[1]}.json")
    return httpx.Response(200, json={})


def _route_nseindices(request: httpx.Request) -> httpx.Response | None:
    """NIFTY constituent CSVs: DOC-SHAPED (NOT A RECORDING): NSE Indices' licence forbids shipping the real lists."""
    if request.url.host == "www.niftyindices.com" and request.url.path.startswith("/IndexConstituent/ind_nifty"):
        return _load("nseindices_nifty_docshape")
    return None


def _route_fsrc(request: httpx.Request) -> httpx.Response | None:
    p, q = request.url.path, request.url.params
    if request.url.host == "www.nasdaqtrader.com" and p == "/dynamic/SymDir/nasdaqtraded.txt":
        return _load("nasdaqtrader_etf_trimmed")
    if p.startswith("/v10/finance/quoteSummary/") and q.get("modules") == "fundProfile,summaryDetail":
        profiles = json.loads((FIXTURES / "yahoo_fundprofile_etf.json").read_text(encoding="utf-8"))["body"]
        sym = p.rsplit("/", 1)[1]
        if sym in profiles:
            return httpx.Response(200, json=profiles[sym])
        return httpx.Response(404, json={"quoteSummary": {"result": None, "error": {"code": "Not Found", "description": f"Quote not found for symbol: {sym}"}}})
    return None


# --- FLT: OpenSky aircraft. DOC-SHAPED, NOT A RECORDING (OpenSky refused every connection from the build machine on 2026-11-05) ---
# `states/all` returns the invented aircraft of opensky_docshape_states.json that lie inside the requested lamin/lomin/lamax/lomax box (all of them with no box,
# as the real service does), `states: null` when none do, and the remaining-credits header the docs describe. The token endpoint accepts any client except one whose
# secret is "wrong-secret-value" (HTTP 401, the OAuth2 answer for a bad client). A bearer token other than the fixture's is a 401.
_OPENSKY_TOKEN = "fixture-token-0123456789abcdef"


def _route_opensky(request: httpx.Request) -> httpx.Response | None:
    host, p = request.url.host, request.url.path
    if host == "auth.opensky-network.org" and p.endswith("/protocol/openid-connect/token") and request.method == "POST":
        form = dict(x.split("=", 1) for x in request.content.decode().split("&") if "=" in x)
        if form.get("grant_type") != "client_credentials" or form.get("client_secret") == "wrong-secret-value":
            return httpx.Response(401, json={"error": "unauthorized_client", "error_description": "Invalid client or Invalid client credentials"})
        return _load("opensky_docshape_token")
    if host == "opensky-network.org" and p == "/api/states/all":
        auth = request.headers.get("authorization")
        if auth is not None and auth != f"Bearer {_OPENSKY_TOKEN}":
            return httpx.Response(401, json={"error": "invalid_token"})
        body = json.loads((FIXTURES / "opensky_docshape_states.json").read_text(encoding="utf-8"))["body"]
        q = request.url.params
        if "lamin" in q:
            s, w, n, e = (float(q[k]) for k in ("lamin", "lomin", "lamax", "lomax"))
            kept = [v for v in body["states"] if v[5] is not None and s <= v[6] <= n and w <= v[5] <= e]
            body = {**body, "states": kept or None}  # the real service answers null, not [], for an empty box
        return httpx.Response(200, json=body, headers={"X-Rate-Limit-Remaining": "3996" if auth else "397"})
    return None


# --- US government data: USASP, FEDREG (REAL recordings, scripts/record_usgov.py) and FEC, CONGRESS (DOC-SHAPED, invented numbers, NOT A RECORDING) ---
# USASpending: the recorded "lockheed martin" answers for any keyword containing "lockheed", the recorded empty answer for every other keyword. Federal Register: the
# recorded "semiconductor" answers (all types, or rules only), the recorded newest-of-all answer for an empty search, the recorded empty answer for other words.
# api.data.gov hosts: only keys starting with "docshape" get data; no key and any other key get the REAL gateway answers (HTTP 403 API_KEY_MISSING / API_KEY_INVALID).
_FEC_DOC = {"/v1/candidates/search/": "fec_candidates_search_docshape", "/v1/committees/": "fec_committees_docshape",
            "/v1/candidate/H0ZZ00001/": "fec_candidate_entity_docshape", "/v1/candidate/H0ZZ00001/totals/": "fec_candidate_totals_docshape",
            "/v1/committee/C00000001/": "fec_committee_entity_docshape", "/v1/committee/C00000001/totals/": "fec_committee_totals_docshape"}


def _route_usgov(request: httpx.Request) -> httpx.Response | None:
    host, p, q = request.url.host, request.url.path, request.url.params
    if host == "api.usaspending.gov":
        filters = (json.loads(request.content or b"{}").get("filters")) or {}
        words = " ".join(filters.get("keywords") or []).lower()
        tag = "lockheed" if "lockheed" in words else "none"
        if p.endswith("/spending_by_category/recipient/"):
            return _load("usasp_real_agency_recipients" if filters.get("agencies") else f"usasp_real_recipient_{tag}")
        if p.endswith("/spending_by_award/"):
            return _load(f"usasp_real_awards_{tag}")
        if p.endswith("/spending_by_category/awarding_agency/"):
            return _load("usasp_real_agency")
        return httpx.Response(404, text="not recorded")
    if host == "www.federalregister.gov":
        term, kind = q.get("conditions[term]", ""), q.get("conditions[type][]", "")
        if not term:
            return _load("fedreg_real_latest")
        if "semiconductor" in term.lower():
            return _load("fedreg_real_rules_only" if kind == "RULE" else "fedreg_real_semiconductor")
        return _load("fedreg_real_none")
    if host in ("api.open.fec.gov", "api.congress.gov"):
        tag = "fec" if host == "api.open.fec.gov" else "congress"
        key = request.headers.get("x-api-key", "")
        if not key.startswith(_DOCSHAPE_KEY):
            return _load(f"keytest_datagov_{tag}_{'invalid' if key else 'missing'}")
        if tag == "fec":
            return _load(_FEC_DOC[p]) if p in _FEC_DOC else httpx.Response(200, json={"api_version": "1.0", "pagination": {"count": 0, "page": 1, "pages": 0, "per_page": 20}, "results": []})
        if p == "/v3/bill":
            return _load("congress_bills_list_docshape")
        if p == "/v3/bill/119/hr/9001":
            return _load("congress_bill_detail_docshape")
        return httpx.Response(404, json={"error": "not found (doc-shaped fixture)"})
    return None




# --- The route table: THE ONE place that says which checker answers first ---
# Every checker above takes a request and returns a response, or None for "not mine, ask the next one". They are tried in this
# order and the first answer wins, so ORDER IS PRECEDENCE: a checker higher up shadows the ones below it (for example the LLM
# checker sits above the key-test one, so an LLM host that is not a key test is a 404 before the key-test table is asked).
# Newest first, as the old chain of redefined `_route` functions behaved; to add a source, add its checker above `_route_base`
# (or anywhere you need it to win) and list it here. `_route_base` always answers (unknown paths get Nasdaq's "no data" 200),
# so it must stay last.
ROUTE_TABLE: tuple[Callable[[httpx.Request], httpx.Response | None], ...] = (
    _news_table_feed,   # curated news feeds without a recording (hand-made, labelled FIXTURE). First: it matches whole addresses only,
                        # and the RBI, ECB and Bank of England feeds are on hosts a checker below answers for
    route_macrod,       # Phase 30: NY Fed, ESTR, SONIA, GDPNow, SPF, IMF, OECD, FOMC statements, TreasuryDirect, WASDE, EIA, NASS, WPE, WCRS
    route_filings,      # Phase 29: SEC full-text search + enforcement feeds + ticker file, OpenFIGI tickers, CourtListener, EPA GHGRP
    _route_nse_site,    # NSE market reports (24 Dec 2026)
    _route_nseindices,  # NIFTY constituent lists (doc-shaped)
    _route_fsrc,        # FSRC: Nasdaq Trader ETF list, Yahoo fund profiles
    _route_aggtrades,   # Binance spot aggregated trades (order flow)
    _route_binance_1s,  # Binance 1 second candles (before `_route_base`, which would answer them with daily ones)
    _route_usgov,      # US government data: USASpending, Federal Register, OpenFEC, Congress.gov
    _route_opensky,     # FLT: OpenSky aircraft
    _route_cryptoex,    # Kraken and Coinbase Exchange
    _route_mf,          # MFapi.in mutual funds
    _route_map,         # MAP: USGS quakes, NASA EONET events, PortWatch port list by ids
    _route_ports,       # PORTS: PortWatch daily port activity
    _route_dbsearch,    # DBSRCH: DBnomics dataset and series search
    _route_freesrc,     # Frankfurter, Etherscan, Marketaux, Companies House
    _route_tradeus,     # Comtrade, BLS, BEA, Census
    _route_portwatch,   # SHIP: PortWatch chokepoints
    _route_phase19h,    # Binance depth / premium, OKX, DefiLlama
    _route_phase19f,    # NSE bhavcopy, AMFI NAV
    _route_phase19e,    # Polymarket, Kalshi
    _route_phase19c,    # Open-Meteo, NWS alerts
    _route_phase19b,    # World Bank, DBnomics series, Nager.Date, policy rates
    _route_phase19,     # OpenFIGI mapping
    _route_kite,        # Zerodha Kite Connect
    _route_tradingview,  # TradingView scanner (EQS universe and MOV), ahead of the Yahoo screens
    _route_yahoo_screens,  # Yahoo screener (EQS universe) and predefined screens (MOV), the Nasdaq replacements
    _route_kenfrench,   # Ken French factor zips
    _route_slice,       # shorter daily Yahoo charts cut from a longer recording
    _route_futures,     # futures contract charts, CFTC COT, FOMC calendar
    _route_rates,       # ECB, BoE, BoC, MoF, TreasuryDirect
    _route_deribit,     # Deribit options
    _route_phase14,     # Yahoo and Tradier options
    _route_keyed,       # Finnhub and Alpaca news (keyed, doc-shaped)
    _route_keyedmarket,  # Twelve Data, Alpha Vantage, Polygon, FMP (a key that does not start with docshape gets the 401)
    _route_phase13,     # research: quoteSummary modules, Nasdaq extras, SEC archives, FINRA, dividend events
    _route_llm,         # LLM gateway hosts and the Ollama port
    _route_key_tests,   # APIKEYS key tests
    _route_phase7,      # macro: FRED, Treasury, Nasdaq earnings, BLS / BEA calendars
    _route_phase6,      # SEC EDGAR, Yahoo ownership
    _route_base,        # Yahoo, Nasdaq, news, Binance, CoinGecko; the catch-all
)


def _route(request: httpx.Request) -> httpx.Response:
    """Answers one request: asks each checker in ROUTE_TABLE order and returns the first answer."""
    for checker in ROUTE_TABLE:
        response = checker(request)
        if response is not None:
            return response
    raise AssertionError("fixture route table: the last checker must always answer")
