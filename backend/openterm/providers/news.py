"""News headlines: publisher RSS feeds (market top stories), Yahoo's per-symbol headline RSS, and
keyword search (Bing News RSS, then the GDELT DOC API). Headlines and links only; articles open on the publisher's site.

XML is parsed with the stdlib: Python 3.12 bundles Expat >= 2.6, which is not vulnerable to the
billion-laughs and quadratic-blowup attacks, and ElementTree never fetches external entities.
"""

import asyncio
import hashlib
import html
import logging
import re
import time
import xml.etree.ElementTree as ET
from datetime import UTC, datetime, tzinfo
from email.utils import parsedate_to_datetime
from typing import ClassVar, NamedTuple
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

import httpx
import orjson

from ..config import load_yaml
from ..models import NewsItem
from ..news_tags import feed_selected, normalize_title
from .base import NEWS_KEYWORD, NEWS_POOL, NEWS_SYMBOL, NEWS_TOP, Provider, ProviderError
from .http import UA
from .news_feeds import FEEDS as FEED_TABLE
from .news_feeds import Feed

log = logging.getLogger("openterm.news")

# About eight hours of top stories on a normal weekday. At the old 200, one busy afternoon pushed the morning off the list.
MAX_ITEMS = 500
FEED_TIMEOUT = 6.0  # seconds per feed: a slow feed is reported as not answering, it never holds the others up
# Feeds asked at the same moment. Opening 60 secure connections at once kept the server from answering anything else for up to 1 s
# (measured 2026-12-30, about half of that at 12), and the feeds are in just as fast: about 4 s for all of them either way.
MAX_AT_ONCE = 12
# An answer waits this long for the feeds, then goes out with what has arrived. With 70 feeds one is nearly always slow, and waiting
# for it would make every first open take FEED_TIMEOUT. The slow ones finish in the background and are in the next answer.
ANSWER_WAIT_S = 2.5
# How long one feed's answer is reused; breaking feeds (Feed.fast) are asked again sooner. Both are a little shorter than the 30 / 60 s
# the finished lists are kept (service.py): with equal times a rebuild would find 59 s old feeds and show the same stories twice as long.
CACHE_S, FAST_CACHE_S = 50.0, 25.0
MAX_PER_FEED = 50
SUMMARY_LEN = 300
RSS_ACCEPT = "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.5"

_TAG = re.compile(r"<[^>]+>")
_WS = re.compile(r"\s+")
_GDELT_PUNCT = re.compile(r"\s+([:?!,;.])")


def clean(text: str | None, limit: int = SUMMARY_LEN) -> str:
    """Plain text from a feed field: tags dropped, entities decoded, whitespace collapsed, capped."""
    if not text:
        return ""
    s = _WS.sub(" ", html.unescape(_TAG.sub(" ", text))).strip()
    return s if len(s) <= limit else s[: limit - 1].rstrip() + "…"


def item_id(url: str) -> str:
    return hashlib.sha1(url.encode("utf-8")).hexdigest()[:16]


INDIA = ZoneInfo("Asia/Kolkata")


def rfc822(s: str | None, clock: tzinfo = UTC) -> float | None:
    """`clock` is the publisher's own clock, for a date that names no zone."""
    if not s:
        return None
    try:
        d = parsedate_to_datetime(s.strip())
    except (TypeError, ValueError):
        try:  # SEBI sends "05 Nov 2026 18:00:02 +0530" (no weekday), which the email parser refuses
            d = datetime.strptime(s.strip(), "%d %b %Y %H:%M:%S %z")
        except ValueError:
            return None
    # No story is from the future: a feed that meant another clock is capped at "now".
    return min((d if d.tzinfo else d.replace(tzinfo=clock)).timestamp(), time.time())


def domain(url: str) -> str | None:
    host = urlsplit(url).hostname or ""
    return host.removeprefix("www.") or None


ATOM = "{http://www.w3.org/2005/Atom}"
DC_DATE = "{http://purl.org/dc/elements/1.1/}date"
RSS1 = "{http://purl.org/rss/1.0/}"  # RSS 1.0 (RDF) puts its elements in this namespace: BIS publishes its feeds this way (Phase 32 RES)


