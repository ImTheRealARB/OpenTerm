"""Phase 29 gaps, second pass: real filing dates for the live EQS formula fields, and CUST (customer concentration).

Fixtures are real SEC answers recorded by scripts/record_phase29_gaps2.py (trimmed to the filers fixture mode knows).
"""

from __future__ import annotations

import asyncio
import json
from datetime import date
from pathlib import Path

import pytest

from openterm.fund import service as fs
from openterm.fund import xbrlidx

FIX = Path(__file__).parent / "fixtures"


def _text(name: str) -> str:
    return json.loads((FIX / f"{name}.json").read_text(encoding="utf-8"))["text"]


# --- xbrl.idx: the EDGAR quarterly index of every filing that carries XBRL, with its filing date ------------------------------------


IDX = """Description:           XBRL Index of EDGAR Dissemination Feed
Last Data Received:    March 31, 2026


CIK|Company Name|Form Type|Date Filed|Filename
--------------------------------------------------------------------------------
320193|Apple Inc.|10-Q|2026-01-30|edgar/data/320193/0000320193-26-000006.txt
320193|Apple Inc.|8-K|2026-01-29|edgar/data/320193/0000320193-26-000005.txt
789019|MICROSOFT CORP|10-Q/A|2026-02-02|edgar/data/789019/0000950170-26-000010.txt
1000184|SAP SE|20-F|2026-02-26|edgar/data/1000184/0001104659-26-020058.txt
"""


def test_parse_xbrl_idx_keeps_periodic_reports_only():
    out = xbrlidx.parse(IDX)
    # 10-Q, 10-Q/A and 20-F are the reports XBRL frames take their values from; the 8-K (cover-page tags only) is dropped
    assert out == {"0000320193-26-000006": "2026-01-30", "0000950170-26-000010": "2026-02-02", "0001104659-26-020058": "2026-02-26"}


def test_parse_xbrl_idx_fails_loudly_on_a_changed_layout():
    with pytest.raises(ValueError, match="XBRL INDEX"):
        xbrlidx.parse("<html>Request Rate Threshold Exceeded</html>")


def test_index_quarters_run_from_the_years_q3_to_today():
    # CY2025 values: the earliest 10-K for them is filed in 2025 Q3 (June fiscal years), and a later 10-K can re-report them
    assert xbrlidx.quarters(2025, date(2026, 11, 30)) == [(2025, 3), (2025, 4), (2026, 1), (2026, 2), (2026, 3), (2026, 4)]
    assert len(xbrlidx.quarters(2019, date(2026, 11, 30))) == xbrlidx.MAX_QUARTERS  # capped: an old year never loads 30 indexes
    assert xbrlidx.quarters(2026, date(2026, 5, 1)) == []  # nothing for a year whose Q3 has not started


def test_closed_quarters_cache_long_and_the_current_one_a_day():
    assert xbrlidx.ttl(2026, 3, date(2026, 11, 30)) == xbrlidx.CLOSED_TTL
    assert xbrlidx.ttl(2026, 4, date(2026, 11, 30)) == xbrlidx.OPEN_TTL


def test_row_filed_is_the_latest_date_and_unknown_when_any_filing_is_missing():
    dates = {"a": "2026-01-30", "b": "2026-02-26"}
    assert xbrlidx.row_filed(["a", "b", None], dates) == "2026-02-26"
    assert xbrlidx.row_filed(["a", "zzz"], dates) is None  # the missing one could be the latest: never guess
    assert xbrlidx.row_filed([None], dates) is None


# --- fn_eqsfund: period end and FILED per screener row --------------------------------------------------------------------------


class _Svc:
    async def screener(self):
        return {"data": {"columns": ["symbol"], "rows": [["AAPL"], ["BRK/B"]]}}


