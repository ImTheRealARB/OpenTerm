"""MODEL: a three year forecast in three cases (low, base, high). Pure: numbers in, tables or a workbook out.

The idea in one line: next year's sales = this year's sales x (1 + growth); profit = sales x margin; share price = profit per share x P/E.

Nothing is made up. With no input from the user every assumption comes from the company's own past, and the screen says which years:
  growth   low = its worst year, base = its middle year, high = its best year
  margin   the same three years of its profit margin
The middle year (the median) and not the average: one merger year would lift an average far above what the company normally does
(HDFC Bank after the 2023 merger: average 27%, middle year 19%).
  P/E      base = today's; low and high = the lower and upper quarter of its own past daily P/E
The user can replace each one: `G=4/8/12 M=20/24/26 PE=15/22/28` (low/base/high) or one number for all three cases.
"""

from __future__ import annotations

import io
from datetime import date
from itertools import pairwise
from statistics import median, quantiles

from ..csvsafe import neutralize
from ..errors import DataError
from ..research.table import col, head, payload, section

YEARS = 3
MAX_HISTORY = 5  # years of history the assumptions are taken from: older years describe a different company
CASES = ("LOW", "BASE", "HIGH")
MIN_PE_DAYS = 100
USAGE = "USAGE: <SYM> MODEL [G=4/8/12] [M=20/24/26] [PE=15/22/28]   (LOW/BASE/HIGH, OR ONE NUMBER FOR ALL THREE; PERCENT FOR G AND M)"


def triple(text: str | None, name: str, percent: bool) -> tuple[float, float, float] | None:
    """`4/8/12` or `8` -> three numbers (percent as ratios). None when the user gave nothing."""
    if text is None or not text.strip():
        return None
    try:
        parts = [float(x) for x in text.replace("%", "").split("/")]
    except ValueError:
        parts = []
    if len(parts) == 1:
        parts *= 3
    ok = len(parts) == 3 and all(-90 <= p <= 300 for p in parts) and (percent or min(parts) > 0) and parts == sorted(parts)
    if not ok:
        raise DataError("bad_request", f"{name}: GIVE ONE NUMBER OR LOW/BASE/HIGH IN RISING ORDER, LIKE {name}={'4/8/12' if percent else '15/22/28'}", USAGE)
    return tuple(p / 100 if percent else p for p in parts)  # type: ignore[return-value]


def assumptions(rows: list[dict], pe_now: float | None, pe_past: list[float], given: dict[str, str | None]) -> dict[str, dict]:
    """{growth, margin, pe}: {low, base, high, why}. `rows` = yearly accounts, oldest first."""
    past = [r for r in rows if (r.get("revenue") or 0) > 0 and r.get("net_income") is not None][-MAX_HISTORY:]
    out: dict[str, dict] = {}

    def put(key: str, values, why: str) -> None:
        out[key] = {**dict(zip(CASES, values, strict=True)), "why": why}

    if (g := triple(given.get("g"), "G", True)) is not None:
        put("growth", g, "YOUR INPUT")
    elif len(past) >= 3:
        steps = [b["revenue"] / a["revenue"] - 1 for a, b in pairwise(past)]
        put("growth", (min(steps), median(steps), max(steps)), f"ITS WORST, MIDDLE AND BEST YEAR, {past[0]['label']} TO {past[-1]['label']}")
    if (m := triple(given.get("m"), "M", True)) is not None:
        put("margin", m, "YOUR INPUT")
    elif len(past) >= 3:
        margins = [r["net_income"] / r["revenue"] for r in past]
        put("margin", (min(margins), median(margins), max(margins)), f"ITS WORST, MIDDLE AND BEST YEAR, {past[0]['label']} TO {past[-1]['label']}")
    if (p := triple(given.get("pe"), "PE", False)) is not None:
        put("pe", p, "YOUR INPUT")
    elif pe_now and pe_now > 0 and len(pe_past) >= MIN_PE_DAYS:
        q1, _, q3 = quantiles(pe_past, n=4)
        put("pe", (min(q1, pe_now), pe_now, max(q3, pe_now)), "LOWER QUARTER OF ITS PAST P/E, TODAY'S P/E, UPPER QUARTER")
    if missing := [k for k in ("growth", "margin", "pe") if k not in out]:
        letters = {"growth": "G=4/8/12", "margin": "M=20/24/26", "pe": "PE=15/22/28"}
        why = "its accounts cover fewer than 3 years" if "growth" in missing or "margin" in missing else "it has no profit, or too little price history, to take a P/E from"
        raise DataError("not_found", f"GIVE {' '.join(letters[k] for k in missing)} TO RUN THIS MODEL", f"{why}. {USAGE}")
    return out


