"""TradingView's public stock scanner: a keyless source for the US screener (EQS) and market movers (MOV).

Added 2026-11-26 because api.nasdaq.com blocks OpenTerm's client (docs/DATA_LIMITS.md "Nasdaq blocks OpenTerm"). It sits
after Nasdaq and before the Yahoo screens in both orders: one call returns the whole US universe (Yahoo needs ~150) with
headquarters country, and it fills all five MOV tabs (Yahoo has no $-volume or Nasdaq-100 table).

`scanner.tradingview.com/america/scan` is the endpoint TradingView's own screener page calls. It takes a JSON POST
(columns, filters, sort, row range) and answers the matching rows, so a movers table is the same call sorted by another
column. It is unofficial and undocumented: it can change without notice, the same risk Yahoo and Nasdaq carry. No crumb,
cookie or bot check. Prices are delayed 15 minutes (`update_mode` = delayed_streaming_900).

Both parsers return exactly the shapes Nasdaq's do (`screener.screener_from_body`, `nasdaq.movers_from_body`): symbols in
screener spelling (`BRK/B`, preferreds `BAC^L`) and sectors in the Nasdaq names (`quantjobs/sectors.py` `from_tradingview`),
so EQS, COMP, ALPHA, QRY and the plain-English company list read it unchanged. Industries stay TradingView's own names.
"""

import asyncio
import re
from datetime import UTC, datetime
from typing import Any, ClassVar

from ..models import Mover, Movers
from ..quantjobs.sectors import from_tradingview
from .base import MOVERS, Provider, ProviderError
from .http import UA
from .nasdaq import num
from .screener import COLUMNS, SCREENER, SCREENER_IN, _index

URL = "https://scanner.tradingview.com/america/scan"

# The same universe Nasdaq's screener covers: the three US listing exchanges. (TradingView files NYSE Arca ETFs
# such as SPY under AMEX.) OTC names are left out.
EXCHANGES = {"left": "exchange", "operation": "in_range", "right": ["AMEX", "NASDAQ", "NYSE"]}
# Nasdaq's screener lists stocks only (common, preferred, ADRs), not ETFs or funds: "dr" is TradingView's ADR type.
STOCKS = {"left": "type", "operation": "in_range", "right": ["stock", "dr"]}

# Column order matters: the parsers read rows by position (TradingView answers each row as a plain list `d`).
SCREENER_COLS = ["name", "description", "close", "change_abs", "change", "volume", "market_cap_basic",
                 "country", "sector", "industry", "subtype"]
MOVER_COLS = ["name", "description", "close", "change_abs", "change", "volume"]

MOVER_ROWS = 10  # Nasdaq's tables have 10 rows each; matching it keeps MOV the same whichever source answers.
NDX = {"symbolset": ["SYML:NASDAQ;NDX"]}  # TradingView's own list of the Nasdaq-100 members (about 101 symbols).


def _sorted(by: str, order: str) -> dict[str, Any]:
    return {"columns": MOVER_COLS, "filter": [EXCHANGES], "sort": {"sortBy": by, "sortOrder": order},
            "range": [0, MOVER_ROWS]}


# One request per MOV tab. Like Nasdaq's tables these include ETFs (SPY tops dollar volume) and penny stocks.
MOVER_SCANS: dict[str, dict[str, Any]] = {
    "GAINERS": _sorted("change", "desc"),
    "LOSERS": _sorted("change", "asc"),
    "ACTIVE": _sorted("volume", "desc"),
    "DOLLAR": _sorted("Value.Traded", "desc"),  # Value.Traded = price x share volume for the session
    # All members; the parser keeps the 10 that moved most either way (the scanner cannot sort by absolute change).
    "NDX100": {"columns": MOVER_COLS, "symbols": NDX, "range": [0, 200]},
}
SCREENER_SCAN: dict[str, Any] = {"columns": SCREENER_COLS, "filter": [EXCHANGES, STOCKS], "range": [0, 20000]}

