"""Headlines for Indian companies: ticker feeds hardly cover them, so the company's NAME is searched as well (`service._name_news`).
Made-up headlines from scripted sources; nothing here touches the network."""

import time

import pytest

from openterm.cache import Cache
from openterm.errors import DataError
from openterm.models import NewsItem, Profile
from openterm.news_tags import Filters
from openterm.pin import PIN
from openterm.providers.base import (
    NEWS_KEYWORD,
    NEWS_POOL,
    NEWS_SYMBOL,
    PROFILE,
    Provider,
    ProviderError,
)
from openterm.providers.news import name_query
from openterm.providers.news_feeds import FEEDS
from openterm.router import Router
from openterm.service import DataService


class Source(Provider):
    """A news source whose answer is a list of titles, or an error kind."""

    def __init__(self, name, answer, caps=NEWS_SYMBOL):
        self.name, self.capabilities = name, frozenset({caps})
        super().__init__(http=None)  # type: ignore[arg-type]
        self.answer, self.asked = answer, []

    async def _news(self, words):
        self.asked.append(words)
        if isinstance(self.answer, str):
            raise ProviderError(self.answer, "scripted")
        return {"items": [NewsItem(id=t, title=t, url=f"https://x.invalid/{t}", publisher="x", published=1.0 + i, source=self.name)
                          for i, t in enumerate(self.answer)], "failed": []}

    news_symbol = news_keyword = _news


class Profiles(Provider):
    name, capabilities = "prof", frozenset({PROFILE})

    def __init__(self, company):
        super().__init__(http=None)  # type: ignore[arg-type]
        self.company = company

    async def profile(self, symbol):
        if self.company is None:
            raise ProviderError("not_found", "no profile")
        return Profile(symbol=symbol, name=self.company, source="prof", as_of=time.time())


def make(ticker, search, gdelt="unavailable", company="Reliance Industries Limited"):
    t, s, g, p = Source("yahoo_rss", ticker), Source("bing_news", search, NEWS_KEYWORD), Source("gdelt", gdelt), Profiles(company)
    order = {NEWS_SYMBOL: ["yahoo_rss", "gdelt"], NEWS_KEYWORD: ["bing_news", "gdelt"], PROFILE: ["prof"]}
    return DataService(Router({x.name: x for x in (t, s, g, p)}, order), Cache(None)), t, s, g


def titles(env):
    return {i["title"] for i in env["data"]["items"]}


@pytest.mark.parametrize("name, words", [
    ("Reliance Industries Limited", '"Reliance Industries"'),
    ("HDFC Bank Ltd.", '"HDFC Bank"'),
    ("Titan Company Limited", '"Titan Company"'),
    ("Trent Limited", '"Trent" shares'),  # one ordinary word: keep the search on the stock market
    ("Limited Brands", '"Limited Brands"'),  # only a trailing legal form goes
])
def test_name_query(name, words):
    assert name_query(name) == words


async def test_an_indian_company_is_searched_by_name_and_slow_gdelt_is_not_asked():
    svc, ticker, search, gdelt = make("not_found", ["a", "b"])
    env = await svc.news(symbol="RELIANCE.NS")
    assert titles(env) == {"a", "b"} and env["source"] == "bing_news"
    assert search.asked == ['"Reliance Industries"'] and ticker.asked == ["RELIANCE.NS"] and gdelt.asked == []
    assert env["data"]["failed"] == []  # the ticker feed had nothing to say: that is not a failure


async def test_name_and_ticker_headlines_are_merged_and_a_failed_source_is_named():
    svc, *_ = make(["t"], ["n"])
    env = await svc.news(symbol="TCS.BO")
    assert titles(env) == {"t", "n"} and env["source"] == "bing_news+yahoo_rss"
    svc, *_ = make(["t"], "unavailable")
    env = await svc.news(symbol="TCS.NS")
    assert titles(env) == {"t"} and env["data"]["failed"] == ["BING_NEWS"]


