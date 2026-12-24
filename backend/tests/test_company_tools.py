"""Company tools: compare (COMP A B), the three year forecast (MODEL) with its workbook, and the PDF report. Recorded answers only."""

import io
import re
import zipfile
from datetime import date
from xml.etree import ElementTree

import pytest
from pypdf import PdfReader

from openterm.company import model as md
from openterm.errors import DataError

ROWS = [{"end": f"{y}-03-31", "label": f"FY{y}", "revenue": r, "net_income": n} for y, r, n in
        ((2023, 1000.0, 200.0), (2024, 1100.0, 209.0), (2025, 1320.0, 290.4), (2026, 1386.0, 277.2))]
TODAY = date(2026, 12, 25)


def forecast(**given):
    a = md.assumptions(ROWS, 20.0, [15.0 + i / 20 for i in range(200)], {"g": None, "m": None, "pe": None, **given})
    return a, md.project(ROWS[-1], 100.0, a, 50.0, TODAY)


def test_assumptions_come_from_the_companys_own_years():
    a, _ = forecast()
    assert (a["growth"]["LOW"], a["growth"]["BASE"], a["growth"]["HIGH"]) == pytest.approx((0.05, 0.10, 0.20))
    assert (a["margin"]["LOW"], a["margin"]["HIGH"]) == pytest.approx((0.19, 0.22))
    assert a["pe"]["LOW"] < a["pe"]["BASE"] == 20.0 < a["pe"]["HIGH"]


def test_the_forecast_is_the_arithmetic_it_says():
    a, p = forecast(g="10", m="20", pe="10/20/30")
    base = p["BASE"]
    assert [y["revenue"] for y in base["years"]] == pytest.approx([1524.6, 1677.06, 1844.766])
    assert base["years"][2]["eps"] == pytest.approx(1844.766 * 0.2 / 100) and base["price"] == pytest.approx(base["years"][2]["eps"] * 20)
    assert 50 * (1 + base["per_year"]) ** base["wait"] == pytest.approx(base["price"])
    assert p["LOW"]["price"] < base["price"] < p["HIGH"]["price"] and a["growth"]["why"] == "YOUR INPUT"


def test_missing_history_is_asked_for_and_never_guessed():
    with pytest.raises(DataError) as e:
        md.assumptions(ROWS[-2:], None, [], {"g": "8", "m": None, "pe": None})
    assert "M=" in str(e.value) and "PE=" in str(e.value) and "G=" not in str(e.value)


@pytest.mark.parametrize("bad", ["12/8/4", "x", "1/2", "999", "nan", "inf"])
def test_bad_input_is_refused(bad):
    with pytest.raises(DataError):
        md.triple(bad, "G", True)


def test_one_jump_is_named():
    rows = [*ROWS[:2], {**ROWS[2], "revenue": 1900.0}]
    assert len(md.jumps(ROWS)) == 0 and "FY2025" in md.jumps(rows)[0]


def sheet_cells(data: bytes) -> dict[str, dict[str, tuple[str | None, str | None]]]:
    """{sheet name: {cell: (formula, stored value)}} read from the file's own XML."""
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = [s.get("name") for s in ElementTree.fromstring(z.read("xl/workbook.xml")).findall(".//m:sheet", ns)]
        out = {}
        for i, name in enumerate(names, 1):
            cells = ElementTree.fromstring(z.read(f"xl/worksheets/sheet{i}.xml")).findall(".//m:c", ns)
            out[name] = {c.get("r"): (c.findtext("m:f", None, ns), None if c.get("t") == "s" else c.findtext("m:v", None, ns)) for c in cells}
        return out