def iso8601(s: str | None) -> float | None:
    """Atom / Dublin Core dates ("2026-11-05T11:39:42+00:00", also with a trailing Z)."""
    if not s:
        return None
    try:
        d = datetime.fromisoformat(s.strip())
    except ValueError:
        return None
    return (d if d.tzinfo else d.replace(tzinfo=UTC)).timestamp()


def _entries(root: ET.Element):
    """(title, url, date text, summary) for each RSS 2.0 <item>, RSS 1.0 <item> or Atom <entry>."""
    for it in root.iter("item"):
        yield it.findtext("title"), (it.findtext("link") or "").strip(), (it.findtext("pubDate") or it.findtext(DC_DATE)), it.findtext("description")
    for it in root.iter(RSS1 + "item"):
        yield it.findtext(RSS1 + "title"), (it.findtext(RSS1 + "link") or "").strip(), it.findtext(DC_DATE), it.findtext(RSS1 + "description")
    for en in root.iter(ATOM + "entry"):
        # Atom puts the URL in an attribute; prefer the rel="alternate" (or unlabelled) link.
        link = next((lk.get("href", "") for lk in en.findall(ATOM + "link") if lk.get("rel", "alternate") == "alternate"), "")
        yield (en.findtext(ATOM + "title"), link.strip(), en.findtext(ATOM + "published") or en.findtext(ATOM + "updated"),
               en.findtext(ATOM + "summary"))


def parse_rss(content: bytes, publisher: str | None, source: str, clock: tzinfo = UTC) -> list[NewsItem]:
    """RSS 2.0 items or Atom entries. `publisher` None means "use each link's domain" (aggregated feeds)."""
    try:
        root = ET.fromstring(content)
    except ET.ParseError:
        # Some feeds declare UTF-8 but contain stray cp1252 bytes: keep what decodes.
        try:
            root = ET.fromstring(content.decode("utf-8", errors="replace"))
        except ET.ParseError as e:
            raise ProviderError("unavailable", "feed is not XML (bot check or outage?)") from e
    out: list[NewsItem] = []
    for raw_title, url, date, summary in _entries(root):
        title = clean(raw_title)
        if not title or not url.startswith(("https://", "http://")):
            continue
        out.append(NewsItem(
            id=item_id(url), title=title, url=url, publisher=publisher or domain(url),
            published=rfc822(date, clock) or iso8601(date), summary=clean(summary) or None,
            source=source,
        ))
        if len(out) >= MAX_PER_FEED:
            break
    return out


def merge(items: list[NewsItem], cap: int | None = MAX_ITEMS) -> list[NewsItem]:
    """Newest first, one entry per URL (and per identical headline), at most `cap` of them (None = all, for counting words)."""
    seen: set[str] = set()
    out = []
    for i in sorted(items, key=lambda x: x.published or 0, reverse=True):
        title_key = normalize_title(i.title)  # case / punctuation differences do not make a new story
        if i.url in seen or title_key in seen:
            continue
        seen.update((i.url, title_key))
        out.append(i)
    return out[:cap]


def configured_feeds() -> list[Feed]:
    """The feed table, or the user's own list when config.yaml has `news: feeds:` (those all count as top stories)."""
    custom = (load_yaml().get("news") or {}).get("feeds")
    if not custom:
        return list(FEED_TABLE)
    return [Feed(str(f["name"]).upper(), str(f["url"]), ("markets",), "WORLD", (), False) for f in custom if f.get("name") and f.get("url")]


class _Answer(NamedTuple):
    """What one feed said last."""

    at: float  # when it was asked
    items: list[NewsItem]  # its last good headlines
    digest: bytes  # fingerprint of the bytes those came from
    error: str | None  # why the last request failed (None = it worked)


