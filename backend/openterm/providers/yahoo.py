"""Yahoo Finance public chart/spark/search endpoints. Unofficial: can change or block without notice.
v7/quote needs a session crumb (401 without), so quotes are built from spark/chart metadata."""

import asyncio
import logging
import time
from typing import Any, ClassVar

import httpx

from ..models import Bars, Profile, Quote, SearchHit
from ..ranges import YAHOO_INTERVALS, range_days
from .base import HISTORY, PROFILE, QUOTES, SEARCH, SPARKS, Provider, ProviderError
from .http import BASE, SEARCH_BASE, UA

SPARK_CHUNK = 20  # symbols per spark request (never above 100: Yahoo refuses long URLs / flags big batches)
SPARK_PARALLEL = 4  # at most this many spark requests in flight at once; the token bucket (`rate`) does the pacing
log = logging.getLogger(__name__)
REPAIR_TTL = 60.0  # seconds a repaired quote is kept: it costs a request of its own, so not one every 5 s
YEAR_TTL = 6 * 3600.0  # the 52-week range of a moved share
FINE_TTL = 3600.0  # the same for the finding that a share only did not trade (its quote still comes from every new answer)
OLD_PRICE_S = 5 * 86400.0  # a price this much older than the trading day (longer than a long weekend) is looked at closely
PRICE_FIGURES = ("market_cap", "enterprise_value", "pe", "forward_pe", "price_to_book", "dividend_yield")  # everything worked out from the price
SPARK_POINTS = 64  # at most this many closes per symbol in a sparkline (a cell is ~60 px wide; more points are never visible)


def day_range(v: float | None) -> float | None:
    """A day high or low from Yahoo, or None when Yahoo has no real one.

    Yahoo sends 0 when an instrument has no day range: in the chart meta (^BVSP, ^MXX, ^MERV, checked live 2026-11-05)
    and in the price stream (FX crosses, some indexes). A day high or low of 0 next to a positive price is impossible,
    so 0 means "not sent". Passing it on put 0.000000 on the WEI board as if it were data.
    """
    return v if v is not None and v > 0 else None


def spark_closes(response: dict[str, Any], cap: int = SPARK_POINTS) -> list[float]:
    """The close prices of one `v7/spark` response for a two-session range, in time order, with gaps (null closes) dropped.

    More than `cap` points are thinned by an even stride that always keeps the FIRST and the LAST point, so the line still starts and
    ends where the data does. An empty list means Yahoo sent no points: the cell stays blank (never a made-up line)."""
    quote = ((response.get("indicators") or {}).get("quote") or [{}])[0]
    closes = [float(c) for c in (quote.get("close") or []) if isinstance(c, (int, float)) and not isinstance(c, bool)]
    if len(closes) <= cap:
        return closes
    step = (len(closes) - 1) / (cap - 1)
    return [closes[round(i * step)] for i in range(cap)]


def session_of(meta: dict[str, Any]) -> tuple[int, int] | None:
    """Yahoo's regular trading hours of the current (or last) trading day."""
    p = (meta.get("currentTradingPeriod") or {}).get("regular") or {}
    start, end = p.get("start"), p.get("end")
    return (start, end) if isinstance(start, int) and isinstance(end, int) and start < end else None


def quote_from_meta(meta: dict[str, Any], source: str, as_of: float, day_open: float | None = None) -> Quote:
    price = meta.get("regularMarketPrice")
    prev = meta.get("previousClose", meta.get("chartPreviousClose"))
    change = price - prev if price is not None and prev is not None else None
    pct = change / prev * 100 if change is not None and prev else None
    vol = meta.get("regularMarketVolume")
    return Quote(
        symbol=meta["symbol"],
        name=meta.get("longName") or meta.get("shortName"),
        currency=meta.get("currency"),
        exchange=meta.get("fullExchangeName") or meta.get("exchangeName"),
        tz=meta.get("exchangeTimezoneName"),
        price=price,
        prev_close=prev,
        change=change,
        change_pct=pct,
        open=day_open,
        high=day_range(meta.get("regularMarketDayHigh")),
        low=day_range(meta.get("regularMarketDayLow")),
        volume=int(vol) if vol is not None else None,
        high_52w=meta.get("fiftyTwoWeekHigh"),
        low_52w=meta.get("fiftyTwoWeekLow"),
        market_time=meta.get("regularMarketTime"),
        session=session_of(meta),
        source=source,
        as_of=as_of,
    )