# --- India (EQS MARKET=IN), added 2026-12-25 ---
URL_IN = "https://scanner.tradingview.com/india/scan"
# NSE only: nearly every BSE company of any size is on the NSE too, and taking both would list each of them twice.
NSE = {"left": "exchange", "operation": "in_range", "right": ["NSE"]}
# Ratios in the order the browser reads them (`FUND_FIELDS` in functions/eqsFilter.ts): percent for margins, ROE, growth and
# yield; plain ratios for DE, PE and PB. TradingView's own figures: trailing twelve months, balance sheet = latest quarter.
RATIOS: dict[str, str] = {
    "MARGIN": "net_margin_ttm", "OPMARGIN": "operating_margin_ttm", "ROE": "return_on_equity", "GROWTH": "total_revenue_yoy_growth_ttm",
    "DE": "debt_to_equity", "PE": "price_earnings_ttm", "PB": "price_book_fq", "YIELD": "dividends_yield_current",
}
INDIA_COLS = [*SCREENER_COLS, "fiscal_period_end_current", *RATIOS.values()]
INDIA_SCAN: dict[str, Any] = {"columns": INDIA_COLS, "filter": [NSE, STOCKS], "range": [0, 20000]}

INDIA_SCAN_MIN_CAP = 1e10  # rupees (1,000 crore). Without a floor the biggest movers are shares nobody can really trade

# --- small boards (added 2026-12-25): the same scanner, asked for a fixed list of symbols or for every company with its past returns ---
_ALL = "https://scanner.tradingview.com/{list}/scan"
BOARD_COLS = ["description", "close", "change_abs", "change", "time", "update_mode", "currency"]
# (TradingView symbol, plain name, group). Continuous front contract: the one that expires next.
FUTURES = (
    ("NSEIX:NIFTY1!", "Gift Nifty (Nifty 50, trades almost all day)", "INDIA"), ("NSE:NIFTY1!", "Nifty 50, Mumbai", "INDIA"),
    ("CME_MINI:ES1!", "S&P 500", "US SHARES"), ("CME_MINI:NQ1!", "Nasdaq-100", "US SHARES"),
    ("CBOT_MINI:YM1!", "Dow Jones", "US SHARES"), ("CME_MINI:RTY1!", "Russell 2000, smaller companies", "US SHARES"),
    ("EUREX:FESX1!", "Euro Stoxx 50", "EUROPE"), ("EUREX:FDAX1!", "DAX, Germany", "EUROPE"), ("ICEEUR:Z1!", "FTSE 100, UK", "EUROPE"),
    ("OSE:NK2251!", "Nikkei 225, Japan", "ASIA"), ("HKEX:HSI1!", "Hang Seng, Hong Kong", "ASIA"),
    ("CBOT:ZN1!", "US 10-year government bond", "BONDS"), ("CBOT:ZB1!", "US 30-year government bond", "BONDS"),
    ("EUREX:FGBL1!", "German 10-year government bond", "BONDS"),
)
ECON_IN = (
    ("ECONOMICS:ININTR", "RBI repo rate", "policy"), ("ECONOMICS:INCRR", "Cash reserve ratio", "crr"),
    ("TVC:IN02Y", "2-year government bond yield", "y2"), ("TVC:IN10Y", "10-year government bond yield", "y10"),
    ("ECONOMICS:INIRYY", "Inflation (CPI, year on year)", "cpi"), ("ECONOMICS:INGDPYY", "GDP growth (year on year)", "gdp"),
    ("ECONOMICS:INUR", "Unemployment rate", "jobs"), ("FX_IDC:USDINR", "Rupees per US dollar", "fx"),
)
BOARDS = {"futures": ("futures", FUTURES), "econ_in": ("global", ECON_IN)}
PERIODS = {"1D": "change", "1W": "Perf.W", "1M": "Perf.1M", "3M": "Perf.3M", "YTD": "Perf.YTD", "1Y": "Perf.Y"}
SECTOR_COLS = ["sector", "industry", "market_cap_basic", *PERIODS.values()]