class RssProvider(Provider):
    name = "rss"
    label = "Publisher RSS feeds"
    capabilities = frozenset({NEWS_TOP, NEWS_POOL})
    terms = "Headlines, teasers and links from each publisher's public RSS feed. Articles open on the publisher's site."
    rate = (100.0, 100)  # dozens of feeds fetched at once, each on its own host: a shared 5/s bucket would starve them
    headers: ClassVar[dict[str, str]] = {"User-Agent": UA, "Accept": RSS_ACCEPT}

    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self.feeds = configured_feeds()
        self.top = [f for f in self.feeds if f.top]  # feeds from config.yaml are all "markets", so all of them count
        self.markets = f"{len(self.feeds)} curated feeds (tech, markets, India, official, commodities, crypto), {len(self.top)} of them in the top stories"
        self._answers: dict[str, _Answer] = {}  # url -> the feed's latest answer
        self._slots = asyncio.Semaphore(MAX_AT_ONCE)
        self._asking: dict[str, asyncio.Task[None]] = {}  # url -> the request under way, shared by every caller

    async def _ask(self, feed: Feed) -> None:
        """Asks one feed and stores the outcome. Never raises: a failure is stored too, next to the last good headlines."""
        old = self._answers.get(feed.url)
        try:
            try:
                raw = await self._read(feed)
            except ProviderError as e:
                if not isinstance(e.__cause__, httpx.TransportError):
                    raise  # the publisher answered and said no: asking again at once would only repeat that
                raw = await self._read(feed)  # the line dropped (Wi-Fi can pause for seconds): once more on a new connection
            digest = hashlib.sha1(raw).digest()
            # Most answers are the same bytes as a minute ago. Reading the XML again would only burn processor time.
            items = old.items if old and old.digest == digest else parse_rss(
                raw, feed.name, self.source, INDIA if feed.region == "IN" else UTC)  # RBI writes Indian time and does not say so
            answer = _Answer(time.time(), items, digest, None)
        except Exception as e:  # noqa: BLE001 - any failure is this feed's alone: logged here and named in the answer
            log.warning("feed %s failed: %s", feed.name, e)
            answer = _Answer(time.time(), old.items if old else [], old.digest if old else b"", str(e) or type(e).__name__)
        self._answers[feed.url] = answer

    async def _read(self, feed: Feed) -> bytes:
        async with self._slots:  # the time limit starts when the feed is asked, not while it waits for its turn
            r = await self._request(feed.url, None, FEED_TIMEOUT)
        if r.has_redirect_location:  # not followed. Without this the "moved" page itself was read as the feed ("not XML")
            raise ProviderError("unavailable", f"moved to {r.headers['location'].split('?')[0]}")
        return r.content

    def _start(self, feed: Feed) -> asyncio.Task[None] | None:
        """The request for this feed, or None when its stored answer is still young enough. HOME asks for five sections at once and
        they share feeds: every caller waits for the same request, so a feed is asked once."""
        if (task := self._asking.get(feed.url)) is not None:
            return task
        have = self._answers.get(feed.url)
        if have and time.time() - have.at < (FAST_CACHE_S if feed.fast else CACHE_S):
            return None
        self._asking[feed.url] = task = asyncio.create_task(self._ask(feed))
        task.add_done_callback(lambda _: self._asking.pop(feed.url, None))
        return task

    async def _fetch_all(self, feeds: list[Feed]) -> tuple[list[tuple[Feed, list[NewsItem]]], list[str], list[str]]:
        """All feeds at once: (headlines per feed, names of the feeds whose last request failed, names of the feeds still missing).

        A feed that fails keeps its last good headlines on the list (each shows its own time) and is named as not answering, so stories
        do not vanish and return whenever a publisher drops one request. "Missing" is a feed that has not answered even once yet."""
        if tasks := [t for f in feeds if (t := self._start(f)) is not None]:
            await asyncio.wait(tasks, timeout=ANSWER_WAIT_S)
        found: list[tuple[Feed, list[NewsItem]]] = []
        failed: list[str] = []
        missing: list[str] = []
        for feed in feeds:
            answer = self._answers.get(feed.url)
            if answer is None:
                missing.append(feed.name)
                continue
            if answer.error:
                failed.append(feed.name)
            if answer.items or not answer.error:
                found.append((feed, answer.items))
        return found, failed, missing

    async def _gather(self, feeds: list[Feed]) -> dict:
        """{"pool": [(Feed, headlines)], "failed": [names], "missing": [names], "total": n}. An answer with missing feeds is incomplete:
        the service marks it stale, so the screens ask again a moment later and get the rest."""
        found, failed, missing = await self._fetch_all(feeds)
        while missing and not any(items for _, items in found):
            # Nothing at all within the short wait (a slow line, or the app has just started): wait on, but only until something is in.
            # This ends: every request has its own time limit, and one that failed is no longer "missing".
            found, failed, missing = await self._fetch_all(feeds)
        if not any(items for _, items in found):
            raise ProviderError("unavailable", f"no feed answered ({', '.join(failed) or 'none matched'})")
        return {"pool": found, "failed": failed, "total": len(feeds), "missing": missing}

    async def news_top(self) -> dict:
        out = await self._gather(self.top)
        return {**out, "items": merge([i for _, items in out.pop("pool") for i in items])}

    async def news_pool(self, section: str | None) -> dict:
        """Every feed of the section (all feeds when None), kept with its feed so the caller can filter on feed tags."""
        return await self._gather([f for f in self.feeds if feed_selected(f, section)])

    async def probe(self) -> None:
        parse_rss(await self.get_bytes(self.top[0].url, timeout=FEED_TIMEOUT), None, self.source)