def bars_of(result: dict[str, Any]) -> list[dict[str, Any]]:
    """The bars of one chart or spark answer that have a close: [{t, close, open, high, low, volume}]. Spark sends closes only."""
    t = result.get("timestamp") or []
    q = ((result.get("indicators") or {}).get("quote") or [{}])[0] or {}
    cols = {k: q.get(k) if len(q.get(k) or []) == len(t) else [None] * len(t) for k in ("close", "open", "high", "low", "volume")}
    return [b for i, at in enumerate(t) if (b := {"t": at, **{k: v[i] for k, v in cols.items()}})["close"] is not None]


def newer_bars(meta: dict[str, Any], bars: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The bars of trading days after the day of the answer's own price (`regularMarketPrice`), in the exchange's time zone."""
    offset, at = meta.get("gmtoffset") or 0, meta.get("regularMarketTime")
    return [] if at is None else [b for b in bars if (b["t"] + offset) // 86400 > (at + offset) // 86400]


def looks_frozen(meta: dict[str, Any], bars: list[dict[str, Any]]) -> bool:
    """The answer's own price may be an old one: worth a closer look. Either a later day has another price, or the price is days older than the
    trading day the same answer talks about (before the open there is no bar yet to compare with). Most shares found this way only did not trade."""
    later, price, period = newer_bars(meta, bars), meta.get("regularMarketPrice"), session_of(meta)
    if later and price is not None and abs(later[-1]["close"] - price) > 1e-4 * abs(price):
        return True
    return period is not None and period[0] - (meta.get("regularMarketTime") or 0) > OLD_PRICE_S


def successor(symbol: str) -> str | None:
    """The symbol Yahoo moved a share to, or None when there is no known move for its exchange (the caller then looks at the daily bars).

    NSE's board for small companies got `-SM` (ABSMARINE.NS is now ABSMARINE-SM.NS) and Korea's KOSDAQ shares `.KQ`. Checked 2027-01-02: of 276 NSE
    shares with an old price 274 have the `-SM` one, with the same price as TradingView in all 274. The other two are trusts."""
    base, dot, suffix = symbol.rpartition(".")
    if suffix == "NS" and dot and not base.endswith("-SM"):
        return f"{base}-SM.NS"
    return f"{base}.KQ" if suffix == "KS" and dot else None


def year_range(bars: list[dict[str, Any]]) -> tuple[float | None, float | None]:
    """The highest high and the lowest low of the bars."""
    return max((b["high"] for b in bars if b["high"] is not None), default=None), min((b["low"] for b in bars if b["low"] is not None), default=None)


def meta_from_bars(result: dict[str, Any], now: float) -> dict[str, Any] | None:
    """A frozen quote, put right from a year of daily bars. None = the quote is not frozen, leave it alone.

    Why: when Yahoo moves a share to a new symbol it stops updating the price of the old one (about 1 in 11 NSE shares, stuck in July 2024), while
    the old one's daily bars mostly go on. Used only when `successor` finds nothing, because those bars can miss a trade.
    Only a later day on which shares CHANGED HANDS proves it. On days without a trade Yahoo fills in a bar of its own, and for some London shares that
    filler is in pounds while the price is in pence."""
    meta, bars = result["meta"], bars_of(result)
    traded = [b for b in newer_bars(meta, bars) if b["volume"]]
    if not traded:
        return None
    last = traded[-1]
    before = [b["close"] for b in bars if b["t"] < last["t"]]
    period, offset = session_of(meta), meta.get("gmtoffset") or 0
    same_day = period is not None and (period[0] + offset) // 86400 == (last["t"] + offset) // 86400
    high, low = year_range(bars)
    return {**meta, "regularMarketPrice": last["close"], "previousClose": before[-1] if before else None, "regularMarketVolume": last["volume"],
            "regularMarketTime": int(min(period[1], now)) if period and same_day else last["t"],  # the day's close, or now while the exchange is open
            "regularMarketDayHigh": last["high"], "regularMarketDayLow": last["low"],
            "fiftyTwoWeekHigh": high, "fiftyTwoWeekLow": low, "dayOpen": last["open"]}


def raw_value(module: dict[str, Any] | None, key: str) -> Any:
    """Yahoo wraps most numbers as {"raw": 1.5, "fmt": "1.50"}: return the raw one (or the value itself when it is not wrapped)."""
    v = (module or {}).get(key)
    return v.get("raw") if isinstance(v, dict) else v


def profile_from_summary(symbol: str, r: dict[str, Any], source: str, as_of: float) -> Profile:
    ap, sd, ks, pr = (r.get(m) or {} for m in ("assetProfile", "summaryDetail", "defaultKeyStatistics", "price"))
    emp = ap.get("fullTimeEmployees")
    return Profile(
        symbol=symbol,
        name=pr.get("longName") or pr.get("shortName"),
        exchange=pr.get("exchangeName"),
        currency=pr.get("currency") or sd.get("currency"),
        quote_type=pr.get("quoteType"),
        sector=ap.get("sector"),
        industry=ap.get("industry"),
        country=ap.get("country"),
        website=ap.get("website"),
        employees=int(emp) if isinstance(emp, (int, float)) else None,
        description=ap.get("longBusinessSummary"),
        market_cap=raw_value(sd, "marketCap") or raw_value(pr, "marketCap"),
        enterprise_value=raw_value(ks, "enterpriseValue"),
        pe=raw_value(sd, "trailingPE"),
        forward_pe=raw_value(sd, "forwardPE") or raw_value(ks, "forwardPE"),
        eps=raw_value(ks, "trailingEps"),
        forward_eps=raw_value(ks, "forwardEps"),
        dividend_yield=raw_value(sd, "dividendYield"),
        beta=raw_value(sd, "beta") or raw_value(ks, "beta"),
        shares_out=raw_value(ks, "sharesOutstanding"),
        float_shares=raw_value(ks, "floatShares"),
        high_52w=raw_value(sd, "fiftyTwoWeekHigh"),
        low_52w=raw_value(sd, "fiftyTwoWeekLow"),
        avg_volume=raw_value(sd, "averageVolume"),
        price_to_book=raw_value(ks, "priceToBook"),
        delay_min=pr.get("exchangeDataDelayedBy"),
        source=source,
        as_of=as_of,
    )


def last_close_from_meta(meta: dict[str, Any], t: int, high: float | None, low: float | None) -> float | None:
    """The close of the newest daily bar when Yahoo sent that bar without one, or None when it cannot be known for sure.

    For hours after the close (seen 2026-12-24 on NSE, BSE and Tokyo) Yahoo sends the day's open, high, low and volume but
    `close: null`, while `meta.regularMarketPrice` in the SAME answer already holds the session's last price. A bar with no
    close cannot be drawn, so the chart ended a day early. The price is only used when it belongs to that very bar: the same
    exchange-local date, and inside the day's own range. Otherwise the gap stays a gap."""
    price, at = meta.get("regularMarketPrice"), meta.get("regularMarketTime")
    if price is None or at is None or high is None or low is None:
        return None
    offset = meta.get("gmtoffset") or 0
    if (at + offset) // 86400 != (t + offset) // 86400:
        return None
    return price if low <= price <= high else None


def bars_from_chart(result: dict[str, Any], range_: str, interval: str, source: str, as_of: float) -> Bars:
    meta = result["meta"]
    t = result.get("timestamp") or []
    q = (result.get("indicators", {}).get("quote") or [{}])[0]
    n = len(t)

    def col(k: str) -> list:
        v = q.get(k)
        return v if v is not None and len(v) == n else [None] * n

    vol = col("volume")
    adj = ((result.get("indicators", {}).get("adjclose") or [{}])[0] or {}).get("adjclose")  # Phase 9
    # Yahoo may answer with a coarser size than asked (`range=max` with `1d` comes back monthly). Never call such bars
    # daily: label them with the size Yahoo says it used. "1h" and "60m" are the same size, so keep the asked name then.
    real = meta.get("dataGranularity")
    if real and real != interval and {real, interval} != {"1h", "60m"}:
        interval = real
    close = col("close")
    if interval == "1d" and n and close[-1] is None:
        last = last_close_from_meta(meta, t[-1], col("high")[-1], col("low")[-1])
        if last is not None:
            close = [*close[:-1], last]
            # The newest bar has no later dividend or split to adjust for, so its adjusted close is its close.
            if adj is not None and len(adj) == n and adj[-1] is None:
                adj = [*adj[:-1], last]
    return Bars.model_construct(
        symbol=meta["symbol"],
        range=range_,
        interval=interval,
        currency=meta.get("currency"),
        exchange=meta.get("fullExchangeName") or meta.get("exchangeName"),
        tz=meta.get("exchangeTimezoneName"),
        t=t,
        o=col("open"),
        h=col("high"),
        l=col("low"),
        c=close,
        v=[int(x) if x is not None else None for x in vol],
        adj=adj if adj is not None and len(adj) == n else None,
        source=source,
        as_of=as_of,
    )


CRUMB_JUST_FETCHED_S = 5.0


class CrumbSession:
    """Yahoo's login-less session: the crumb that goes with the cookie in the shared HTTP client.

    ONE object for every Yahoo adapter (quotes, holders, options, research, funds, screener). Each adapter used to fetch its own crumb, so
    the first DES, HDS, DCF and OMON of a session each spent two extra round trips (250-800 ms) logging in again."""

    def __init__(self) -> None:
        self.crumb: str | None = None
        self.at = 0.0  # time.monotonic() of the last fetch
        self.lock = asyncio.Lock()


class YahooProvider(Provider):
    name = "yahoo"
    # Yahoo's intraday lookback (days). Daily and longer candles reach back about 20 years and are not listed.
    intraday_days: ClassVar[dict[str, int]] = {"1m": 7, "2m": 60, "5m": 60, "15m": 60, "30m": 60, "60m": 730, "90m": 60}
    label = "Yahoo Finance (unofficial)"
    capabilities = frozenset({QUOTES, HISTORY, SEARCH, PROFILE, SPARKS})
    markets = "Global equities/ETFs (suffixes .NS .BO .L .T .HK ...), indices (^), FX (=X), crypto (-USD)"
    terms = "Unofficial endpoints; personal use. Data delayed per exchange. May break or block without notice."
    rate = (10.0, 20)  # a workspace of a dozen panels opens as one burst
    max_wait = 4.0
    headers: ClassVar[dict[str, str]] = {"User-Agent": UA, "Accept": "application/json"}

    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self.session = CrumbSession()  # providers.build() replaces it with ONE session shared by every Yahoo adapter
        self._repaired: dict[str, tuple[float, Quote | None]] = {}  # symbol -> (valid until, the right quote, or None: Yahoo's own was fine)
        self._year: dict[str, tuple[float, float | None, float | None]] = {}  # symbol -> (valid until, 52-week high, low), see `_with_year`
        self._repair_gate = asyncio.Semaphore(SPARK_PARALLEL)  # a board full of frozen shares must not start one request per share at once

    async def _get_crumb(self, refresh: bool = False) -> str:
        """quoteSummary needs the session crumb a browser gets: a cookie from fc.yahoo.com, then getcrumb."""
        s = self.session
        async with s.lock:
            # A refresh asked for right after another adapter's refresh gets that new crumb: two callers that both saw a 401 do not log in twice.
            if s.crumb and (not refresh or time.monotonic() - s.at < CRUMB_JUST_FETCHED_S):
                return s.crumb
            try:
                # Answers 404 but sets the session cookie; only network errors matter here.
                # getcrumb returns text/plain and answers 406 to "Accept: application/json".
                plain = {"User-Agent": UA, "Accept": "*/*"}
                await self.http.get("https://fc.yahoo.com", headers=plain, timeout=6.0)
                r = await self.http.get(f"{BASE}/v1/test/getcrumb", headers=plain, timeout=6.0)
            except httpx.HTTPError as e:
                raise ProviderError("unavailable", f"crumb: {type(e).__name__}") from e
            if r.status_code != 200 or not r.text or "<" in r.text:
                raise ProviderError("unavailable", f"crumb HTTP {r.status_code}")
            s.crumb, s.at = r.text.strip(), time.monotonic()
            return s.crumb

    async def warm(self) -> None:
        """Log in and open the connection before the first screen needs them (warm.py)."""
        await self._get_crumb()

    async def profile(self, symbol: str) -> Profile:
        modules = "assetProfile,summaryDetail,defaultKeyStatistics,price"
        for attempt in range(2):
            crumb = await self._get_crumb(refresh=attempt > 0)
            try:
                body = await self.get_json(
                    f"{SEARCH_BASE}/v10/finance/quoteSummary/{symbol}", {"modules": modules, "crumb": crumb}
                )
                break
            except ProviderError as e:
                if attempt == 0 and "401" in str(e):
                    continue  # crumb expired: fetch a new one once
                raise
        result = (body.get("quoteSummary") or {}).get("result")
        if not result:
            raise ProviderError("not_found", "no summary")
        profile = profile_from_summary(symbol, result[0], self.source, self.now())
        at = raw_value(result[0].get("price"), "regularMarketTime")
        if at is not None and self.now() - at > OLD_PRICE_S:
            try:
                year = meta_from_bars(await self._chart(symbol, "1y", "1d"), self.now())
            except ProviderError as e:
                if e.kind != "not_found":
                    raise  # not known whether its figures are right: say so, do not show them for a day (the profile is kept that long)
                year = None  # no bars at all, as for a delisted share: nothing says the price is wrong
            if year is not None:  # its market value is the frozen price times the shares of that day: no figure is better than that one
                profile = profile.model_copy(update={**dict.fromkeys(PRICE_FIGURES), "high_52w": year["fiftyTwoWeekHigh"], "low_52w": year["fiftyTwoWeekLow"]})
        return profile

    async def _chart(self, symbol: str, range_: str, interval: str) -> dict[str, Any]:
        body = await self.get_json(
            f"{BASE}/v8/finance/chart/{symbol}",
            {"range": range_, "interval": interval, "includePrePost": "false"},
        )
        chart = body.get("chart") or {}
        if chart.get("error") or not chart.get("result"):
            raise ProviderError("not_found", (chart.get("error") or {}).get("description", "no data"))
        return chart["result"][0]

    async def history(self, symbol: str, range_: str, interval: str) -> Bars:
        if interval not in YAHOO_INTERVALS:
            # e.g. 1s (Binance spot only). Without this the length is sent to Yahoo, which answers an error that counts as an outage.
            raise ProviderError("unsupported", f"yahoo: no {interval} candles")
        limit = self.intraday_days.get(interval)
        if limit is not None and range_days(range_) > limit:
            # A deeper source higher in the hierarchy may still answer; if none does, this message reaches the user (HTTP 400).
            raise ProviderError("depth", f"INTERVAL {interval} ONLY AVAILABLE FOR THE LAST {limit} DAYS")
        result = await self._chart(symbol, range_, interval)
        if not result.get("timestamp"):
            raise ProviderError("not_found", "no bars")
        return bars_from_chart(result, range_, interval, self.source, self.now())

    async def _spark(self, symbols: list[str]) -> list[Quote]:
        body = await self.get_json(
            f"{BASE}/v7/finance/spark", {"symbols": ",".join(symbols), "range": "1d", "interval": "1d"}
        )
        as_of = self.now()
        out = []
        for item in (body.get("spark") or {}).get("result") or []:
            resp = item.get("response") or []
            if resp and resp[0].get("meta", {}).get("regularMarketPrice") is not None:
                out.append((resp[0], quote_from_meta(resp[0]["meta"], self.source, as_of)))
        return await self._trusted(out)

    async def _trusted(self, found: list[tuple[dict[str, Any], Quote]]) -> list[Quote]:
        """The quotes, with Yahoo's frozen ones replaced by the right price (see `successor` and `meta_from_bars`). One that cannot be checked now is
        left out: a price known to be doubtful is not shown, and the service then keeps its last good one, marked stale."""
        now = time.monotonic()
        good, doubtful = [], []
        for result, quote in found:
            if not looks_frozen(result["meta"], bars_of(result)):
                good.append(quote)
            elif (kept := self._repaired.get(quote.symbol)) is not None and now < kept[0]:
                good.append(kept[1] or quote)
            else:
                doubtful.append(quote)
        if not doubtful:
            return good
        moved = await self._moved(doubtful)
        for quote in doubtful:
            if quote.symbol in moved:
                self._repaired[quote.symbol] = (now + REPAIR_TTL, moved[quote.symbol])
        rest = await asyncio.gather(*(self._from_bars(q) for q in doubtful if q.symbol not in moved))
        return [*good, *moved.values(), *(q for q in rest if q is not None)]

    async def _moved(self, quotes: list[Quote]) -> dict[str, Quote]:
        """Old symbol -> the quote of its new symbol, under the name that was asked for. One request for all of them."""
        new = {to: q for q in quotes if (to := successor(q.symbol))}
        if not new:
            return {}
        try:
            body = await self.get_json(f"{BASE}/v7/finance/spark", {"symbols": ",".join(new), "range": "1d", "interval": "1d"})
        except ProviderError as e:
            if e.kind != "not_found":  # not_found: none of them moved
                log.warning("yahoo: the new symbols of %d shares with an old price did not load: %s", len(new), e)
            return {}
        out = {}
        for item in (body.get("spark") or {}).get("result") or []:
            old, meta = new.get(item.get("symbol")), ((item.get("response") or [{}])[0]).get("meta") or {}
            if old is not None and meta.get("regularMarketPrice") is not None and (meta.get("regularMarketTime") or 0) > (old.market_time or 0):
                out[old.symbol] = quote_from_meta({**meta, "symbol": old.symbol}, self.source, self.now())
        return dict(zip(out, await asyncio.gather(*(self._with_year(q) for q in out.values()))))

    async def _with_year(self, quote: Quote) -> Quote:
        """For an `-SM` symbol Yahoo sends the DAY's range as the 52-week range. The real one comes from a year of daily bars, blank if they do not load."""
        if (quote.high_52w, quote.low_52w) != (quote.high, quote.low):
            return quote
        kept = self._year.get(quote.symbol)
        if kept is None or time.monotonic() >= kept[0]:
            try:
                async with self._repair_gate:
                    bars = bars_of(await self._chart(quote.symbol, "1y", "1d"))
            except ProviderError as e:
                log.warning("yahoo: no 52-week range for %s: %s", quote.symbol, e)
                return quote.model_copy(update={"high_52w": None, "low_52w": None})
            kept = self._year[quote.symbol] = (time.monotonic() + YEAR_TTL, *year_range(bars))
        highs, lows = ([x for x in pair if x is not None] for pair in ((kept[1], quote.high), (kept[2], quote.low)))  # today may have set a new one
        return quote.model_copy(update={"high_52w": max(highs, default=None), "low_52w": min(lows, default=None)})

    async def _from_bars(self, quote: Quote) -> Quote | None:
        """The quote worked out from daily bars, the quote itself when they do not say it is old, or None when they did not load."""
        try:
            async with self._repair_gate:
                meta = meta_from_bars(await self._chart(quote.symbol, "1y", "1d"), self.now())
        except ProviderError as e:
            if e.kind != "not_found":
                log.warning("yahoo: %s may have an old price and its bars did not load: %s", quote.symbol, e)
                return None
            meta = None  # no bars at all: nothing says the price is wrong
        fixed = None if meta is None else quote_from_meta(meta, self.source, self.now(), meta["dayOpen"])
        self._repaired[quote.symbol] = (time.monotonic() + (FINE_TTL if fixed is None else REPAIR_TTL), fixed)
        return fixed or quote

    async def sparks(self, symbols: list[str]) -> dict[str, list[float]]:
        """Closes of the last two sessions (30 minute candles) per symbol, for the 2DAY sparkline on the boards.

        The same batched `v7/spark` endpoint and pacing as `quotes`, one request per 20 symbols (never one per symbol). A separate call
        from `quotes` on purpose: a multi-day range moves `chartPreviousClose` to the close BEFORE the window, so the quote's change
        must keep coming from the one-day call. A symbol Yahoo sends no points for is simply missing from the answer."""
        chunks = [symbols[i : i + SPARK_CHUNK] for i in range(0, len(symbols), SPARK_CHUNK)]
        gate = asyncio.Semaphore(SPARK_PARALLEL)

        async def one(chunk: list[str]) -> dict[str, list[float]]:
            async with gate:
                body = await self.get_json(
                    f"{BASE}/v7/finance/spark", {"symbols": ",".join(chunk), "range": "2d", "interval": "30m"}
                )
            out: dict[str, list[float]] = {}
            for item in (body.get("spark") or {}).get("result") or []:
                resp = (item.get("response") or [None])[0]
                closes = spark_closes(resp) if isinstance(resp, dict) else []
                if item.get("symbol") and closes:
                    out[item["symbol"]] = closes
            return out

        merged: dict[str, list[float]] = {}
        for part in await asyncio.gather(*(one(c) for c in chunks)):
            merged.update(part)
        return merged

    async def _quote_via_chart(self, symbol: str) -> Quote | None:
        try:
            result = await self._chart(symbol, "1d", "1d")
        except ProviderError as e:
            if e.kind == "not_found":
                return None
            raise
        opens = ((result.get("indicators", {}).get("quote") or [{}])[0].get("open")) or [None]
        good = await self._trusted([(result, quote_from_meta(result["meta"], self.source, self.now(), opens[0]))])
        return good[0] if good else None

    async def quotes(self, symbols: list[str]) -> list[Quote]:
        chunks = [symbols[i : i + SPARK_CHUNK] for i in range(0, len(symbols), SPARK_CHUNK)]
        try:
            gate = asyncio.Semaphore(SPARK_PARALLEL)

            async def paced(chunk: list[str]) -> list[Quote]:
                async with gate:
                    return await self._spark(chunk)

            parts = await asyncio.gather(*(paced(c) for c in chunks))
            return [q for part in parts for q in part]
        except ProviderError as e:
            if e.kind == "rate_limited":
                raise
        # Spark refused (format change or block): fall back to one chart call per symbol.
        # Bounded like the spark path above: 160 symbols used to start 160 chart calls at once, which is what trips Yahoo's limit (audit M-03).
        gate = asyncio.Semaphore(SPARK_PARALLEL * 2)

        async def one(symbol: str) -> Quote | None:
            async with gate:
                return await self._quote_via_chart(symbol)

        found = await asyncio.gather(*(one(s) for s in symbols))
        return [q for q in found if q is not None]

    async def search(self, query: str) -> list[SearchHit]:
        body = await self.get_json(
            f"{SEARCH_BASE}/v1/finance/search",
            {"q": query, "quotesCount": 10, "newsCount": 0, "listsCount": 0},
        )
        return [
            SearchHit(
                symbol=q["symbol"],
                name=q.get("longname") or q.get("shortname"),
                exchange=q.get("exchDisp") or q.get("exchange"),
                type=q.get("typeDisp") or q.get("quoteType"),
                source=self.source,
            )
            for q in body.get("quotes") or []
            if q.get("symbol")
        ]

    async def probe(self) -> None:
        await self._chart("SPY", "1d", "1d")