class _Stub(fs.Fund):
    """Fund with the SEC frames, ticker map and xbrl.idx replaced by small dicts."""

    def __init__(self, index: dict[str, str] | Exception):
        super().__init__(_Svc())  # type: ignore[arg-type]
        self.index = index

    @property
    def sec(self):  # type: ignore[override]
        class _Sec:
            async def tickers_by_cik(self_inner):
                return {1: ["AAPL"], 2: ["BRK-B"]}

        return _Sec()

    async def concept_year(self, concept: str, year: int) -> dict:
        if year != 2025:
            return {}
        row = {"revenue": ("r1", 1000.0), "net_income": ("n1", 100.0), "operating_income": ("r1", 150.0),
               "equity": ("e1", 400.0), "liabilities": ("e1", 600.0)}[concept]
        out = {1: {"val": row[1], "end": "2025-09-27", "accn": row[0]}}
        if concept in ("revenue", "net_income"):
            out[2] = {"val": row[1] * 2, "end": "2025-12-31", "accn": "b1"}
        return out

    async def filed_dates(self, year: int) -> tuple[dict[str, str], list[str]]:
        if isinstance(self.index, Exception):
            return {}, [f"FILING DATES UNAVAILABLE: {self.index}"]
        return self.index, []


def test_eqsfund_rows_carry_period_end_and_filed_date():
    out = asyncio.run(_Stub({"r1": "2025-10-31", "n1": "2025-10-31", "e1": "2025-11-01", "b1": "2026-02-24"}).fn_eqsfund(year="2025"))["data"]
    assert out["end"] == {"AAPL": "2025-09-27", "BRK/B": "2025-12-31"}
    assert out["filed"] == {"AAPL": "2025-11-01", "BRK/B": "2026-02-24"}  # the latest filing among the row's values
    assert any("FILED = " in n for n in out["notes"])


def test_eqsfund_says_how_many_rows_have_no_filed_date():
    out = asyncio.run(_Stub({"b1": "2026-02-24"}).fn_eqsfund(year="2025"))["data"]
    assert out["filed"] == {"AAPL": None, "BRK/B": "2026-02-24"}
    assert any(n.startswith("1 ROW HAS NO FILED DATE") for n in out["notes"])


def test_eqsfund_index_failure_is_shown_not_hidden():
    out = asyncio.run(_Stub(RuntimeError("403 from SEC")).fn_eqsfund(year="2025"))["data"]
    assert out["rows"]["AAPL"] is not None and out["filed"]["AAPL"] is None
    assert any("FILING DATES UNAVAILABLE: 403 from SEC" in n for n in out["notes"])


# --- fixture mode end to end: the recorded frames + recorded xbrl.idx quarters -----------------------------------------------------


def test_recorded_index_dates_the_recorded_apple_frame_accession():
    """The CY2024 Apple revenue value in the recorded frame comes from a filing listed in a recorded xbrl.idx quarter.
    It is the FY2026 10-K (filed 2026-11-03): a 10-K re-reports three years, and the frame keeps the latest filing."""
    frame = json.loads((FIX / "sec_frame_RevenueFromContractWithCustomerExcludingAssessedTax_CY2024.json").read_text(encoding="utf-8"))
    accn = next(d["accn"] for d in frame["body"]["data"] if d["cik"] == 320193)
    dates: dict[str, str] = {}
    for y, q in xbrlidx.quarters(2024, date(2026, 11, 30)):
        name = f"sec_xbrlidx_{y}q{q}"
        if (FIX / f"{name}.json").exists():
            dates.update(xbrlidx.parse(_text(name)))
    assert accn in dates and dates[accn] >= "2024-10-01"


def test_eqsfund_route_in_fixture_mode_dates_apple(client):
    """Real route, recorded frames + recorded indexes: Apple's row has a period end and a FILED date from xbrl.idx."""
    r = client.get("/api/fund/eqsfund")
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert "AAPL" in d["rows"] and d["end"]["AAPL"] and d["filed"]["AAPL"]
    assert d["filed"]["AAPL"] >= d["end"]["AAPL"]  # a value is never filed before its period ends


# --- CUST: customer concentration from SEC company facts (real recordings: AMD, Badger Meter, Apple; the CY2025 frame) -------------


from openterm.fund import custconc


def _facts(name: str) -> dict:
    return json.loads((FIX / f"sec_facts_{name}.json").read_text(encoding="utf-8"))["body"]


def test_custconc_reads_a_real_major_customer_share_with_its_first_filing():
    rows = custconc.facts_of(_facts("amd_cust"))
    assert custconc.verdict(rows) == custconc.FOUND
    top = rows[0]  # newest period first
    assert (top["end"], top["value"], top["kind"], top["total"]) == ("2012-12-29", 0.22, "pct", False)
    assert top["form"] == "10-K" and top["filed"] == "2013-02-21" and top["accn"]


