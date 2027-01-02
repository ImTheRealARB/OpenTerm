"""Yahoo keeps the last price of a share's OLD symbol for ever after moving it to a new one (ABSMARINE.NS: 329.00 of July 2024, real price 248.05).
OpenTerm must never show such a price. Real answers, recorded 2027-01-02 in fixtures/yahoo_frozen_quote.json."""

import copy
import json
from pathlib import Path

import httpx
import pytest

from openterm.providers.yahoo import YahooProvider, successor

REC = json.loads((Path(__file__).parent / "fixtures" / "yahoo_frozen_quote.json").read_text(encoding="utf-8"))
OLD, NEW, LONDON, NORMAL = "ABSMARINE.NS", "ABSMARINE-SM.NS", "SPSC.L", "RELIANCE.NS"


class Yahoo:
    """Replays the recording and counts the requests. `moved=False`: Yahoo has no new symbol. `bars`: the status of the daily bars request."""

    def __init__(self, moved=True, bars=200, spark=200):
        self.rec, self.moved, self.bars, self.spark, self.asked = copy.deepcopy(REC), moved, bars, spark, []

    def __call__(self, request):
        path, q = request.url.path, dict(request.url.params)
        self.asked.append(path.rsplit("/", 1)[-1])
        if path.endswith("/spark"):
            want = set(q["symbols"].split(",")) - (set() if self.moved else {NEW})
            found = [r for r in self.rec["spark"]["spark"]["result"] if r["symbol"] in want]
            return httpx.Response(self.spark, json={"spark": {"result": found, "error": None}})
        if "/chart/" in path:
            return httpx.Response(self.bars, json=self.rec["chart"].get(path.rsplit("/", 1)[-1], {"chart": {"result": None, "error": {"description": "no data"}}}))
        if "/quoteSummary/" in path:
            return httpx.Response(200, json=self.rec["summary"])
        return httpx.Response(200, text="crumb")  # fc.yahoo.com and getcrumb


async def ask(yahoo, *symbols, times=1):
    async with httpx.AsyncClient(transport=httpx.MockTransport(yahoo)) as http:
        p = YahooProvider(http)
        for _ in range(times):
            quotes = await p.quotes(list(symbols))
        return {q.symbol: q for q in quotes}


async def test_a_moved_share_shows_the_price_of_its_new_symbol():
    q = (await ask(Yahoo(), OLD))[OLD]  # still under the name that was asked for
    assert (q.price, q.prev_close) == (248.05, 234.65)
    assert q.change_pct == pytest.approx(5.71, abs=0.01)
    assert (q.high_52w, round(q.low_52w, 2)) == (360.0, 143.05)  # of the year, not the day's range Yahoo sends for the new symbol


async def test_without_a_new_symbol_the_price_comes_from_the_daily_bars():
    q = (await ask(Yahoo(moved=False), OLD))[OLD]
    assert (round(q.price, 2), round(q.prev_close, 2), q.volume) == (248.05, 234.65, 12500)
    assert q.market_time > 1_798_700_000  # 1 January 2027, not July 2024


async def test_before_the_open_there_is_no_bar_and_the_old_price_is_still_caught():
    yahoo = Yahoo()
    for r in yahoo.rec["spark"]["spark"]["result"]:
        r["response"][0]["timestamp"] = []
        r["response"][0]["indicators"]["quote"][0]["close"] = []
    assert (await ask(yahoo, OLD))[OLD].price == 248.05


async def test_an_old_price_that_cannot_be_checked_is_left_out():
    assert await ask(Yahoo(moved=False, bars=500), OLD) == {}


async def test_the_one_by_one_way_is_checked_too():
    got = await ask(Yahoo(spark=404), OLD)  # the batch request refused: one chart request per share
    assert round(got[OLD].price, 2) == 248.05


async def test_a_share_that_only_did_not_trade_keeps_its_price():
    # Yahoo fills this London share's empty days with 1.70 (pounds) while its price is 170 (pence): the bars must not win.
    assert (await ask(Yahoo(), LONDON))[LONDON].price == 170.0


async def test_ordinary_shares_cost_no_extra_request_and_a_repair_is_kept():
    yahoo = Yahoo()
    assert (await ask(yahoo, NORMAL, times=2))[NORMAL].price == 1230.7
    assert yahoo.asked == ["spark", "spark"]
    yahoo = Yahoo()
    await ask(yahoo, OLD, LONDON, times=3)
    assert yahoo.asked.count("spark") == 4  # one a round, and one for the new symbols
    assert yahoo.asked.count(OLD) == yahoo.asked.count(LONDON) == 1


async def test_company_figures_worked_out_from_an_old_price_are_blank():
    async with httpx.AsyncClient(transport=httpx.MockTransport(Yahoo())) as http:
        p = await YahooProvider(http).profile(OLD)
    assert p.name == "ABS Marine Services Limited"
    assert p.market_cap is None  # Yahoo says 8.08 billion: the price of July 2024 times the shares
    assert p.high_52w == 360.0


def test_where_a_share_moves_to():
    assert [successor(s) for s in (OLD, NEW, "448780.KS", "AAPL", "^NSEI", "7203.T")] == [NEW, None, "448780.KQ", None, None, None]