def _board_scan(name: str) -> dict[str, Any]:
    return {"columns": BOARD_COLS, "symbols": {"tickers": [s for s, _, _ in BOARDS[name][1]]}}


def _sector_scan(market: str) -> dict[str, Any]:
    """The 500 largest companies: they are nearly all of the market's value, and the answer stays small."""
    return {"columns": SECTOR_COLS, "filter": [NSE if market == "IN" else EXCHANGES, STOCKS],
            "sort": {"sortBy": "market_cap_basic", "sortOrder": "desc"}, "range": [0, 500]}


def _india_movers_scan(by: str, order: str) -> dict[str, Any]:
    big = {"left": "market_cap_basic", "operation": "greater", "right": INDIA_SCAN_MIN_CAP}
    return {"columns": MOVER_COLS, "filter": [NSE, STOCKS, big], "sort": {"sortBy": by, "sortOrder": order}, "range": [0, 25]}


INDIA_MOVER_SCANS = {
    "GAINERS": _india_movers_scan("change", "desc"), "LOSERS": _india_movers_scan("change", "asc"),
    "ACTIVE": _india_movers_scan("volume", "desc"), "DOLLAR": _india_movers_scan("Value.Traded", "desc"),
}


def board_from_scan(name: str, body: Any) -> list[dict]:
    """One row per symbol of the board, in the board's order. A symbol the scanner left out is kept with empty values, so a gap is visible."""
    if not isinstance(body, dict) or body.get("error") or not body.get("data"):
        raise ProviderError("unavailable", "scanner sent no board")
    got = {r["s"]: r["d"] for r in body["data"]}
    out = []
    for sym, label, group in BOARDS[name][1]:
        d = got.get(sym) or [None] * len(BOARD_COLS)
        out.append({"id": sym, "name": label, "group": group, "last": num(d[1]), "change": num(d[2]), "change_pct": num(d[3]),
                    "time": num(d[4]), "delayed": str(d[5] or "").startswith("delayed"), "currency": d[6]})
    return out


def sectors_from_scan(body: Any) -> list[dict]:
    """Return of each sector as if you had held its companies in proportion to their size.

    A company worth 110 after +10% was worth 100 before. So a sector's return is (value now) / (value before) - 1, which weighs each company
    by its size at the START of the period. An average weighted by today's size would count the winners twice."""
    groups: dict[str, dict] = {}
    for sector, industry, cap, *perf in _rows(body):
        name, size = from_tradingview(sector, industry), num(cap)
        if not name or not size:
            continue
        g = groups.setdefault(name, {"count": 0, "cap": 0.0, "now": dict.fromkeys(PERIODS, 0.0), "then": dict.fromkeys(PERIODS, 0.0)})
        g["count"] += 1
        g["cap"] += size
        for period, p in zip(PERIODS, perf, strict=True):
            r = num(p)
            if r is not None and r > -100:  # a company listed 2 months ago has no 1-year return: it is left out of that column only
                g["now"][period] += size
                g["then"][period] += size / (1 + r / 100)
    if not groups:
        raise ProviderError("not_found", "scanner returned no sectors")
    rows = [{"sector": k, "count": g["count"], "cap": g["cap"], **{p: g["now"][p] / g["then"][p] - 1 if g["then"][p] else None for p in PERIODS}}
            for k, g in groups.items()]
    return sorted(rows, key=lambda r: -(r["1D"] if r["1D"] is not None else -9))


_PREFERRED = re.compile(r"/P([A-Z]*)$")


def nasdaq_style(name: str) -> str:
    """TradingView ticker -> the spelling Nasdaq's screener uses, so EQS shows one convention whichever source answers.

    Class shares: BRK.B -> BRK/B. Preferred series: PCG/PB -> PCG^B (a bare /P becomes a bare ^, as in Nasdaq's PHXE^).
    """
    s = name.strip().upper()
    m = _PREFERRED.search(s)
    if m:
        return s[: m.start()] + "^" + m.group(1)
    return s.replace(".", "/")