def jumps(rows: list[dict]) -> list[str]:
    """A warning for each year of history whose sales moved so much that growth taken from it says little about a normal year."""
    past = [r for r in rows if (r.get("revenue") or 0) > 0][-MAX_HISTORY:]
    return [f"SALES MOVED {(b['revenue'] / a['revenue'] - 1) * 100:+.0f}% IN {b['label']}: A MERGER OR A CHANGE IN THE ACCOUNTS CAN DO THAT. SET G= YOURSELF"
            for a, b in pairwise(past) if not 0.7 < b["revenue"] / a["revenue"] < 1.4]


def project(last: dict, shares: float, a: dict[str, dict], price: float, today: date) -> dict[str, dict]:
    """{case: {years: [{revenue, net_income, eps}], price, per_year}}: the forecast itself."""
    end = date.fromisoformat(last["end"])
    # From today to the end of the third year: how long the money would be invested.
    wait = max((end.replace(year=end.year + YEARS, day=min(end.day, 28)) - today).days / 365.25, 0.25)
    out = {}
    for case in CASES:
        revenue, years = last["revenue"], []
        for _ in range(YEARS):
            revenue *= 1 + a["growth"][case]
            profit = revenue * a["margin"][case]
            years.append({"revenue": revenue, "net_income": profit, "eps": profit / shares})
        target = years[-1]["eps"] * a["pe"][case]
        out[case] = {"years": years, "price": target, "per_year": (target / price) ** (1 / wait) - 1 if target > 0 else None, "wait": wait}
    return out


def _year_labels(last: dict) -> list[str]:
    y = date.fromisoformat(last["end"]).year
    return [f"FY{y + i}E" for i in range(1, YEARS + 1)]


def table(symbol: str, name: str, currency: str, rows: list[dict], a: dict, p: dict, price: float, shares: float, notes: list[str], source: str) -> dict:
    last = rows[-1]
    labels = _year_labels(last)
    end = f"{date.fromisoformat(last['end']).year + YEARS}"
    amount, unit = ("crore", " (RS CR)") if currency == "INR" else ("money", "")
    summary = [{"case": c, "growth_pa": a["growth"][c], "margin": a["margin"][c], "revenue": p[c]["years"][-1]["revenue"], "eps": p[c]["years"][-1]["eps"],
                "pe": a["pe"][c], "price": p[c]["price"], "change_pa": p[c]["per_year"]} for c in CASES]
    sections = [section("summary", "THREE CASES", [
        col("case", "CASE", width=6), col("growth_pa", "SALES GROWTH A YEAR", "pct"), col("margin", "PROFIT MARGIN", "pct"), col("revenue", f"SALES {labels[-1]}{unit}", amount),
        col("eps", f"PROFIT PER SHARE {labels[-1]}", "num"), col("pe", "P/E", "num"), col("price", f"SHARE PRICE {end}", "price"), col("change_pa", "RETURN A YEAR FROM TODAY", "pct")],
        summary)]
    past = rows[-4:]
    lines = (("revenue", f"SALES{unit}", amount), ("net_income", f"PROFIT{unit}", amount), ("eps", "PROFIT PER SHARE", "num"))
    columns = [col("line", "", width=18), *(col(f"p{i}", r["label"], "money") for i, r in enumerate(past)), *(col(f"f{i}", lb, "money") for i, lb in enumerate(labels))]
    for c in CASES:
        body = []
        for key, title, kind in lines:
            old = {f"p{i}": (r.get("net_income") / shares if r.get("net_income") is not None else None) if key == "eps" else r.get(key) for i, r in enumerate(past)}
            body.append({"line": title, "_kind": kind, **old, **{f"f{i}": y[key] for i, y in enumerate(p[c]["years"])}})
        sections.append(section(c.lower(), f"{c} CASE BY YEAR", columns, body))
    sections.append(section("inputs", "WHERE THE NUMBERS COME FROM", [col("what", "INPUT", width=16), col("low", "LOW", "pct"), col("base", "BASE", "pct"), col("high", "HIGH", "pct"),
                                                                    col("why", "FROM", width=60)],
                            [{"what": t, "_kind": k, "_level": True, "low": a[key]["LOW"], "base": a[key]["BASE"], "high": a[key]["HIGH"], "why": a[key]["why"]}
                             for key, t, k in (("growth", "SALES GROWTH", "pct"), ("margin", "PROFIT MARGIN", "pct"), ("pe", "P/E", "num"))]))
    base = p["BASE"]
    return {**payload(symbol, f"{name}: three year forecast", [
        head("PRICE NOW", f"{price:,.2f} {currency}", price), head(f"BASE CASE {end}", f"{base['price']:,.2f}", base["price"]),
        head("RETURN A YEAR", f"{base['per_year'] * 100:+.1f}%" if base["per_year"] is not None else None), head("STARTS FROM", last["label"])],
        sections, ["A WHAT-IF CALCULATION, NOT A PREDICTION: CHANGE THE INPUTS WITH G= (GROWTH) M= (PROFIT MARGIN) PE=",
                   f"ALL AMOUNTS IN {currency}; THE NUMBER OF SHARES STAYS AT TODAY'S {shares / 1e6:,.0f} MILLION; DIVIDENDS ARE NOT INCLUDED", *notes], source), "model": {"cases": list(CASES)}}


