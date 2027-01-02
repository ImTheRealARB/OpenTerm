"""FA's deeper views: the parsers, the sums and the endpoint, on real answers recorded by scripts/record_deep.py (2 Jan 2027)."""

import json
import time
from pathlib import Path

import pytest

from openterm.deep import records, scan, tables
from openterm.ratelimit import TokenBucket

FX = Path(__file__).parent / "fixtures"
CR = 1e7  # one crore


def body(name: str):
    return json.loads((FX / name).read_text(encoding="utf-8"))


def filing(part: str) -> str:
    return next(text for path, text in body("nse_deep_ABSMARINE.json")["files"].items() if part in path)


def row(t: dict, label: str, group: str | None = None) -> list:
    return next(r["v"] for r in t["rows"] if r["label"] == label and (group is None or r.get("group") == group))


# --- what is read from a filing -----------------------------------------------------------------------------------------------------------
def test_a_year_end_filing_gives_the_half_year_and_the_year():
    got = records.from_nse(filing("1695633"))
    spans = {r["months"]: r for r in got["periods"]}
    assert set(spans) == {6, 12} and got["lender"] is False
    year = spans[12]
    # the figures Screener.in shows for the same year: sales 319, operating profit 149, net profit 81 crore, 32.59 per share
    assert round(year["sales"] / CR) == 319 and round(year["op"] / CR) == 149 and round(year["net"] / CR) == 81 and year["eps"] == pytest.approx(32.59)


def test_every_column_adds_up_to_the_reported_profit_and_both_sides_of_the_balance_sheet_match():
    for path, text in body("nse_deep_ABSMARINE.json")["files"].items():
        if "/SHP_" in path:
            continue
        for r in records.from_nse(text)["periods"]:
            assert r["sales"] - r["expenses"] + r["other_inc"] - r["interest"] - r["dep"] == pytest.approx(r["pbt"], abs=1)
            if r.get("total"):
                t = tables.balance([r], "nse_site", "INR", False)
                sides = [x["v"][0] for x in t["rows"] if x["level"] == 2 and x["v"][0] == pytest.approx(r["total"], abs=1)]
                assert len(sides) == 2, path


def test_a_wrong_start_date_in_a_filing_is_read_from_its_second_copy_or_left_out():
    text = '<in-x:DateOfStartOfReportingPeriod contextRef="OneD">2025-01-01</in-x:a><in-x:DateOfEndOfReportingPeriod contextRef="OneD">2025-12-31</in-x:a><in-x:RevenueFromOperations contextRef="OneD">5</in-x:a>'
    good = '<xbrli:context id="OneD"><xbrli:startDate>2025-10-01</xbrli:startDate><xbrli:endDate>2025-12-31</xbrli:endDate></xbrli:context>'
    assert [r["months"] for r in records.from_nse(good + text)["periods"]] == [3]
    assert records.from_nse(text)["periods"] == []  # a quarter labelled as a year would be a false figure


def test_a_corrected_filing_replaces_the_first_one():
    new = {"data": [{"consolidated": "Consolidated", "qe_Date": "30-SEP-2026", "creation_Date": f"{d}-Nov-2026 10:00:00", "xbrl": f"{d}.xml"} for d in (12, 20, 14)]}
    assert records.nse_list([], new) == [{"end": "2026-09-30", "basis": "C", "url": "20.xml"}]


def test_owners_add_up_to_the_whole_company():
    h = records.holding(filing("SHP_1742182"))
    assert h["promoters"] == pytest.approx(0.6404, abs=1e-4) and h["promoters"] + h["public"] + (h["foreign"] or 0) + (h["domestic"] or 0) == pytest.approx(1, abs=0.01)
    assert h["count"] > 1000


# --- the world scan -----------------------------------------------------------------------------------------------------------------------
def test_symbols_of_many_countries_become_scan_tickers():
    for symbol, want in (("RELIANCE.NS", "NSE:RELIANCE"), ("M&M.NS", "NSE:M&M"), ("7203.T", "TSE:7203"), ("SHEL.L", "LSE:SHEL")):
        assert want in scan.tickers(symbol)
    assert any(t.endswith(":AAPL") for t in scan.tickers("AAPL"))