class YahooRssProvider(Provider):
    name = "yahoo_rss"
    label = "Yahoo Finance headline RSS (unofficial)"
    capabilities = frozenset({NEWS_SYMBOL})
    markets = "Per-symbol headlines, mostly US listings; sparse for other markets"
    terms = "Unofficial feed; personal use. Links go to the original publishers."
    rate = (4.0, 8)
    headers: ClassVar[dict[str, str]] = {"User-Agent": UA, "Accept": RSS_ACCEPT}

    async def news_symbol(self, symbol: str) -> dict:
        content = await self.get_bytes(
            "https://feeds.finance.yahoo.com/rss/2.0/headline", {"s": symbol, "region": "US", "lang": "en-US"}
        )
        items = parse_rss(content, None, self.source)
        if not items:
            raise ProviderError("not_found", "no headlines")
        return {"items": merge(items), "failed": []}

    async def probe(self) -> None:
        await self.news_symbol("SPY")


def bing_target(url: str) -> str:
    """The article's own address. Bing's feed links go through its click counter (bing.com/news/apiclick.aspx?...&url=<article>&...)."""
    parts = urlsplit(url)
    if not (parts.hostname or "").endswith("bing.com") or not parts.path.endswith("/apiclick.aspx"):
        return url
    target = (parse_qs(parts.query).get("url") or [""])[0]
    return target if target.startswith(("https://", "http://")) else url


BING_CLOCK = ZoneInfo("America/Los_Angeles")


def bing_time(ts: float | None) -> float | None:
    """Bing's feed writes US Pacific time but labels it GMT. Checked 2026-12-22 against the publishers' own timestamps: exactly 7 h early
    in summer, 8 h in winter. So the clock reading is kept and the zone replaced."""
    if ts is None:
        return None
    fixed = datetime.fromtimestamp(ts, UTC).replace(tzinfo=BING_CLOCK).timestamp()
    return fixed if fixed <= time.time() else ts  # a story from the future means the label was right after all


_LEGAL_FORM = re.compile(r"[\s,]+(?:limited|ltd)\.?$", re.IGNORECASE)


def short_name(name: str) -> str:
    """A company's name without "Limited" or "Ltd" at the end."""
    return _LEGAL_FORM.sub("", name.strip())


def name_query(name: str) -> str:
    """The search words for a company's headlines: its name as one phrase, without "Limited" (news writes "Tata Steel").
    A one-word name can be an ordinary word (Trent, Eternal), so "shares" is added to keep the search on the stock market."""
    short = short_name(name).replace('"', "")
    return f'"{short}"' if " " in short else f'"{short}" shares'


def mentions_company(item: NewsItem, name: str, ticker: str) -> bool:
    """Is this headline (or its teaser) about the company? The name must be there as a phrase, or the ticker in capitals (TCS, ITC).
    A one-word name can be an ordinary word (Trent, Eternal), so it counts only with its capital letter, and only in the headline."""
    short = short_name(name)
    text = f"{item.title} {item.summary or ''}"
    one_word = " " not in short
    if short and re.search(rf"\b{re.escape(short)}\b", item.title if one_word else text, 0 if one_word else re.IGNORECASE):
        return True
    return len(ticker) >= 3 and re.search(rf"\b{re.escape(ticker)}\b", item.title) is not None