def workbook(symbol: str, name: str, currency: str, rows: list[dict], a: dict, p: dict, price: float, shares: float, notes: list[str]) -> bytes:
    """The same model as an Excel file whose forecast cells are FORMULAS on the yellow input cells, so changing an input recalculates everything.
    Each formula also carries the value computed here, so viewers that cannot calculate still show the numbers."""
    import xlsxwriter

    buf = io.BytesIO()
    wb = xlsxwriter.Workbook(buf, {"in_memory": True, "strings_to_formulas": False, "strings_to_urls": False})
    bold, title = wb.add_format({"bold": True}), wb.add_format({"bold": True, "font_size": 14})
    fmt = {"pct": "0.0%", "money": "#,##0", "num": "0.00"}
    cell = {k: wb.add_format({"num_format": f}) for k, f in fmt.items()}
    inp = {k: wb.add_format({"num_format": f, "bg_color": "#FFF2CC", "font_color": "#0000FF"}) for k, f in fmt.items()}  # blue on yellow = typed input
    ws, last = wb.add_worksheet("Inputs"), rows[-1]
    ws.set_column(0, 0, 34)
    ws.set_column(1, 3, 16)
    ws.set_column(4, 4, 70)
    ws.write(0, 0, neutralize(f"{name} ({symbol}): three year forecast"), title)
    ws.write(1, 0, "Change the yellow cells. Every other number recalculates. A what-if calculation, not a prediction or advice.")
    ws.write_row(3, 0, ["Input", "Low", "Base", "High", "Where it comes from"], bold)
    for r, (key, label, k) in enumerate((("growth", "Sales growth a year", "pct"), ("margin", "Profit margin", "pct"), ("pe", "P/E at the end", "num")), 4):
        ws.write(r, 0, label)
        for c, case in enumerate(CASES, 1):
            ws.write_number(r, c, a[key][case], inp[k])
        ws.write(r, 4, neutralize(a[key]["why"].capitalize()))
    for r, (label, v, k) in enumerate(((f"Sales, {last['label']} ({currency})", last["revenue"], "money"), ("Number of shares", shares, "money"),
                                       (f"Share price now ({currency})", price, "num"), ("Years until the end of the forecast", p["BASE"]["wait"], "num")), 8):
        ws.write(r, 0, label)
        ws.write_number(r, 1, v, inp[k])
    for r, n in enumerate(notes, 13):
        ws.write(r, 0, neutralize(n))
    labels = _year_labels(last)
    for i, case in enumerate(CASES):
        ref = "BCD"[i]  # this case's column on the Inputs sheet
        s = wb.add_worksheet(case.capitalize())
        s.set_column(0, 0, 30)
        s.set_column(1, YEARS + 1, 20)
        s.write_row(0, 0, [f"{case.capitalize()} case, {currency}", last["label"], *labels], bold)
        for r, label in enumerate(("Sales", "Profit", "Profit per share"), 1):
            s.write(r, 0, label)
        s.write_formula(1, 1, "=Inputs!$B$9", cell["money"], last["revenue"])
        s.write_number(2, 1, last["net_income"], cell["money"])
        s.write_formula(3, 1, "=B3/Inputs!$B$10", cell["num"], last["net_income"] / shares)
        for y, v in enumerate(p[case]["years"]):
            here, before = "CDE"[y], "BCD"[y]
            s.write_formula(1, y + 2, f"={before}2*(1+Inputs!${ref}$5)", cell["money"], v["revenue"])
            s.write_formula(2, y + 2, f"={here}2*Inputs!${ref}$6", cell["money"], v["net_income"])
            s.write_formula(3, y + 2, f"={here}3/Inputs!$B$10", cell["num"], v["eps"])
        s.write(5, 0, "Share price at the end", bold)
        s.write_formula(5, 1, f"=E4*Inputs!${ref}$7", cell["num"], p[case]["price"])
        s.write(6, 0, "Return a year from today", bold)
        s.write_formula(6, 1, '=IF(B6>0,(B6/Inputs!$B$11)^(1/Inputs!$B$12)-1,"")', cell["pct"], p[case]["per_year"] if p[case]["per_year"] is not None else "")
    h = wb.add_worksheet("History")
    h.set_column(0, 0, 30)
    h.set_column(1, len(rows), 18)
    h.write_row(0, 0, [f"As reported, {currency}", *(r["label"] for r in rows)], bold)
    for r, (key, label) in enumerate((("revenue", "Sales"), ("operating_income", "Operating profit"), ("net_income", "Profit"), ("fcf", "Free cash flow"), ("equity", "Shareholders' equity")), 1):
        h.write(r, 0, label)
        for c, row in enumerate(rows, 1):
            if row.get(key) is not None:  # a missing figure stays an empty cell
                h.write_number(r, c, row[key], cell["money"])
    wb.close()
    return buf.getvalue()