def test_the_scan_gives_twenty_years_and_every_ratio_by_group():
    got = scan.read_company(body("tv_deep_AAPL.json")["body"])
    assert len(got["A"]) == 20 and len(got["Q"]) == 32 and len(got["ratios"]) > 60
    assert {"group", "label", "kind", "now", "fq", "fy"} <= set(got["ratios"][0])


# --- the sums -----------------------------------------------------------------------------------------------------------------------------
def rec(year: int, **v) -> dict:
    return {"end": f"{year}-03-31", "months": 12, **v}


def test_return_on_equity_uses_the_average_of_the_year():
    t = tables.ratios([rec(2025, owners=8.0, net=8.0, equity=80.0, total=100.0), rec(2026, owners=10.0, net=10.0, equity=120.0, total=200.0)], "sec", False)
    assert row(t, "Return on equity (ROE)") == [pytest.approx(0.1), pytest.approx(0.1)]  # the first year has no start: 8/80, then 10/100


def test_roce_measures_every_year_the_same_way_and_says_so():
    base = {"equity": 100.0, "borrow": 0.0, "ebit": 20.0, "pbt": 18.0}
    full = tables.ratios([rec(2025, **base, interest=5.0), rec(2026, **base, interest=5.0)], "sec", False)
    assert row(full, "Return on capital employed (ROCE)")[1] == pytest.approx(0.23) and "operating income" not in full["note"]
    part = tables.ratios([rec(2025, **base, interest=5.0), rec(2026, **base)], "sec", False)
    assert row(part, "Return on capital employed (ROCE)") == [pytest.approx(0.2), pytest.approx(0.2)] and "operating income" in part["note"]


def test_a_missing_year_is_named_and_growth_does_not_jump_over_it():
    recs = [rec(2021, sales=100.0), rec(2023, sales=200.0)]
    assert "Mar 2022" in tables.gaps(recs)
    shown = tables.income("years", "P", recs, "nse_site", "INR", False)["rows"]
    assert not any(r["label"] == "Growth in a year" for r in shown)  # a row with nothing in it is left out


# --- the endpoint -------------------------------------------------------------------------------------------------------------------------
def finished(client, symbol: str, basis: str = "C") -> dict:
    """FA asks again until the filings are read; so does this."""
    client.app.state.service.india.nse.bucket = TokenBucket(1000, 1000)  # one request a second is for NSE itself, not for recordings
    for _ in range(100):
        r = client.get("/api/company/accounts", params={"symbol": symbol, "basis": basis})
        assert r.status_code == 200, r.text
        if not r.json()["data"]["loading"]:
            return r.json()
        time.sleep(0.05)
    raise AssertionError("still reading")


def test_an_indian_company_gets_its_filed_results(client):
    d = (finished(client, "ABSMARINE.NS"))["data"]
    t = {x["id"]: x for x in d["tables"]}
    assert d["source"] == "nse_site" and d["bases"] == ["C", "S"] and not d["nse_off"]
    assert t["parts"]["title"].startswith("Half-yearly") and t["years"]["source"] == "nse_site" and {"balance", "cash", "ratios", "long", "owners"} <= set(t)
    alone = (finished(client, "ABSMARINE.NS", "S"))["data"]
    assert {x["id"]: x for x in alone["tables"]}["years"]["rows"][0]["v"] != t["years"]["rows"][0]["v"]


def test_with_nse_off_the_page_says_so_and_uses_yahoo(client):
    client.app.state.service.india.nse.pages_on = False
    d = (finished(client, "ABSMARINE.NS"))["data"]
    assert d["nse_off"] and d["source"] == "yahoo_fa" and not any(t["source"] == "nse_site" for t in d["tables"])


def test_an_american_company_uses_sec_and_shows_return_on_equity(client):
    d = (finished(client, "AAPL"))["data"]
    assert d["source"] == "sec" and d["peers"]["rows"] and len(d["ratios"]) > 60
    ratios = next(t for t in d["tables"] if t["id"] == "ratios")
    assert row(ratios, "Return on equity (ROE)")[-1] is not None


def test_a_company_nobody_has_is_an_error_not_an_empty_page(client):
    r = client.get("/api/company/accounts", params={"symbol": "ZZZZNOPE"})
    assert r.status_code >= 400