def _rows(body: Any) -> list[list[Any]]:
    """The `d` lists of a scan answer; a scan error (an unknown column, say) fails loudly."""
    if not isinstance(body, dict):
        raise ProviderError("unavailable", "scanner answered no JSON object")
    if body.get("error"):
        raise ProviderError("unavailable", f"scanner error: {body['error']}")
    return [r["d"] for r in body.get("data") or [] if isinstance(r, dict) and isinstance(r.get("d"), list)]


def screener_from_scan(body: Any, source: str, as_of: float) -> dict:
    """Same payload as `screener.screener_from_body`. TradingView has no IPO year, so that column stays empty.

    TradingView gives every preferred series its issuer's market cap (each of Bank of America's ~20 series shows
    about $335B), which would flood a market-cap filter with copies of one company. That number is not the series'
    own, so preferreds get no market cap, like Nasdaq's.
    """
    sectors: list[str] = [""]
    industries: list[str] = [""]
    countries: list[str] = [""]
    lk_s, lk_i, lk_c = {"": 0}, {"": 0}, {"": 0}
    rows = []
    for sym, name, last, chg, pct, vol, cap, country, sector, industry, subtype in _rows(body):
        if not sym:
            continue
        v, c = num(vol), None if subtype == "preferred" else num(cap)
        rows.append([
            nasdaq_style(sym),
            " ".join((name or "").split()),
            num(last), num(chg), num(pct),
            int(v) if v is not None else None,
            c if c else None,  # same rule as Nasdaq's: no or zero market cap is "unknown", not 0
            _index(countries, lk_c, country),
            None,  # IPO year: not in the scanner
            _index(sectors, lk_s, from_tradingview(sector, industry)),  # Nasdaq's sector names; "" if unknown
            _index(industries, lk_i, industry),
        ])
    if not rows:
        raise ProviderError("not_found", "scanner returned no rows")
    return {
        "columns": COLUMNS, "rows": rows, "sectors": sectors, "industries": industries, "countries": countries,
        "count": len(rows), "as_of_text": None, "market": "US", "source": source, "as_of": as_of,
    }


def nse_symbol(name: str) -> str | None:
    """TradingView's NSE ticker -> the Yahoo spelling the rest of OpenTerm uses. None = not an ordinary listed share.

    TradingView writes `_` for the hyphen (BAJAJ_AUTO) and keeps `&` (M&M). A suffix is the NSE series: `.RR` is a REIT
    (EMBASSY.RR trades as EMBASSY), anything else (`.E1` partly paid shares, temporary lines) is not the company's share."""
    base, _, series = name.strip().upper().partition(".")
    if not base or series not in ("", "RR"):
        return None
    return base.replace("_", "-") + ".NS"


def india_from_scan(body: Any, source: str, as_of: float) -> dict:
    """The NSE list in the US screener's shape, plus `fund`: each company's ratios and the quarter end they run to."""
    rows_in = _rows(body)
    cut = len(SCREENER_COLS)
    kept = [(sym, d) for d in rows_in if d and d[0] and (sym := nse_symbol(d[0]))]
    out = screener_from_scan({"data": [{"d": d[:cut]} for _, d in kept]}, source, as_of)
    ratios: dict[str, list[float | None]] = {}
    ends: dict[str, str | None] = {}
    for row, (sym, d) in zip(out["rows"], kept, strict=True):
        row[0] = sym
        end = num(d[cut])
        ends[sym] = datetime.fromtimestamp(end, UTC).date().isoformat() if end else None
        ratios[sym] = [None if (v := num(x)) is None else round(v, 2) for x in d[cut + 1 :]]
    out.update(market="IN", currency="INR", fund={"fields": list(RATIOS), "rows": ratios, "end": ends})
    return out


def _mover(d: list[Any]) -> Mover:
    sym, name, last, chg, pct, vol = d
    return Mover(symbol=nasdaq_style(sym), name=" ".join((name or "").split()) or None, price=num(last),
                 change=num(chg), change_pct=num(pct), volume=num(vol))


