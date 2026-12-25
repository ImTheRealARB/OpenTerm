"""Indian market screens: the parsers and the screens on real NSE and TradingView recordings (scripts/record_nse.py, 24 Dec 2026)."""

import json
from datetime import date
from pathlib import Path

import pytest

from openterm.india import parse
from openterm.providers.base import ProviderError
from openterm.providers.nse_site import OFF
from openterm.providers.tradingview import sectors_from_scan

FX = Path(__file__).parent / "fixtures"


def text(name: str) -> str:
    return (FX / name).read_text(encoding="utf-8")


def body(name: str):
    return json.loads(text(name))


# --- parsers ---------------------------------------------------------------------------------------------------------------------------
def test_delivery_reads_shares_kept_and_leaves_an_unreported_figure_empty():
    when, rows = parse.delivery(text("nse_delivery.csv"))
    assert when == date(2026, 12, 24)
    close, chg, volume, kept, share, value = rows["20MICRONS"]
    assert (close, volume, kept, share) == (167.17, 24684, 17561, 0.7114)
    assert chg == pytest.approx(167.17 / 169.98 - 1) and value == pytest.approx(41.42e5)
    assert rows["21STCENMGM"][3:5] == [None, None]  # the BE series prints "-": unknown, not zero


def test_shareholding_reads_both_layouts_as_the_same_ratio():
    new = parse.shareholding(text("nse_shp_INFY_0.xml"))
    assert new["promoters"] == pytest.approx(0.139) and new["foreign"] == pytest.approx(0.2744) and new["domestic"] == pytest.approx(0.4285)
    assert new["funds"] == pytest.approx(0.2296)
    # the older files write 14.6 where the new ones write 0.146, and name their contexts differently
    row = '<a:ShareholdingAsAPercentageOfTotalNumberOfShares contextRef="{}" x="1">{}</a:ShareholdingAsAPercentageOfTotalNumberOfShares>'
    old = parse.shareholding("".join(row.format(k, v) for k, v in (
        ("ShareholdingPatternI", 100), ("ShareholdingOfPromoterAndPromoterGroupI", 14.6), ("MutualFundsOrUtiI", 20.45), ("InstitutionsForeignI", 32.88))))
    assert old["promoters"] == pytest.approx(0.146) and old["funds"] == pytest.approx(0.2045) and old["foreign"] == pytest.approx(0.3288)
    assert old["domestic"] is None  # not in the file: unknown


def test_largest_holders_are_organisations_only():
    kinds = {h["kind"] for h in parse.shareholding(text("nse_shp_INFY_0.xml"))["holders"]}
    assert "MUTUAL FUND" in kinds and kinds <= set(parse._OWNERS.values())


def test_quarters_skip_filings_that_are_not_quarter_ends():
    rows = parse.shareholding_index(body("nse_shareholding_INFY.json"))
    assert rows[0]["date"] == "2026-09-30" and rows[0]["promoters"] == pytest.approx(0.139)
    assert "2025-12-04" not in {r["date"] for r in rows} and len({r["date"] for r in rows}) == len(rows)


@pytest.mark.parametrize("url", [
    "https://evil.example/corporate/xbrl/a.xml", "http://nsearchives.nseindia.in/corporate/xbrl/a.xml", "https://nsearchives.nseindia.in/corporate/xbrl/../../x.xml",
    "https://nsearchives.nseindia.in.evil.example/corporate/xbrl/a.xml", "https://user@evil.example/corporate/xbrl/a.xml", "", None])
def test_only_nse_archive_files_are_ever_fetched(url):
    assert parse.archive_path(url) is None


def test_flows_are_rupees_and_an_incomplete_table_is_refused():
    f = parse.flows(body("nse_fiidii.json"))
    assert f["date"] == "2026-12-24" and f["fii"]["net"] == pytest.approx(-1855.15e7) and f["dii"]["net"] == pytest.approx(2211.2e7)
    with pytest.raises(ProviderError):
        parse.flows(body("nse_fiidii.json")[:1])


def test_deals_and_an_empty_day():
    rows = parse.deals(text("nse_block.csv"))
    assert rows[0]["symbol"] == "DIVISLAB.NS" and rows[0]["value"] == pytest.approx(68025 * 12888.0)
    assert parse.deals("Date,Symbol,Security Name,Client Name,Buy/Sell,Quantity Traded,Trade Price / Wght. Avg. Price\nNO RECORDS,,,,,,\n") == []


def test_participants_net_positions():
    when, rows = parse.participants(text("nse_participant_oi.csv"))
    fii = next(r for r in rows if "FII" in r["who"])
    assert when == "2026-12-24" and fii["fut_net"] == 49073 - 160330 and fii["long_share"] == pytest.approx(49073 / (49073 + 160330))


def test_insiders_mark_only_market_trades():
    rows = parse.insiders(body("nse_pit_INFY.json"))
    assert {r["how"] for r in rows if r["market"]} <= {"Market Sale", "Market Purchase"} and any(not r["market"] for r in rows)