def test_custconc_marks_100_percent_total_rows_and_never_calls_them_concentration():
    rows = custconc.facts_of(_facts("bmi_cust"))
    assert rows and all(r["total"] for r in rows)
    assert custconc.verdict(rows) == custconc.TOTALS_ONLY


def test_custconc_says_plainly_when_sec_data_lacks_it():
    # Apple's real company facts have no customer-concentration concept (checked against the live API when recorded)
    assert custconc.facts_of(_facts("aapl")) == [] and custconc.verdict([]) == custconc.NONE


def test_custconc_keeps_the_first_filing_of_a_re_reported_value():
    body = {"facts": {"us-gaap": {"EntityWideRevenueMajorCustomerPercentage": {"units": {"pure": [
        {"start": "2011-01-01", "end": "2011-12-31", "val": 0.3, "form": "10-K", "filed": "2013-02-20", "accn": "late"},
        {"start": "2011-01-01", "end": "2011-12-31", "val": 0.3, "form": "10-K", "filed": "2012-02-20", "accn": "first"},
    ]}}}}}
    (row,) = custconc.facts_of(body)
    assert (row["accn"], row["filed"], row["filings"]) == ("first", "2012-02-20", 2)


def test_cust_route_amd_shows_the_fact_dated_and_sourced(client):
    r = client.get("/api/fund/cust", params={"symbol": "AMD"})
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    head = {h["label"]: h["value"] for h in d["headline"]}
    assert head["SEC DATA"] == custconc.FOUND and head["LATEST PERIOD"] == "2012-12-29"
    facts = next(s for s in d["sections"] if s["id"] == "facts")
    assert facts["rows"][0]["value"] == 0.22 and facts["rows"][0]["url"].startswith("https://www.sec.gov/Archives/edgar/data/2488/")
    assert any("DIMENSIONS" in n for n in d["notes"])


def test_cust_route_apple_says_sec_data_lacks_it(client):
    d = client.get("/api/fund/cust", params={"symbol": "AAPL"}).json()["data"]
    head = {h["label"]: h["value"] for h in d["headline"]}
    assert head["SEC DATA"] == custconc.NONE
    assert d["notes"][0].startswith("APPLE") or "AAPL" in d["notes"][0]
    # the frame context: how many filers tag it at all without dimensions, and that they are 100% totals
    frame = next(s for s in d["sections"] if s["id"] == "frame")
    assert len(frame["rows"]) == 25 and frame["title"].startswith("FILERS THAT TAG IT WITHOUT DIMENSIONS, CY2025")


def test_cust_route_badger_meter_collapses_total_rows(client):
    d = client.get("/api/fund/cust", params={"symbol": "BMI"}).json()["data"]
    head = {h["label"]: h["value"] for h in d["headline"]}
    assert head["SEC DATA"] == custconc.TOTALS_ONLY
    facts = next(s for s in d["sections"] if s["id"] == "facts")
    assert len(facts["rows"]) == 1 and facts["rows"][0]["note"].startswith("100% TOTAL ROW")


def test_cust_needs_a_symbol(client):
    r = client.get("/api/fund/cust")
    assert r.status_code == 400 and "USAGE: <SYM> CUST" in r.text


# --- CUST option B: dimensional customer facts parsed from the latest 10-K's XBRL instance (real, trimmed: AMD, Microsoft) ---------


from openterm.fund import custdim

AMD_10K = "0000002488-26-000018"
MSFT_10K = "0001193125-26-323660"


def test_custdim_parses_amds_customer_share_of_revenue():
    rows = custdim.parse_instance(_text(f"sec_xbrl_{AMD_10K}").encode())
    assert custdim.verdict(rows) == custdim.REVENUE_FOUND
    rev = [r for r in rows if r["benchmark_kind"] == "REVENUE"]
    assert len(rev) == 1
    assert (rev[0]["customer"], rev[0]["value"], rev[0]["start"], rev[0]["end"]) == ("CUSTOMER A", 0.18, "2023-01-01", "2023-12-30")
    assert rev[0]["risk_type"] == "CUSTOMER CONCENTRATION RISK" and rev[0]["label"] == "PARSED"
    # receivable shares are kept, named as such, never mixed into "share of revenue"
    rec = sorted((r["end"], r["value"]) for r in rows if r["benchmark_kind"] == "RECEIVABLES")
    assert rec == [("2024-12-28", 0.24), ("2025-12-27", 0.11)]
    assert rows[0]["end"] == "2025-12-27"  # newest period first