def movers_from_scans(bodies: dict[str, Any], source: str, as_of: float) -> Movers:
    """One scan answer per tab (keys of MOVER_SCANS) -> the same Movers Nasdaq's parser builds.

    The scanner gives no "data as of" text, so `table_as_of` is empty: MOV then shows "FETCHED hh:mm:ss" (when OpenTerm fetched it, from the envelope's `as_of`), never a market time.
    """
    tables: dict[str, list[Mover]] = {}
    for tab in MOVER_SCANS:
        rows = [_mover(d) for d in _rows(bodies.get(tab)) if d and d[0]]
        if tab == "NDX100":
            rows.sort(key=lambda m: abs(m.change_pct or 0.0), reverse=True)
            rows = rows[:MOVER_ROWS]
        tables[tab] = rows
    if not any(tables.values()):
        raise ProviderError("not_found", "no movers")
    return Movers(tables=tables, table_as_of=dict.fromkeys(tables), as_of_text=None, market_time=None,
                  source=source, as_of=as_of)


class TradingViewProvider(Provider):
    name = "tradingview"
    label = "TradingView stock scanner"
    capabilities = frozenset({SCREENER, SCREENER_IN, MOVERS, "movers_in", "sectors", "boards", "deep_scan"})
    markets = "US-listed and NSE stocks: screener, movers, sector returns; world index and bond futures; India: rates, yields, inflation"
    terms = "Unofficial endpoint of TradingView's public screener; personal use. Delayed 15 min. May change without notice."
    # MOV sends its five scans at once; the burst of 6 lets them all go without waiting.
    rate = (1.0, 6)
    max_wait = 1.0
    timeout = 20.0  # the whole universe is about 1 MB, about 1.5-2 s measured from India
    headers: ClassVar[dict[str, str]] = {"User-Agent": UA, "Accept": "application/json"}

    async def screener(self) -> dict:
        return screener_from_scan(await self.post_json(URL, SCREENER_SCAN), self.source, self.now())

    async def screener_india(self) -> dict:
        return india_from_scan(await self.post_json(URL_IN, INDIA_SCAN), self.source, self.now())

    async def movers(self) -> Movers:
        tabs = list(MOVER_SCANS)
        # The five tabs are independent requests, so they run side by side (about 0.6 s each).
        answers = await asyncio.gather(*(self.post_json(URL, MOVER_SCANS[t]) for t in tabs))
        return movers_from_scans(dict(zip(tabs, answers, strict=True)), self.source, self.now())

    async def movers_india(self) -> Movers:
        tabs = list(INDIA_MOVER_SCANS)
        answers = await asyncio.gather(*(self.post_json(URL_IN, INDIA_MOVER_SCANS[t]) for t in tabs))
        tables = {}
        for tab, body in zip(tabs, answers, strict=True):
            rows = [(nse_symbol(d[0]), _mover(d)) for d in _rows(body) if d and d[0]]
            tables[tab] = [m.model_copy(update={"symbol": sym}) for sym, m in rows if sym]
        if not any(tables.values()):
            raise ProviderError("not_found", "no movers")
        return Movers(tables=tables, table_as_of=dict.fromkeys(tables), source=self.source, as_of=self.now())

    async def board(self, name: str) -> list[dict]:
        return board_from_scan(name, await self.post_json(_ALL.format(list=BOARDS[name][0]), _board_scan(name)))

    async def world_scan(self, body: dict) -> dict:
        """FA's deeper views: any request to the scan that covers every country (deep/scan.py writes it and reads the answer)."""
        return await self.post_json(_ALL.format(list="global"), body)

    async def sectors(self, market: str) -> list[dict]:
        return sectors_from_scan(await self.post_json(URL_IN if market == "IN" else URL, _sector_scan(market)))

    async def probe(self) -> None:
        # One row, not the 1 MB universe (the scheduler probes a tripped provider every 30 s).
        if not _rows(await self.post_json(URL, {"columns": ["name"], "filter": [EXCHANGES], "range": [0, 1]})):
            raise ProviderError("unavailable", "probe returned no rows")
