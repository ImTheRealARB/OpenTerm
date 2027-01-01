import time
from typing import Any, ClassVar

import httpx
import orjson

from .. import errkinds as K
from ..models import Bars, Coin, Movers, Profile, Quote, SearchHit
from ..ratelimit import RateLimited, TokenBucket

QUOTES = "quotes"
HISTORY = "history"
SEARCH = "search"
PROFILE = "profile"
SPARKS = "sparks"  # closes of the last two sessions per symbol (board sparkline)
NEWS_TOP = "news_top"
NEWS_SYMBOL = "news_symbol"
NEWS_KEYWORD = "news_keyword"
NEWS_POOL = "news_pool"
MOVERS = "movers"
CRYPTO = "crypto"


class ProviderError(Exception):
    """kind: one of `errkinds.ProviderKind` (not_found | unsupported | depth | rate_limited | unavailable | key_required | login_expired)

    `depth` = the source has this symbol and interval but not that far back ("INTERVAL 5m ONLY AVAILABLE FOR THE LAST 60 DAYS").
    Like `unsupported` it is not an outage (no circuit-breaker strike); the next source in the hierarchy gets a go.
    """

    def __init__(self, kind: K.ProviderKind, message: str = ""):
        super().__init__(message or kind)
        self.kind = kind


class Throttled(ProviderError):
    """OpenTerm's OWN rate limiter had no slot in time: the source was never asked, so it is not down.

    Same kind as a real 429 (the next source still gets a go), but the circuit breaker ignores it (`router.Health.fail`). Before this,
    opening a workspace with ten charts used up the Yahoo budget, and the eleventh request marked Yahoo DOWN for every panel."""

    def __init__(self, message: str = ""):
        super().__init__(K.RATE_LIMITED, message)


CONNECT_TIMEOUT_S = 5.0  # a host that does not even open a connection by now is not going to answer; the read timeout stays per source