async def test_nothing_anywhere_still_falls_through_the_usual_order():
    svc, _, _, gdelt = make("not_found", "not_found", gdelt=["g"])
    assert titles(await svc.news(symbol="RELIANCE.NS")) == {"g"} and gdelt.asked
    svc, *_ = make("not_found", "not_found", gdelt="not_found")
    with pytest.raises(DataError) as e:
        await svc.news(symbol="RELIANCE.NS")
    assert e.value.kind == "not_found"


async def test_without_a_name_the_ticker_feed_still_answers():
    svc, _, search, _ = make(["t"], ["n"], company=None)
    assert titles(await svc.news(symbol="RELIANCE.NS")) == {"t"} and search.asked == []


class Feeds(Provider):
    """The publisher feeds: two headlines, of which one is about the company, and a list of feeds that are not in yet."""

    name, capabilities = "rss", frozenset({NEWS_POOL})

    def __init__(self, missing):
        super().__init__(http=None)  # type: ignore[arg-type]
        self.missing = missing

    async def news_pool(self, section):
        items = [NewsItem(id=t, title=t, url=f"https://x.invalid/{t}", publisher="F", published=time.time(), source="rss")
                 for t in ("Reliance Industries raises $2 bn", "Monsoon arrives early")]
        return {"pool": [(FEEDS[0], items)], "failed": [], "missing": self.missing, "total": 1 + len(self.missing)}


def with_feeds(missing=()):
    svc, t, s, _ = make("not_found", ["n"])
    f = Feeds(list(missing))
    svc.router = Router({**{x.name: x for x in (t, s, Profiles("Reliance Industries Limited"))}, "rss": f},
                        {NEWS_SYMBOL: ["yahoo_rss"], NEWS_KEYWORD: ["bing_news"], PROFILE: ["prof"], NEWS_POOL: ["rss"]})
    return svc


async def test_an_indian_company_also_gets_its_headlines_from_the_indian_feeds():
    assert titles(await with_feeds().news(symbol="RELIANCE.NS")) == {"n", "Reliance Industries raises $2 bn"}


async def test_an_answer_with_feeds_still_to_come_is_marked_stale_so_the_screen_asks_again():
    market = Filters(section="markets")
    env = await with_feeds(["SLOW FEED"]).news(filters=market)
    assert env["stale"] is True and env["data"]["feeds_ok"] == 1 and env["data"]["feeds_total"] == 2
    assert (await with_feeds().news(filters=market))["stale"] is False


async def test_us_tickers_and_a_pinned_source_are_left_alone():
    svc, _, search, _ = make(["t"], ["n"], company="Apple Inc.")
    assert titles(await svc.news(symbol="AAPL")) == {"t"} and search.asked == []
    token = PIN.set("yahoo_rss")
    try:
        assert titles(await svc.news(symbol="RELIANCE.NS")) == {"t"} and search.asked == []
    finally:
        PIN.reset(token)


async def test_headlines_are_not_as_old_as_the_profile_that_gave_the_name():
    svc, *_ = make("not_found", ["a"])
    key = svc._scope("p:RELIANCE.NS")
    await svc.profile("RELIANCE.NS")
    value, _stored = svc.cache.mem[key][:2]
    svc.cache.mem[key] = (value, time.time() - 1000, *svc.cache.mem[key][2:])
    env = await svc.news(symbol="RELIANCE.NS")
    assert env["age_s"] < 5 and env["stale"] is False


async def test_cn_searches_an_indian_company_by_name_too_and_a_us_company_by_ticker_only():
    from openterm.research.service import Research

    svc, _, search, _ = make(["a"], ["b"])
    d = (await Research(svc).fn_cn("RELIANCE.NS"))["data"]
    assert {r["headline"] for r in d["sections"][0]["rows"]} == {"a", "b"} and d["source"] == "bing_news, yahoo_rss"
    svc, _, search, _ = make(["a"], ["b"])
    d = (await Research(svc).fn_cn("AAPL"))["data"]
    assert [r["headline"] for r in d["sections"][0]["rows"]] == ["a"] and search.asked == []