def test_sector_return_weighs_companies_by_size_at_the_start():
    # 100 -> 200 (+100%) and 100 -> 100 (0%): the pair went from 200 to 300, which is +50%. Weighing by today's size would say +67%.
    rows = sectors_from_scan({"data": [{"d": ["Finance", "Major Banks", 200, 100, *[0] * 5]}, {"d": ["Finance", "Major Banks", 100, 0, None, *[0] * 4]}]})
    assert rows[0]["1D"] == pytest.approx(0.5) and rows[0]["1W"] == 0 and rows[0]["count"] == 2


# --- screens ----------------------------------------------------------------------------------------------------------------------------
def get(client, path: str, status: int = 200) -> dict:
    r = client.get(f"/api/india/{path}")
    assert r.status_code == status, r.text[:300]
    return r.json()


def sec(d: dict, sid: str) -> dict:
    return next(s for s in d["data"]["sections"] if s["id"] == sid)


def test_movers_carry_the_delivery_share(client):
    d = get(client, "movers")["data"]
    assert set(d["tables"]) == {"GAINERS", "LOSERS", "ACTIVE", "DOLLAR"} and d["currency"] == "INR"
    pcts = [r["change_pct"] for r in d["tables"]["GAINERS"]]
    assert pcts == sorted(pcts, reverse=True) and all(r["symbol"].endswith(".NS") for r in d["tables"]["GAINERS"])
    assert "24 Dec 2026" in d["note"] and any(r["delivery"] for rows in d["tables"].values() for r in rows)


def test_holders_show_quarters_and_funds(client):
    d = get(client, "holders?symbol=INFY.NS")
    row = sec(d, "quarters")["rows"][0]
    assert row["who"].startswith("PROMOTERS") and row["q0"] == pytest.approx(0.139) and sec(d, "big")["rows"][0]["owns"] > 0.01


def test_filings_can_be_searched(client):
    every, some = get(client, "filings?symbol=INFY.NS"), get(client, "filings?symbol=INFY.NS&q=joint venture")
    n = len(sec(some, "all")["rows"])
    assert 0 < n < len(sec(every, "all")["rows"]) and sec(some, "all")["rows"][0]["url"].startswith("https://nsearchives.nseindia.in/")


def test_flows_deals_events_delivery_futures_sectors(client):
    assert sec(get(client, "flows"), "cash")["rows"][0]["fii"] < 0
    assert all("VALIANT" in r["client"] for r in sec(get(client, "deals?q=valiant"), "block")["rows"])
    assert sec(get(client, "events?q=TCS"), "results")["rows"][0]["date"] == "2027-01-12"
    assert get(client, "delivery?symbol=20MICRONS.NS")["data"]["headline"][0]["value"] == "71.1%"
    assert len(sec(get(client, "futures"), "shares")["rows"]) == 11
    for m in ("IN", "US"):
        assert len(sec(get(client, f"sectors?market={m}"), "sectors")["rows"]) >= 10


def test_risk_flags(client):
    d = get(client, "risk?symbol=BANDHANBNK.NS")["data"]
    assert any("F&O BAN" in f["text"] for f in d["flags"])
    adani = get(client, "risk?symbol=ADANIENT.NS")["data"]
    assert [f["level"] for f in adani["flags"]] == ["info"] and "0.8%" in adani["flags"][0]["text"] and not adani["missing"]


def test_pages_off_says_how_to_turn_them_on_and_files_still_work(client):
    nse = client.app.state.service.router.providers["nse_site"]
    nse.pages_on = False
    assert get(client, "holders?symbol=INFY.NS", 503)["error"] == OFF
    assert sec(get(client, "flows"), "positions")["rows"] and OFF in sec(get(client, "flows"), "cash")["note"]
    risk = get(client, "risk?symbol=BANDHANBNK.NS")["data"]
    assert risk["checked"] == ["F&O BAN"] and len(risk["missing"]) == 2


def test_nse_setting_is_off_until_chosen(client):
    svc = client.app.state.service
    nse = svc.router.providers["nse_site"]
    nse.fixture = False  # as in a live run
    svc.india.apply_settings({})
    assert nse.pages_on is False
    assert client.put("/api/settings", json={"settings": {"nse": True}}).status_code == 200 and nse.pages_on is True
    assert client.put("/api/settings", json={"settings": {"nse": "yes"}}).status_code == 400


def test_option_chain_without_kite(client):
    r = client.get("/api/deriv/omon", params={"symbol": "^NSEI"})
    assert r.status_code == 200, r.text[:300]
    d = r.json()["data"]
    h = {x["label"]: x["value"] for x in d["headline"]}
    assert h["SPOT"] == "25,280.40" and h["EXPIRY"] == "2026-12-29"
    calls = next(s for s in d["sections"] if s["id"] == "calls")["rows"]
    assert any(c["oi_chg"] for c in calls) and "UST" not in h["RATE"]


def test_non_indian_symbols_never_reach_nse(client):
    nse = client.app.state.service.router.providers["nse_site"]
    assert not nse.supports("option_chain", "AAPL") and nse.supports("option_chain", "RELIANCE.NS") and nse.supports("option_chain", "^NSEI")
    get(client, "holders?symbol=AAPL", 400)