def calculate(book: dict, sheet: str, cell: str) -> float:
    """What Excel would show: follows the formulas down to the typed inputs. Only the operators the workbook uses."""
    formula, value = book[sheet][cell]
    if formula is None:
        return float(value)
    body = re.sub(r"IF\(\w+>0,(.*),\"\"\)$", r"\1", formula)
    body = re.sub(r"(?:(Inputs)!)?\$?([A-Z])\$?(\d+)", lambda m: repr(calculate(book, m[1] or sheet, m[2] + m[3])), body)
    assert re.fullmatch(r"[\d.e+\-*/^() ]+", body), body
    return eval(body.replace("^", "**"))


def test_the_workbook_calculates_the_same_numbers_by_itself():
    """Every forecast cell is a formula; working them out from the input cells must give what the screen shows."""
    a, p = forecast()
    book = sheet_cells(md.workbook("T.NS", "=Test", "INR", ROWS, a, p, 50.0, 100.0, []))
    for case in md.CASES:
        name = case.capitalize()
        for i, column in enumerate("CDE"):
            assert book[name][f"{column}2"][0] and calculate(book, name, f"{column}2") == pytest.approx(p[case]["years"][i]["revenue"])
            assert calculate(book, name, f"{column}4") == pytest.approx(p[case]["years"][i]["eps"])
        assert calculate(book, name, "B6") == pytest.approx(p[case]["price"]) and calculate(book, name, "B7") == pytest.approx(p[case]["per_year"])


def rows_of(client, symbols: str) -> tuple[dict, dict]:
    r = client.get("/api/company/compare", params={"symbols": symbols})
    assert r.status_code == 200, r.text[:300]
    d = r.json()["data"]
    return {x["what"].strip(): x for x in d["sections"][0]["rows"]}, d


def test_compare_puts_both_companies_into_one_currency(client):
    rows, d = rows_of(client, "RELIANCE.NS,AAPL")
    rate = client.get("/api/quote", params={"symbols": "USDINR=X"}).json()["results"]["USDINR=X"]["data"]["price"]
    fa = client.get("/api/fa", params={"symbol": "AAPL", "period": "A"}).json()["data"]
    sales = next(r for r in fa["statements"]["IS"] if r["key"] == "revenue")["values"][0]
    line = next(r for k, r in rows.items() if k.startswith("Sales last year"))
    assert line["what"].endswith("Rs crore") and line["c1"] == pytest.approx(sales * rate, rel=0.01)
    margin = rows["Profit margin"]["c1"]
    ni = next(r for r in fa["statements"]["IS"] if r["key"] == "net_income")["values"][0]
    assert margin == pytest.approx(ni / sales) and any("EXCHANGE RATE" in n for n in d["notes"])  # a ratio is never converted


def test_compare_needs_two_to_four(client):
    for bad in ("AAPL", "AAPL,AAPL", "A,B,C,D,E"):
        assert client.get("/api/company/compare", params={"symbols": bad}).status_code == 400


def test_model_and_its_file(client):
    r = client.get("/api/company/model", params={"symbol": "AAPL", "pe": "20/25/30"})
    assert r.status_code == 200, r.text[:300]
    d = r.json()["data"]
    assert [x["case"] for x in d["sections"][0]["rows"]] == ["LOW", "BASE", "HIGH"] and "NOT A PREDICTION" in d["notes"][0]
    f = client.get("/api/company/model", params={"symbol": "AAPL", "pe": "20/25/30", "fmt": "xlsx"})
    assert f.status_code == 200 and f.content[:2] == b"PK" and 'filename="MODEL_AAPL.xlsx"' in f.headers["content-disposition"]


def test_report_names_the_company_its_figures_and_what_is_missing(client):
    r = client.get("/api/company/report", params={"symbol": "AAPL"})
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"
    text = "\n".join(p.extract_text() for p in PdfReader(io.BytesIO(r.content)).pages)
    for part in ("Apple", "Accounts by year", "Key figures", "not advice", "FY20"):
        assert part in text, part
    gone = client.get("/api/company/report", params={"symbol": "ZZZZZZ"})
    assert gone.status_code == 404 and "NO DATA" in gone.json()["error"]