def test_custdim_microsoft_is_not_disclosed_and_never_guessed():
    assert custdim.parse_instance(_text(f"sec_xbrl_{MSFT_10K}").encode()) == []
    assert custdim.verdict([]) == custdim.NOT_DISCLOSED


def test_custdim_skips_facts_without_a_customer_dimension_and_refuses_doctype():
    doc = (b'<xbrli:xbrl xmlns:xbrli="http://www.xbrl.org/2003/instance" xmlns:xbrldi="http://xbrl.org/2006/xbrldi" '
           b'xmlns:us-gaap="http://fasb.org/us-gaap/2025">'
           b'<xbrli:context id="geo"><xbrli:entity><xbrli:segment><xbrldi:explicitMember dimension="srt:StatementGeographicalAxis">'
           b'country:US</xbrldi:explicitMember></xbrli:segment></xbrli:entity><xbrli:period><xbrli:startDate>2025-01-01</xbrli:startDate>'
           b'<xbrli:endDate>2025-12-31</xbrli:endDate></xbrli:period></xbrli:context>'
           b'<xbrli:context id="top"><xbrli:entity><xbrli:segment><xbrldi:explicitMember dimension="us-gaap:ConcentrationRiskByTypeAxis">'
           b'us-gaap:CustomerConcentrationRiskMember</xbrldi:explicitMember></xbrli:segment></xbrli:entity><xbrli:period>'
           b'<xbrli:startDate>2025-01-01</xbrli:startDate><xbrli:endDate>2025-12-31</xbrli:endDate></xbrli:period></xbrli:context>'
           b'<us-gaap:ConcentrationRiskPercentage1 contextRef="geo">0.6</us-gaap:ConcentrationRiskPercentage1>'
           b'<us-gaap:ConcentrationRiskPercentage1 contextRef="top">0.35</us-gaap:ConcentrationRiskPercentage1>'
           b'</xbrli:xbrl>')
    (row,) = custdim.parse_instance(doc)  # the geographic fact is not a customer share
    assert (row["customer"], row["value"], row["benchmark_kind"]) == ("NOT NAMED (CUSTOMER CONCENTRATION)", 0.35, "NOT STATED")
    assert custdim.verdict([row]) == custdim.OTHER_ONLY
    with pytest.raises(ValueError, match="DOCTYPE"):
        custdim.parse_instance(b'<!DOCTYPE x [<!ENTITY a "b">]><xbrli:xbrl/>')
    with pytest.raises(ValueError, match="NOT AN XBRL INSTANCE"):
        custdim.parse_instance(b"<html>Request Rate Threshold Exceeded</html>")


def test_custdim_member_labels():
    assert custdim.label("amd:TopCustomerOneMember") == "TOP CUSTOMER ONE"
    assert custdim.label("us-gaap:RevenueFromContractWithCustomerMember") == "REVENUE FROM CONTRACT WITH CUSTOMER"
    assert custdim.benchmark_kind("aapl:NonTradeReceivableMember") == "RECEIVABLES"


def test_cust_route_amd_parsed_section_is_labelled_and_apart(client):
    d = client.get("/api/fund/cust", params={"symbol": "AMD"}).json()["data"]
    head = {h["label"]: h["value"] for h in d["headline"]}
    assert head["10-K XBRL"] == custdim.REVENUE_FOUND and head["SEC DATA"] == custconc.FOUND  # two sources, two verdicts
    parsed = next(s for s in d["sections"] if s["id"] == "parsed")
    assert all(r["label"] == "PARSED" and r["accn"] == AMD_10K and r["filed"] == "2026-02-04" for r in parsed["rows"])
    assert parsed["rows"][0]["url"].startswith("https://www.sec.gov/Archives/edgar/data/2488/")
    facts = next(s for s in d["sections"] if s["id"] == "facts")
    assert all("label" in r and r.get("customer") is None for r in facts["rows"])  # company-facts rows stay in their own section
    assert any("PARSED = READ BY OPENTERM" in n for n in d["notes"])