class Provider:
    """Base adapter. Subclasses set the class attributes and implement the capabilities they list."""

    name: str = ""
    label: str = ""
    capabilities: frozenset[str] = frozenset()
    markets: str = ""
    """Human-readable coverage, shown on the SOURCES screen."""
    terms: str = ""
    """Attribution / terms-of-use note, shown on the SOURCES screen."""
    rate: tuple[float, int] = (5.0, 10)
    """Token bucket (requests/second, burst)."""
    headers: ClassVar[dict[str, str]] = {}
    timeout: float = 6.0
    intraday_days: dict[str, int] | None = None
    """How many days back each minute/hour candle length reaches, e.g. {"5m": 60}. None = not declared (daily-only sources, or
    sources that do not enforce a limit yet): the limits report (`Router.history_limits`) ignores them."""
    max_wait: float = 2.0
    """Longest wait for a rate-limit slot before failing over. Queueing for a moment beats an error: with the old 0.25 s a workspace of
    ten panels got PROVIDER DOWN from a healthy source. Sources with one slot per few seconds raise it further."""

    def __init__(self, http: httpx.AsyncClient, source: str | None = None, fixture: bool = False):
        self.http = http
        self.bucket = TokenBucket(*self.rate)
        self.source = source or self.name
        # True when this adapter replays recorded answers (fixture mode). Set by providers.build(); adapters whose
        # behaviour differs offline (labels, clocks, sockets) read it instead of guessing from the text of `source`.
        self.fixture = fixture

    def supports(self, capability: str, symbol: str | None = None) -> bool:
        return capability in self.capabilities

    def why_down(self) -> str | None:
        """A human reason shown beside a fallback from this source (e.g. "KITE LOGIN EXPIRED"); None = no special reason."""
        return None

    async def _request(self, url: str, params: dict[str, Any] | None, timeout: float | None, body: Any = None) -> httpx.Response:
        """GET, or POST of a JSON `body` when one is given."""
        try:
            await self.bucket.acquire(self.max_wait)
        except RateLimited as e:
            raise Throttled(str(e)) from e
        read_s = timeout or self.timeout
        limits = httpx.Timeout(read_s, connect=min(read_s, CONNECT_TIMEOUT_S))
        try:
            if body is None:
                try:
                    r = await self.http.get(url, params=params, headers=self.headers, timeout=limits)
                except (httpx.RemoteProtocolError, httpx.ReadError) as e:
                    if "StreamReset" in str(e):
                        raise  # the host is there and refused this request: asking again would only double the refused calls
                    # Connections are kept open between fetches (main.py KEEPALIVE_S). The host may close one at the very moment it is
                    # reused; a GET changes nothing on the server, so asking again on a new connection is safe. Once only.
                    r = await self.http.get(url, params=params, headers=self.headers, timeout=limits)
            else:
                r = await self.http.post(url, params=params, json=body, headers=self.headers, timeout=limits)
            # A site may point a name such as "WEO:latest" at the edition of the day. One step, and only inside the same https
            # host: a redirect must never carry a request (and its key) to a server this adapter was not written for.
            to = r.next_request
            if body is None and to is not None and to.url.scheme == "https" and to.url.host == r.url.host:
                r = await self.http.send(to)
        except httpx.TimeoutException as e:
            raise ProviderError(K.UNAVAILABLE, "timeout") from e
        except httpx.HTTPError as e:
            raise ProviderError(K.UNAVAILABLE, type(e).__name__) from e
        if r.status_code == 404:
            raise ProviderError(K.NOT_FOUND, "404")
        if r.status_code == 429:
            raise ProviderError(K.RATE_LIMITED, "429 from upstream")
        if r.status_code in (401, 403):
            raise ProviderError(K.UNAVAILABLE, f"{r.status_code} (blocked or needs auth)")
        if r.status_code >= 400:
            raise ProviderError(K.UNAVAILABLE, f"HTTP {r.status_code}")
        return r

    async def get_json(self, url: str, params: dict[str, Any] | None = None, timeout: float | None = None) -> Any:
        r = await self._request(url, params, timeout)
        try:
            return orjson.loads(r.content)
        except orjson.JSONDecodeError as e:
            raise ProviderError("unavailable", "non-JSON response (bot check?)") from e

    async def post_json(self, url: str, body: Any, timeout: float | None = None, params: dict[str, Any] | None = None) -> Any:
        r = await self._request(url, params, timeout, body)
        try:
            return orjson.loads(r.content)
        except orjson.JSONDecodeError as e:
            raise ProviderError("unavailable", "non-JSON response (bot check?)") from e

    async def get_bytes(self, url: str, params: dict[str, Any] | None = None, timeout: float | None = None) -> bytes:
        return (await self._request(url, params, timeout)).content

    @staticmethod
    def now() -> float:
        return time.time()

    async def quotes(self, symbols: list[str]) -> list[Quote]:
        raise ProviderError("unsupported")

    async def history(self, symbol: str, range_: str, interval: str) -> Bars:
        raise ProviderError("unsupported")

    async def search(self, query: str) -> list[SearchHit]:
        raise ProviderError("unsupported")

    async def profile(self, symbol: str) -> Profile:
        raise ProviderError("unsupported")

    async def news_top(self) -> dict:
        """{"items": [NewsItem], "failed": [feed names that did not answer]}"""
        raise ProviderError("unsupported")

    async def news_pool(self, section: str | None) -> dict:
        """Headlines from the curated feed table: {"pool": [(Feed, [NewsItem])], "failed": [names], "missing": [names not in yet], "total": n}"""
        raise ProviderError("unsupported")

    async def news_symbol(self, symbol: str) -> dict:
        raise ProviderError("unsupported")

    async def news_keyword(self, query: str) -> dict:
        raise ProviderError("unsupported")

    async def movers(self) -> Movers:
        raise ProviderError("unsupported")

    async def crypto(self, vs: str) -> list[Coin]:
        raise ProviderError("unsupported")

    async def probe(self) -> None:
        """Cheap liveness check; raises ProviderError when unhealthy."""
        raise NotImplementedError
