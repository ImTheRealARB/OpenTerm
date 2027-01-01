"""My calendar (CAL), the fund ranking (MF RANK) and news trends (N TRENDS). Recorded answers only."""

from datetime import date
from types import SimpleNamespace

import pytest

from openterm.my_calendar import company_rows, local_day
from openterm.news_trends import trends
from openterm.world import mfrank

NOW = 1_800_000_000.0


# --- fund ranking ------------------------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize(("raw", "want"), [
    ("Open Ended Schemes(Equity Schemes - Large Cap Fund)", "Large Cap Fund"),
    ("Open Ended Schemes ( Equity Scheme - Multi Cap Fund )", "Multi Cap Fund"),
    ("Open Ended Schemes(Hybrid Scheme - Equity Savings)", "Equity Savings Fund"),  # the old and the new name of one category
    ("Open Ended Schemes(Hybrid Schemes - Equity Savings Fund)", "Equity Savings Fund"),
    ("Open Ended Schemes(Exchange Traded Funds (ETFs) - Gold ETF)", None),
    ("Close Ended Schemes(ELSS)", None),
    (None, None),
])
def test_fund_categories_are_read_from_the_file(raw, want):
    assert mfrank.category(raw) == want


def test_only_direct_growth_funds_are_ranked_and_returns_are_per_year():
    cols = ["code", "isin", "isin_reinv", "name", "plan", "option", "nav", "date", "category", "amc"]
    row = lambda code, plan, option, nav: [code, None, None, f"Fund {code}", plan, option, nav, "2026-10-16", 0, 0]
    table = {"cols": cols, "cats": ["Open Ended Schemes(Equity Schemes - Large Cap Fund)"], "rows": [
        row("1", "Direct Plan", "Growth", 133.1), row("2", "Regular Plan", "Growth", 120.0), row("3", "Direct Plan", "IDCW", 20.0), row("4", "Direct Plan", "Growth", 0.0)]}
    funds = mfrank.growth_direct(table)
    assert [f["code"] for f in funds] == [1]
    f = mfrank.rank(funds, {"y3": {1: 100.0}, "y1": {1: 121.0}, "m6": {1: 13.31}})[0]
    assert f["y3"] == pytest.approx(0.10) and f["y1"] == pytest.approx(0.10)
    assert f["y5"] is None and f["m6"] is None  # too young; and a tenfold price is a changed face value, not a return


def test_the_ranking_route_uses_the_archive_and_skips_a_holiday(client):
    d = client.get("/api/world/mfrank?q=contra").json()["data"]
    rows = d["sections"][0]["rows"]
    by = {r["name"]: r for r in rows}
    assert [r["y3"] for r in rows if r["y3"] is not None] == sorted((r["y3"] for r in rows if r["y3"] is not None), reverse=True)
    # 15 October 2021 was a holiday (Dussehra): the five year column comes from the 14th instead of staying empty.
    assert by["SBI CONTRA FUND"]["y5"] is not None and by["Bandhan Contra Fund"]["y3"] is None
    assert all(r["code"].isdigit() for r in rows)
    every = client.get("/api/world/mfrank").json()["data"]["sections"][0]["rows"]
    assert "Contra Fund" in {r["category"] for r in every}
    assert client.get("/api/world/mfrank?q=zzz").status_code == 404


# --- my calendar -------------------------------------------------------------------------------------------------------------------------
def test_an_announced_meeting_replaces_the_estimate():
    today = date(2026, 12, 25)
    mine = {"TCS.NS": "HOLD", "AAPL": "WATCH"}
    dates = [{"symbol": "TCS.NS", "name": "TCS", "results": 1799748000, "estimated": True, "dividend": None},
             {"symbol": "AAPL", "name": "Apple", "results": 1801170000, "estimated": True, "dividend": 1798761600}]
    meetings = [{"date": "2027-01-11", "symbol": "TCS.NS", "name": "TCS", "what": "Financial Results"}, {"date": "2027-01-11", "symbol": "OTHER.NS", "name": "X", "what": "Dividend"}]
    rows = company_rows(dates, meetings, mine, today)
    assert [(r["date"], r["symbol"], r["sure"]) for r in rows] == [("2027-01-01", "AAPL", "announced"), ("2027-01-11", "TCS.NS", "announced"), ("2027-01-28", "AAPL", "estimate")]
    assert rows[1]["mine"] == "HOLD" and rows[1]["days"] == 17


def test_the_day_is_the_day_at_the_exchange():
    after_close_in_new_york = 1801180800  # 2027-01-29 00:00 UTC is still the evening of the 28th there
    assert local_day(after_close_in_new_york, "AAPL") == date(2027, 1, 28)
    assert local_day(after_close_in_new_york, "TCS.NS") == date(2027, 1, 29)


def test_calendar_route_reads_watchlists_and_portfolios(client):
    empty = client.get("/api/calendar").json()["data"]
    assert "Add a company to a watchlist" in empty["sections"][0]["note"]  # shown where the table would be
    ud = client.app.state.userdata
    client.portal.call(ud.save_watchlist, "MAIN", ["AAPL", "TCS.NS", "^NSEI"])
    d = client.get("/api/calendar").json()["data"]
    rows = d["sections"][0]["rows"]
    assert {(r["symbol"], r["what"]) for r in rows} >= {("AAPL", "Results"), ("AAPL", "Dividend is paid")}
    assert any(r["symbol"] == "TCS.NS" and "Board meeting" in r["what"] for r in rows)  # NSE's own date, not the estimate
    assert any(r["days"] >= 0 for r in d["sections"][1]["rows"])


# --- news trends -------------------------------------------------------------------------------------------------------------------------
def story(title: str, hours_ago: float, publisher: str):
    return SimpleNamespace(title=title, published=NOW - hours_ago * 3600, publisher=publisher, source="rss", url=title)


def test_a_new_topic_beats_an_everyday_one():
    pubs = ["A", "B", "C", "D", "E"]
    items = [story(f"Regulator in Paris fines Acme Motors over brakes case {n}", 2 + n, p) for n, p in enumerate(pubs)]
    items += [story(f"Shares of Globex slip again on day {n}", 3 + n, p) for n, p in enumerate(pubs)]
    items += [story(f"Shares of Globex slip again on day {n + 20}", 30 + n, p) for n, p in enumerate(pubs * 4)]
    rows, recent, before = trends(items, NOW)
    topics = [r["topic"] for r in rows]
    assert (recent, before) == (10, 20)
    assert any("Acme" in t or "Paris" in t for t in topics) and not any("Globex" in t for t in topics)
    assert all(t.lower() not in ("shares", "day", "slip", "brakes") for t in topics)  # ordinary words are not topics


def test_one_outlet_repeating_itself_is_not_a_trend():
    items = [story(f"Our editor meets Zorblax again in part {n}", 1 + n, "ONE PAPER") for n in range(8)]
    assert trends(items, NOW)[0] == []


def test_trends_route(client):
    r = client.get("/api/news/trends")
    assert r.status_code == 200 and r.json()["data"]["sections"][0]["id"] == "topics"