def test_cust_route_microsoft_says_not_disclosed_in_xbrl(client):
    d = client.get("/api/fund/cust", params={"symbol": "MSFT"}).json()["data"]
    head = {h["label"]: h["value"] for h in d["headline"]}
    assert head["10-K XBRL"] == custdim.NOT_DISCLOSED
    assert next(s for s in d["sections"] if s["id"] == "parsed")["rows"] == []
    assert any("NOT DISCLOSED IN XBRL" in n and MSFT_10K in n for n in d["notes"])


def test_cust_route_says_not_read_when_the_instance_is_missing(client):
    # Apple's recorded submissions point at a 10-K whose folder was never recorded: the panel says NOT READ, not "not disclosed"
    d = client.get("/api/fund/cust", params={"symbol": "AAPL"}).json()["data"]
    head = {h["label"]: h["value"] for h in d["headline"]}
    assert head["10-K XBRL"] == "ERR" and any("ERR · SEC EDGAR" in n and "UNKNOWN" in n for n in d["notes"])
    parsed = next(s for s in d["sections"] if s["id"] == "parsed")
    assert parsed["rows"] == [] and "ERR" in parsed["note"]  # the empty section says why, never a bare "NO ROWS"
    assert "10-K INSTANCE: ERR" in d["source"]


def _ctx(cid: str, dims: dict[str, str], start: str = "2025-01-01", end: str = "2025-12-31") -> bytes:
    members = "".join(f'<xbrldi:explicitMember dimension="{a}">{m}</xbrldi:explicitMember>' for a, m in dims.items())
    return (f'<xbrli:context id="{cid}"><xbrli:entity><xbrli:segment>{members}</xbrli:segment></xbrli:entity><xbrli:period>'
            f"<xbrli:startDate>{start}</xbrli:startDate><xbrli:endDate>{end}</xbrli:endDate></xbrli:period></xbrli:context>").encode()


def _doc(*parts: bytes) -> bytes:
    return (b'<xbrli:xbrl xmlns:xbrli="http://www.xbrl.org/2003/instance" xmlns:xbrldi="http://xbrl.org/2006/xbrldi" '
            b'xmlns:iso4217="http://www.xbrl.org/2003/iso4217" xmlns:us-gaap="http://fasb.org/us-gaap/2025" xmlns:x="http://x.example/2025">'
            b'<xbrli:unit id="usd"><xbrli:measure>iso4217:USD</xbrli:measure></xbrli:unit>'
            b'<xbrli:unit id="shares"><xbrli:measure>xbrli:shares</xbrli:measure></xbrli:unit>' + b"".join(parts) + b"</xbrli:xbrl>")


CUST_A = {"srt:MajorCustomersAxis": "x:CustomerAMember"}
REV = {"us-gaap:ConcentrationRiskByBenchmarkAxis": "us-gaap:RevenueFromContractWithCustomerMember",
       "us-gaap:ConcentrationRiskByTypeAxis": "us-gaap:CustomerConcentrationRiskMember"}


def test_custdim_segment_axis_is_the_rows_scope_never_whole_company_revenue():
    # Review blocker 2026-11-30: "Customer A = 40% of Data Center segment revenue" read as 40% of revenue.
    seg = {"us-gaap:StatementBusinessSegmentsAxis": "x:DataCenterSegmentMember"}
    gam = {"us-gaap:StatementBusinessSegmentsAxis": "x:GamingSegmentMember"}
    doc = _doc(_ctx("dc", {**CUST_A, **REV, **seg}), _ctx("gm", {**CUST_A, **REV, **gam}),
               b'<us-gaap:ConcentrationRiskPercentage1 contextRef="dc" unitRef="pure">0.4</us-gaap:ConcentrationRiskPercentage1>'
               b'<us-gaap:ConcentrationRiskPercentage1 contextRef="gm" unitRef="pure">0.4</us-gaap:ConcentrationRiskPercentage1>')
    rows = custdim.parse_instance(doc)
    assert sorted(r["scope"] for r in rows) == ["STATEMENT BUSINESS SEGMENTS: DATA CENTER SEGMENT",
                                                 "STATEMENT BUSINESS SEGMENTS: GAMING SEGMENT"]  # same value, two segments: both kept
    assert custdim.verdict(rows) == custdim.SCOPED_ONLY  # never "share of revenue" for the company
    whole = custdim.parse_instance(_doc(_ctx("w", {**CUST_A, **REV}),
                                        b'<us-gaap:ConcentrationRiskPercentage1 contextRef="w">0.12</us-gaap:ConcentrationRiskPercentage1>'))
    assert whole[0]["scope"] == custdim.WHOLE and custdim.verdict(whole) == custdim.REVENUE_FOUND


