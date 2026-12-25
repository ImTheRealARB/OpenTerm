"""India: company accounts (FA) from Yahoo, the NSE screener list (EQS MARKET=IN) and the missing newest daily close.

Every fixture is a real answer recorded 2026-12-25 by scripts/record_india.py (the screener trimmed to 365 rows).
"""

import copy
import json
import re
from pathlib import Path

import pytest

from openterm.providers.base import ProviderError
from openterm.providers.fixtures import FIXTURES
from openterm.providers.screener import COLUMNS
from openterm.providers.sec import US_ONLY
from openterm.providers.tradingview import INDIA_COLS, RATIOS, india_from_scan, nse_symbol
from openterm.providers.yahoo import bars_from_chart
from openterm.providers.yahoo_statements import (
    YahooStatementsProvider,
    in_rupees,
    query,
    statements_from_body,
)
from openterm.research.valuation import Fin, _flow_parts


def raw(name: str):
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))["body"]


def accounts(name: str) -> dict:
    return statements_from_body(name, raw(f"yahoo_fa_{name}_ns"), "yahoo_fa", 0.0)


def line(d: dict, view: str, stmt: str, key: str) -> dict:
    return next(r for r in d[view]["statements"][stmt] if r["key"] == key)


# --- the newest daily bar --------------------------------------------------------------------
def chart():
    return copy.deepcopy(raw("yahoo_chart_reliance_1mo_1d_noclose")["chart"]["result"][0])


def closes(result, interval="1d"):
    return bars_from_chart(result, "1mo", interval, "yahoo", 0.0).c


def test_newest_bar_gets_the_session_price():
    r = chart()
    assert r["indicators"]["quote"][0]["close"][-1] is None  # what Yahoo really sent
    bars = bars_from_chart(r, "1mo", "1d", "yahoo", 0.0)
    assert bars.c[-1] == r["meta"]["regularMarketPrice"] == 1228.8
    assert bars.adj[-1] == 1228.8  # the newest bar has nothing to adjust for
    assert r["indicators"]["quote"][0]["close"][-1] is None  # the provider's answer itself is not edited


def test_newest_bar_stays_empty_when_the_price_is_from_another_day_or_outside_the_range():
    other_day = chart()
    other_day["meta"]["regularMarketTime"] += 86_400
    assert closes(other_day)[-1] is None
    outside = chart()
    outside["meta"]["regularMarketPrice"] = 9999.0
    assert closes(outside)[-1] is None
    no_price = chart()
    del no_price["meta"]["regularMarketPrice"]
    assert closes(no_price)[-1] is None


def test_a_gap_in_the_middle_is_never_filled():
    r = chart()
    r["indicators"]["quote"][0]["close"][3] = None
    assert closes(r)[3] is None


# --- company accounts ------------------------------------------------------------------------
def test_accounts_of_a_rupee_company():
    d = accounts("reliance")
    assert d["currency"] == "INR" and d["A"]["notes"] == d["Q"]["notes"] == []
    # An Indian fiscal year is named after the year it ends in: the year to 31 March 2026 is FY2026.
    assert [(p["label"], p["end"]) for p in d["A"]["periods"]][:2] == [("FY2026", "2026-03-31"), ("FY2025", "2025-03-31")]
    assert d["Q"]["periods"][0]["label"] == "Q2 FY2027"  # July to September 2026
    revenue = line(d, "A", "IS", "revenue")
    assert revenue["values"][0] == 10_572_190_000_000 and revenue["unit"] == "INR"
    assert line(d, "A", "IS", "eps_diluted")["unit"] == "INR/shares"
    # Yahoo writes capex as a negative cash flow; the row is a positive payment and FCF is computed from it.
    ocf, capex, fcf = (line(d, "A", "CF", k)["values"][0] for k in ("operating_cf", "capex", "fcf"))
    assert capex > 0 and fcf == ocf - capex


def test_infosys_reports_in_dollars_and_says_so():
    d = accounts("infy")
    assert d["currency"] == "USD"
    assert {r["unit"] for v in "AQ" for s in d[v]["statements"].values() for r in s} == {"USD", "USD/shares", "shares"}


def test_years_in_another_currency_are_left_out_with_a_note():
    d = accounts("hcltech")
    assert d["currency"] == "INR"
    assert "2022-03-31" not in [p["end"] for p in d["A"]["periods"]]
    assert d["A"]["notes"] == ["PERIODS NOT SHOWN BECAUSE THEY ARE NOT IN INR: 2022-03-31 (USD)"]
    assert d["Q"]["notes"] == []  # every quarter is in rupees