class BingNewsProvider(Provider):
    """Keyword search, asked before GDELT because it usually answers in about half a second (GDELT: 5-15 s, often 429)."""

    name = "bing_news"
    label = "Bing News search RSS (unofficial)"
    capabilities = frozenset({NEWS_KEYWORD})
    markets = "Keyword search over worldwide news; about 12-25 headlines per search"
    terms = "Public RSS feed for personal, non-commercial use in a feed reader. Links go to the original publishers."
    rate = (2.0, 6)  # Bing publishes no limit; one search is two calls, so this allows about one search a second
    timeout = 8.0
    headers: ClassVar[dict[str, str]] = {"User-Agent": UA, "Accept": RSS_ACCEPT}

    async def _page(self, query: str, **extra: str) -> list[NewsItem]:
        # "+" means "must contain". Without it Bing answers big names (NVIDIA, GOLD, TESLA) with an empty feed.
        query = query if query.startswith(("+", "-")) else f"+{query}"
        content = await self.get_bytes("https://www.bing.com/news/search", {"q": query, "format": "rss", **extra})
        out = []
        for i in parse_rss(content, None, self.source):
            url = bing_target(i.url)
            # The id and publisher were made from the click-counter link: rebuild both from the real address.
            out.append(i.model_copy(update={"id": item_id(url), "url": url, "publisher": domain(url), "published": bing_time(i.published)}))
        return out

    async def news_keyword(self, query: str) -> dict:
        # One answer holds only about 12 headlines, so two pages are asked side by side. Do not use Bing's `qft` date sort or
        # date range here: with them the feed ignores the search words and returns unrelated stories.
        first, second = await asyncio.gather(self._page(query), self._page(query, first="13"))
        items = merge([*first, *second])
        if not items:
            raise ProviderError("not_found", "no articles")
        return {"items": items, "failed": []}

    async def probe(self) -> None:
        await self._page("markets")


def gdelt_time(s: str | None) -> float | None:
    try:
        return datetime.strptime(s or "", "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC).timestamp()
    except ValueError:
        return None


class GdeltProvider(Provider):
    name = "gdelt"
    label = "GDELT DOC 2.0 API"
    capabilities = frozenset({NEWS_KEYWORD, NEWS_SYMBOL})
    markets = "Keyword search over worldwide online news, last 7 days, English"
    terms = "Free, no key. GDELT asks for at most one request every 5 s. Often slow (5-15 s)."
    rate = (0.2, 1)
    max_wait = 6.0  # a second search inside 5 s waits for its slot instead of failing
    timeout = 20.0
    headers: ClassVar[dict[str, str]] = {"User-Agent": UA, "Accept": "application/json"}

    async def _search(self, query: str) -> dict:
        content = await self.get_bytes("https://api.gdeltproject.org/api/v2/doc/doc", {
            "query": f"{query} sourcelang:english", "mode": "artlist", "maxrecords": 50, "format": "json",
            "sort": "datedesc", "timespan": "7d",
        })
        if content.lstrip()[:20].lower().startswith(b"please limit"):
            raise ProviderError("rate_limited", "GDELT: one request every 5 s")
        try:
            body = orjson.loads(content)
        except orjson.JSONDecodeError as e:
            raise ProviderError("unavailable", "non-JSON response") from e
        items = [
            NewsItem(
                id=item_id(a["url"]), title=_GDELT_PUNCT.sub(r"\1", clean(a.get("title"))), url=a["url"],
                publisher=a.get("domain") or domain(a["url"]), published=gdelt_time(a.get("seendate")),
                source=self.source,
            )
            for a in (body.get("articles") or [] if isinstance(body, dict) else [])
            if str(a.get("url", "")).startswith(("https://", "http://")) and a.get("title")
        ]
        if not items:
            raise ProviderError("not_found", "no articles")
        return {"items": merge(items), "failed": []}

    async def news_keyword(self, query: str) -> dict:
        return await self._search(query)

    async def news_symbol(self, symbol: str) -> dict:
        base = re.split(r"[.=\-]", symbol.lstrip("^"))[0]
        if len(base) < 3:  # GDELT rejects very short keywords, and they would match everything
            raise ProviderError("not_found", "symbol too short for a keyword search")
        return await self._search(f'"{base}"')

    async def probe(self) -> None:
        return None  # one request per 5 s: never spend it on a health check