def test_custdim_reads_customer_amounts_and_flags_a_share_above_100():
    doc = _doc(_ctx("a", CUST_A), _ctx("b", {**CUST_A, **REV}),
               b'<us-gaap:Revenues contextRef="a" unitRef="usd" decimals="-6">5200000000</us-gaap:Revenues>'
               b'<us-gaap:StockIssued contextRef="a" unitRef="shares">10</us-gaap:StockIssued>')
    (row,) = custdim.parse_instance(doc)  # the shares fact is neither a share of revenue nor an amount
    assert (row["amount"], row["currency"], row["value"], row["benchmark_kind"]) == (5.2e9, "USD", None, "REVENUE")
    assert custdim.verdict([row]) == custdim.AMOUNTS_ONLY  # a tagged amount is never "not disclosed"
    big = custdim.parse_instance(_doc(_ctx("b", {**CUST_A, **REV}),
                                      b'<us-gaap:ConcentrationRiskPercentage1 contextRef="b">18</us-gaap:ConcentrationRiskPercentage1>'))
    assert big[0]["value"] == 18.0 and big[0]["note"] == custdim.ABOVE_100  # shown as tagged, flagged


def test_custdim_skips_the_tree_when_no_customer_tag_exists_but_still_refuses_non_xbrl():
    assert custdim.parse_instance(_doc(_ctx("g", {"srt:StatementGeographicalAxis": "country:US"}))) == []
    with pytest.raises(ValueError, match="NOT AN XBRL INSTANCE"):
        custdim.parse_instance(b"<html>Request Rate Threshold Exceeded</html>")


def test_custconc_a_100pct_major_customer_is_a_real_disclosure_not_a_total_row():
    body = {"facts": {"us-gaap": {
        "EntityWideRevenueMajorCustomerPercentage": {"units": {"pure": [
            {"val": 1.0, "start": "2025-01-01", "end": "2025-12-31", "form": "10-K", "filed": "2026-02-01", "accn": "a1"}]}},
        "ConcentrationRiskPercentage1": {"units": {"pure": [
            {"val": 1.0, "start": "2025-01-01", "end": "2025-12-31", "form": "10-K", "filed": "2026-02-01", "accn": "a1"}]}}}}}
    rows = {r["concept"]: r["total"] for r in custconc.facts_of(body)}
    assert rows == {"EntityWideRevenueMajorCustomerPercentage": False, "ConcentrationRiskPercentage1": True}


def test_filed_dates_cache_key_changes_when_the_quarter_closes_and_failures_are_err():
    # Review S3: a quarter cached while open must not be served as the closed quarter's month-long copy. S6: ERR + redacted.
    keys: list[str] = []

    class Sec:
        async def xbrl_index(self, y, q):
            if (y, q) == (2025, 3):
                raise fs.ProviderError("unavailable", "403 from SEC")
            return IDX

    class Svc:
        async def swr(self, key, ttl, fetch):
            keys.append(key)
            return await fetch()

    fake = type("F", (), {"sec": Sec(), "svc": Svc()})()
    dates, notes = asyncio.run(fs.Fund.filed_dates(fake, 2025))
    today = date.today()
    open_q = f"xbrlidx:{today.year}Q{(today.month - 1) // 3 + 1}:open"
    assert open_q in keys and all(k.endswith(":closed") for k in keys if k != open_q)
    assert dates and notes == ["ERR · SEC EDGAR XBRL.IDX: FILING DATES UNAVAILABLE FOR 2025 Q3: 403 from SEC"]