def test_missing_lines_stay_blank():
    bank = accounts("hdfcbank")
    assert set(line(bank, "A", "IS", "operating_income")["values"]) == {None}
    assert set(line(accounts("reliance"), "Q", "CF", "fcf")["values"]) == {None}  # no quarterly cash flow at Yahoo


def test_unknown_company_and_broken_answer():
    with pytest.raises(ProviderError) as none:
        statements_from_body("ZZ.NS", {"timeseries": {"result": [{"meta": {"type": ["annualNetIncome"]}}], "error": None}}, "s", 0.0)
    assert none.value.kind == "not_found"
    with pytest.raises(ProviderError) as broken:
        statements_from_body("ZZ.NS", {"unexpected": 1}, "s", 0.0)
    assert broken.value.kind == "unavailable"


def test_request_ends_near_today():
    # Yahoo answers 200 with every series EMPTY when period2 is decades ahead (tried 2026-12-25 with the year 2100).
    assert query(1_798_000_000.4)["period2"] == "1798000000"


def test_only_indian_listings_are_asked():
    p = YahooStatementsProvider.__new__(YahooStatementsProvider)
    assert p.supports("fundamentals", "TCS.NS") and p.supports("fundamentals", "TCS.BO")
    assert not p.supports("fundamentals", "AAPL") and not p.supports("fundamentals", "VOD.L") and not p.supports("quotes", "TCS.NS")


def test_api_fa_for_india(client):
    r = client.get("/api/fa", params={"symbol": "HCLTECH.NS", "period": "A"})
    assert r.status_code == 200
    d = r.json()["data"]
    assert d["source"].startswith("yahoo_fa") and (d["currency"], d["period"]) == ("INR", "A") and len(d["notes"]) == 1
    # A company Yahoo has nothing on is "no statements", never "US filers only": that would be the wrong reason.
    miss = client.get("/api/fa", params={"symbol": "ZZZZZZ.NS"})
    assert miss.status_code == 404 and miss.json()["error"] != US_ONLY


def test_calculators_put_dollar_accounts_into_rupees(client):
    """Infosys: the share trades in INR, the accounts are in USD. Every calculator must see one currency, and say which rate it used."""
    fa = client.get("/api/fa", params={"symbol": "INFY.NS", "period": "A"}).json()["data"]
    assert fa["currency"] == "USD"  # FA itself keeps showing what the company reported
    usd = next(r for r in fa["statements"]["IS"] if r["key"] == "revenue")["values"][0]
    gf = client.get("/api/fund/gf", params={"symbol": "INFY.NS", "metric": "REVENUE"})
    assert gf.status_code == 200, gf.text[:300]
    note = next(n for n in gf.json()["data"]["notes"] if "CONVERTED FROM USD" in n)
    rate = float(note.split("RATE, ")[1].split(",")[0])
    assert 50 < rate < 150 and gf.json()["data"]["sections"][0]["rows"][0]["value"] == pytest.approx(usd * rate, rel=1e-3)
    for path in ("dcf", "wacc"):
        d = client.get(f"/api/valuation/{path}", params={"symbol": "INFY.NS", "erp": 6, "basis": "current"}).json()["data"]
        assert any("CONVERTED FROM USD" in n for n in d["notes"]), path
        found = {f["input"]: f for f in d["found"]}
        assert "India 10Y" in found["risk_free_rate"]["source"], path  # a rupee cash flow needs a rupee rate


def test_growth_is_the_companys_own_not_the_exchange_rates():
    d = accounts("infy")
    row = lambda x: next(r for r in x["A"]["statements"]["IS"] if r["key"] == "revenue")["values"]
    before, after = row(d), row(in_rupees(d, 90.0))
    assert after[0] == pytest.approx(before[0] * 90) and after[0] / after[1] == pytest.approx(before[0] / before[1])
    shares = next(r for r in in_rupees(d, 90.0)["A"]["statements"]["IS"] if r["key"] == "shares_diluted")["values"][0]
    assert 3e9 < shares < 5e9  # a count is never multiplied by a rate


