"""JRNL TAX: Indian capital gains per lot. The expected figures are worked out by hand in the comments."""

import pytest

from openterm.journal import tax

HEADER = "symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time\n"


def fill(n, day, side, qty, price, symbol="TCS.NS", fee=0.0, ccy="INR"):
    return {"id": n, "ts": float(n), "time": f"{day}T10:00:00", "symbol": symbol, "side": side, "qty": qty, "price": price, "fee": fee, "currency": ccy}


def test_the_oldest_shares_are_sold_first_and_each_lot_gets_its_own_row():
    got = tax.gains([fill(1, "2024-01-10", "buy", 10, 100), fill(2, "2025-06-01", "buy", 10, 200), fill(3, "2025-07-01", "sell", 15, 300, fee=15)])
    assert [(r["type"], r["qty"], r["cost"], r["value"], r["fees"], r["gain"]) for r in got["rows"]] == [
        ("Long term", 10, 1000, 3000, 10, 1990), ("Short term", 5, 1000, 1500, 5, 495)]
    assert not got["missing"]


@pytest.mark.parametrize(("sold", "kind"), [("2025-01-10", "Short term"), ("2025-01-11", "Long term")])
def test_long_term_needs_more_than_twelve_months(sold, kind):
    assert tax.gains([fill(1, "2024-01-10", "buy", 1, 100), fill(2, sold, "sell", 1, 110)])["rows"][0]["type"] == kind


def test_shares_bought_and_sold_the_same_day_are_intraday_and_leave_the_old_shares_alone():
    got = tax.gains([fill(1, "2024-01-10", "buy", 10, 100), fill(2, "2025-07-01", "sell", 4, 310), fill(3, "2025-07-01", "buy", 4, 300), fill(4, "2025-08-01", "sell", 10, 320)])
    assert [(r["type"], r["qty"], r["gain"]) for r in got["rows"]] == [("Intraday", 4, 40), ("Long term", 10, 2200)]


def test_bought_on_nse_and_sold_on_bse_is_a_delivery():
    got = tax.gains([fill(1, "2025-05-01", "buy", 5, 100), fill(2, "2025-07-01", "sell", 5, 120, "TCS.BO")])
    assert [(r["type"], r["gain"]) for r in got["rows"]] == [("Short term", 100)]


def test_a_sale_without_a_purchase_is_never_given_a_cost():
    got = tax.gains([fill(1, "2025-05-01", "buy", 5, 100), fill(2, "2025-07-01", "sell", 50, 12)])  # a 1:10 split
    assert [r["qty"] for r in got["rows"]] == [5]
    assert [(r["qty"], r["cost"], r["gain"]) for r in got["missing"]] == [(45, None, None)]


def test_other_markets_are_left_out():
    got = tax.gains([fill(1, "2025-05-01", "buy", 5, 100, "AAPL", ccy="USD"), fill(2, "2025-06-01", "sell", 5, 120, "AAPL", ccy="USD"), fill(3, "2025-06-01", "buy", 50, 12, "NIFTY25JUNFUT")])
    assert got == {"rows": [], "missing": [], "other": 3}


@pytest.mark.parametrize(("short", "long", "want"), [
    (100_000, 225_000, 32_500),  # 20% of 1,00,000 + 12.5% of (2,25,000 - 1,25,000)
    (-50_000, 225_000, 6_250),  # the short-term loss lowers the long-term gain: 12.5% of (1,75,000 - 1,25,000)
    (100_000, -80_000, 20_000),  # a long-term loss does not lower short-term gains
    (-10_000, -10_000, 0)])
def test_estimate(short, long, want):
    assert tax.estimate(2026, short, long)["tax"] == pytest.approx(want)


def test_no_estimate_for_a_year_with_unknown_rates():
    assert tax.estimate(2024, 1, 1) is None and tax.estimate(2027, 1, 1) is None


def test_the_financial_year_starts_in_april():
    from datetime import date

    assert (tax.fy(date(2026, 3, 31)), tax.fy(date(2026, 4, 1)), tax.fy_name(2025), tax.fy_name(2099)) == (2025, 2026, "2025-26", "2099-00")


def test_the_report_from_an_imported_zerodha_file(client):
    empty = client.get("/api/journal/tax").json()["data"]
    assert not empty["sections"] and "JRNL IMPORT" in empty["notes"][0]
    text = HEADER + "TCS,INE467B01029,2024-01-10,NSE,EQ,EQ,buy,false,10,100,1,1,2024-01-10T10:00:00\n" \
        "TCS,INE467B01029,2025-07-01,NSE,EQ,EQ,sell,false,10,300,2,2,2025-07-01T10:00:00\n" \
        "TCS,INE467B01029,2026-05-01,NSE,EQ,EQ,sell,false,3,300,3,3,2026-05-01T10:00:00\n"
    assert client.post("/api/journal/import", json={"text": text}).status_code == 200
    newest = client.get("/api/journal/tax").json()["data"]
    assert newest["headline"][0]["value"].startswith("2026-27") and [s["id"] for s in newest["sections"]] == ["summary", "lots", "missing"]
    data = client.get("/api/journal/tax?year=2025-26").json()["data"]
    row = data["sections"][1]["rows"][0]
    assert (row["type"], row["gain"], row["days"]) == ("Long term", 2000, 538) and "PURCHASES ARE MISSING" in row["check"]
    assert data["notes"][0].startswith("NOT TAX ADVICE") and any("NO CHARGES" in n for n in data["notes"])
    assert client.get("/api/journal/tax?year=2025-27").status_code == 400