def test_scores_work_for_a_company_and_refuse_a_bank(client):
    r = client.get("/api/fund/score", params={"symbol": "INFY.NS"})
    assert r.status_code == 200, r.text[:300]
    got = {x["name"]: x["score"] for x in r.json()["data"]["sections"][0]["rows"]}
    assert got["PIOTROSKI F (0-9)"] is not None and got["ALTMAN Z'' (NON-MANUFACTURERS)"] is not None
    bank = client.get("/api/fund/score", params={"symbol": "HDFCBANK.NS"})
    assert bank.status_code == 404 and "BANK" in bank.json()["error"]


# --- the NSE list ----------------------------------------------------------------------------
@pytest.mark.parametrize(("tv", "yahoo"), [
    ("RELIANCE", "RELIANCE.NS"), ("M&M", "M&M.NS"), ("BAJAJ_AUTO", "BAJAJ-AUTO.NS"), ("EMBASSY.RR", "EMBASSY.NS"),
    ("BHARTIARTL.E1", None), ("", None),
])
def test_nse_symbols(tv, yahoo):
    assert nse_symbol(tv) == yahoo


def test_india_list():
    body = raw("tv_india_screener_trimmed")
    d = india_from_scan(body, "tradingview", 0.0)
    assert (d["market"], d["currency"]) == ("IN", "INR")
    symbols = [r[0] for r in d["rows"]]
    assert len(symbols) == len(set(symbols)) == d["count"] > 300
    # Each row's figures are its own: checked against the raw answer by ticker, not by position.
    src = dict(zip(INDIA_COLS, next(x["d"] for x in body["data"] if x["d"][0] == "TCS"), strict=True))
    row = dict(zip(COLUMNS, next(r for r in d["rows"] if r[0] == "TCS.NS"), strict=True))
    assert row["last"] == src["close"] and row["mcap"] == src["market_cap_basic"]
    assert d["fund"]["fields"] == list(RATIOS)
    assert dict(zip(RATIOS, d["fund"]["rows"]["TCS.NS"], strict=True))["PE"] == round(src["price_earnings_ttm"], 2)


def test_browser_reads_the_ratios_in_the_order_they_are_sent():
    """The rows carry no names, so a different order in the browser would show P/B as P/E without any error."""
    ts = (Path(__file__).resolve().parents[2] / "frontend/src/functions/eqsFilter.ts").read_text(encoding="utf-8")
    fields = re.search(r"export const FUND_FIELDS = \[(.*?)\]", ts).group(1)
    assert re.findall(r'"(\w+)"', fields) == list(RATIOS)


def test_api_screener_market(client):
    us, india = client.get("/api/screener").json()["data"], client.get("/api/screener", params={"market": "in"}).json()["data"]
    assert us["market"] == "US" and "fund" not in us
    assert india["market"] == "IN" and all(r[0].endswith(".NS") for r in india["rows"])
    bad = client.get("/api/screener", params={"market": "XX"})
    assert bad.status_code == 400 and "UNKNOWN MARKET" in bad.json()["error"]


def test_last_twelve_months_from_five_quarters():
    """Yahoo keeps five quarters. The year's first half then follows from the year itself: 100 = Q1 + Q2 + 27 + 28."""
    def fin(ends: list[str], values: list[float]) -> Fin:
        return Fin({"periods": [{"end": e, "label": e} for e in ends], "statements": {"IS": [{"key": "revenue", "values": values}]}})

    year = fin(["2026-03-31"], [100.0])
    quarters = fin(["2026-09-30", "2026-06-30", "2026-03-31", "2025-12-31", "2025-09-30"], [31.0, 30.0, 28.0, 27.0, 24.0])
    fy, ytd, prior = _flow_parts(year, quarters, lambda f, i: f.v("revenue", i))
    assert (fy, ytd, prior) == (100.0, 61.0, 45.0) and fy + ytd - prior == 31 + 30 + 28 + 27
    gap = fin(["2026-09-30", "2026-06-30", "2026-03-31", "2025-09-30"], [31.0, 30.0, 28.0, 24.0])  # December is missing: no answer
    assert _flow_parts(year, gap, lambda f, i: f.v("revenue", i))[0] is None


def test_past_pe_never_uses_a_result_before_it_could_be_known(client):
    d = client.get("/api/fund/gf", params={"symbol": "RELIANCE.NS", "metric": "PE"}).json()["data"]
    assert d["sections"][0]["rows"] and "2026-03" in {r["period"] for r in d["sections"][0]["rows"]}
    periods = in_rupees(accounts("reliance"), None)["A"]["periods"]
    assert periods[0]["end"] == "2026-03-31" and periods[0]["filed"] == "2026-05-30"
