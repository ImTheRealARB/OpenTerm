"""Records in, tables out: profit and loss, balance sheet, cash flow, ratios by year, the 20-year view and growth rates.

A table is {id, title, source, currency, cols: [{end, label}], rows: [{label, kind, level, v: [...]}], note}. Columns run oldest to newest.
`kind` tells the screen how to write a number (money, pct = a share of 1, x = times, per = money per share, n, days); `level` 1 is a detail line
that belongs to the line BELOW or above it, 2 is a total. A value nobody reported is None and the screen leaves it empty.

Pure functions: no network, no database.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date
from itertools import pairwise
from typing import Any

from .records import Rec, minus
from .scan import back

Table = dict[str, Any]
Num = float | None
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def label(end: str) -> str:
    return f"{MONTHS[int(end[5:7]) - 1]} {end[:4]}"


def div(a: Num, b: Num) -> Num:
    """a / b; None when a part is missing or b is not above zero (a ratio to a loss or to negative equity has no meaning)."""
    return None if a is None or b is None or b <= 0 else a / b


def growth(new: Num, old: Num) -> Num:
    return None if new is None or old is None or old <= 0 else new / old - 1


def table(id_: str, title: str, source: str, currency: str | None, cols: list[dict], rows: list[dict], note: str | None = None) -> Table | None:
    """Drops the lines that are empty, or zero in every column (a line the company does not have)."""
    rows = [r for r in rows if any(r["v"])]
    return {"id": id_, "title": title, "source": source, "currency": currency, "cols": cols, "rows": rows, "note": note} if cols and rows else None


def _line(recs: list[Rec], name: str, get: str | Callable[[Rec], Num], kind: str = "money", level: int = 0) -> dict:
    return {"label": name, "kind": kind, "level": level, "v": [r.get(get) if isinstance(get, str) else get(r) for r in recs]}


def _year_ago(recs: list[Rec], key: str) -> list[Num]:
    """Growth against the same period a year earlier, which must really be there (a gap in the filings gives no growth, not a wrong one)."""
    by_end = {(r["end"], r.get("src")): r for r in recs}  # src: two sources count some lines differently, so they are never compared
    return [growth(r.get(key), (by_end.get((back(r["end"], 12), r.get("src"))) or {}).get(key)) for r in recs]


def _cols(recs: list[Rec]) -> list[dict]:
    """`source` is set on the columns that come from another source than the table itself."""
    return [{"end": r["end"], "label": label(r["end"]), **({"source": r["src"]} if r.get("src") else {})} for r in recs]


# --- the last 12 months -----------------------------------------------------------------------------------------------------------------------
FLOWS = ("sales", "cogs", "gross", "sga", "rnd", "materials", "stock", "staff", "provisions", "other_exp", "expenses", "op", "ebit", "other_inc", "interest", "dep", "pbt", "tax", "net",
         "owners", "eps", "cfo", "capex", "fcf", "cfi", "cff", "dividends")


def ttm(years: list[Rec], parts: list[Rec]) -> Rec | None:
    """The newest quarters (or halves) that make 12 months. None when a part is missing, or when the last year already ends there."""
    if not parts or (years and parts[-1]["end"] <= years[-1]["end"]):
        return None
    step = parts[-1]["months"]
    want = [back(parts[-1]["end"], step * i) for i in range(12 // step)]
    by_end = {r["end"]: r for r in parts}
    if any(e not in by_end for e in want):
        return None
    got = [by_end[e] for e in want]
    return {"end": want[0], "months": 12, **{k: sum(r[k] for r in got) for k in FLOWS if all(r.get(k) is not None for r in got)}}


# --- statements -------------------------------------------------------------------------------------------------------------------------------
def income(id_: str, title: str, recs: list[Rec], source: str, currency: str | None, lender: bool, last: Rec | None = None, note: str | None = None) -> Table | None:
    cols = _cols(recs)
    grown = {k: _year_ago(recs, k) for k in ("sales", "net")}
    if last:  # the 12 months up to now, compared with nothing: the year before it is not a column here
        recs, cols = [*recs, last], [*cols, {"end": last["end"], "label": "Last 12 months"}]
        grown = {k: [*v, None] for k, v in grown.items()}

    def bank(r: Rec) -> Num:  # a lender pays interest the way a shop pays for goods, so it comes off before the profit of the business
        return minus(r.get("op"), r.get("interest"))

    profit: str | Callable[[Rec], Num] = bank if lender else "op"
    rows = [
        _line(recs, "Revenue" if lender else "Sales", "sales", level=2), {"label": "Growth in a year", "kind": "pct", "level": 1, "v": grown["sales"]},
        *([_line(recs, "Interest paid", "interest")] if lender else []),
        _line(recs, "Expenses", "expenses"), _line(recs, "Cost of sales, depreciation included", "cogs", level=1), _line(recs, "Raw materials", "materials", level=1),
        _line(recs, "Goods bought and change in stock", "stock", level=1), _line(recs, "Staff", "staff", level=1), _line(recs, "Selling and admin", "sga", level=1),
        _line(recs, "Research and development", "rnd", level=1), _line(recs, "Set aside for bad loans", "provisions", level=1), _line(recs, "Other expenses", "other_exp", level=1),
        _line(recs, "Profit from lending" if lender else "Operating profit", profit, level=2),
        _line(recs, "Margin", lambda r: div(profit(r) if callable(profit) else r.get("op"), r.get("sales")), "pct", 1),
        _line(recs, "Other income and one-offs", "other_inc"), *([] if lender else [_line(recs, "Interest", "interest")]), _line(recs, "Depreciation", "dep"),
        _line(recs, "Profit before tax", "pbt", level=2), _line(recs, "Tax rate", lambda r: div(r.get("tax"), r.get("pbt")), "pct", 1),
        _line(recs, "Net profit", "net", level=2), {"label": "Growth in a year", "kind": "pct", "level": 1, "v": grown["net"]},
        _line(recs, "Net margin", lambda r: div(r.get("net"), r.get("sales")), "pct", 1),
        # shown only when other people own part of a daughter company: otherwise it repeats the line above
        *([_line(recs, "Profit for this company's owners", "owners", level=1)] if any(r.get("owners") not in (None, r.get("net")) for r in recs) else []),
        _line(recs, "Earnings per share", "eps", "per"), _line(recs, "Share of profit paid as dividends", lambda r: div(r.get("dividends"), r.get("owners")), "pct"),
        _line(recs, "Bad loans / loans", "gnpa", "pct"), _line(recs, "Bad loans / loans, after provisions", "nnpa", "pct"), _line(recs, "Core capital ratio (CET1)", "cet1", "pct")]
    return table(id_, title, source, currency, cols, rows, note)


def adjust_eps(recs: list[Rec], others: list[Rec]) -> bool:
    """A filing shows earnings per share as they were on that day. After a 1:1 bonus issue every older figure is twice too high next to the new ones.
    TradingView restates its history, so where the filed figure is clearly above it, its figure is used. True when anything changed."""
    by_end = {(r["end"], r["months"]): r["eps"] for r in others if r.get("eps")}
    changed = False
    for r in recs:
        right = by_end.get((r["end"], r["months"]))
        if right and r.get("eps") and r["eps"] / right > 1.03:
            r["eps"], changed = right, True
    return changed


def gaps(recs: list[Rec]) -> str | None:
    """Names the periods that are missing between the first and the last column."""
    have = {r["end"] for r in recs}
    missing, end = [], recs[-1]["end"] if recs else ""
    while recs and end > recs[0]["end"]:
        end = back(end, recs[-1]["months"])
        if end not in have and end > recs[0]["end"]:
            missing.append(label(end))
    return f"Not on file: {', '.join(reversed(missing))}." if missing else None


def balance(recs: list[Rec], source: str, currency: str | None, lender: bool) -> Table | None:
    recs = [r for r in recs if r.get("total") is not None and r.get("equity") is not None]
    if not recs:
        return None
    cols = _cols(recs)

    def rest(r: Rec, *keys: str) -> float:  # what the named lines leave over, so both sides always add up to the total
        return r["total"] - sum(r.get(k) or 0 for k in keys)

    return table("balance", "Balance sheet", source, currency, cols, [
        _line(recs, "Share capital", "equity_cap"), _line(recs, "Reserves", "reserves"), _line(recs, "Shareholders' equity", "equity", level=2), _line(recs, "Outside owners of daughter companies", "minority"),
        _line(recs, "Borrowings and deposits" if lender else "Borrowings", "borrow"), _line(recs, "Deposits", "deposits", level=1), _line(recs, "Due within a year", "debt_cur", level=1),
        _line(recs, "Other liabilities", lambda r: rest(r, "equity", "minority", "borrow")), _line(recs, "Owed to suppliers", "payables", level=1),
        _line(recs, "Total liabilities", "total", level=2),
        _line(recs, "Fixed assets", "fixed"), _line(recs, "Goodwill and intangibles", "intangibles"), _line(recs, "Being built", "cwip"), _line(recs, "Investments", "invest"),
        _line(recs, "Other assets", lambda r: rest(r, "fixed", "intangibles", "cwip", "invest")), _line(recs, "Loans given", "loans", level=1), _line(recs, "Stock held", "inventory", level=1),
        _line(recs, "Owed by customers", "receivables", level=1), _line(recs, "Cash", "cash", level=1), _line(recs, "Total assets", "total", level=2)])


def cash(recs: list[Rec], source: str, currency: str | None) -> Table | None:
    recs = [r for r in recs if r.get("cfo") is not None]
    cols = _cols(recs)

    def out(key: str) -> Callable[[Rec], Num]:  # records hold what was spent; on this table money going out is negative
        return lambda r: None if r.get(key) is None else -r[key]

    return table("cash", "Cash flow", source, currency, cols, [
        _line(recs, "Cash from the business", "cfo", level=2), _line(recs, "Change in working capital", "wc_change", level=1), _line(recs, "Tax paid", out("tax_paid"), level=1),
        _line(recs, "Shares given to staff", "stock_pay", level=1),
        _line(recs, "Cash from investing", "cfi", level=2), _line(recs, "Capital spending", out("capex"), level=1), _line(recs, "Fixed assets sold", "asset_sales", level=1),
        _line(recs, "Cash from financing", "cff", level=2), _line(recs, "Money borrowed", "debt_in", level=1), _line(recs, "Loans paid back", out("debt_out"), level=1),
        _line(recs, "Interest paid", out("interest_paid"), level=1), _line(recs, "Dividends paid", out("dividends"), level=1), _line(recs, "Own shares bought", out("buybacks"), level=1),
        _line(recs, "Net cash flow", lambda r: r.get("netcash") if r.get("netcash") is not None else None if r.get("cfi") is None or r.get("cff") is None else r["cfo"] + r["cfi"] + r["cff"], level=2),
        _line(recs, "Free cash flow", "fcf"), _line(recs, "Cash from the business / operating profit", lambda r: div(r["cfo"], r.get("op")), "pct")])


# --- ratios by year ---------------------------------------------------------------------------------------------------------------------------
def ratios(recs: list[Rec], source: str, lender: bool) -> Table | None:
    """Worked out here from the statements above. A ratio that compares a year's flow with a balance uses the average of the year's start and end,
    or the end alone in the first year."""
    prev = {r["end"]: p for p, r in pairwise(recs) if p["end"] == back(r["end"], 12) and p.get("src") == r.get("src")}

    def avg(r: Rec, key: str | Callable[[Rec], Num]) -> Num:
        def one(x: Rec | None) -> Num:
            return None if x is None else x.get(key) if isinstance(key, str) else key(x)
        now, before = one(r), one(prev.get(r["end"]))
        return now if now is None or before is None else (now + before) / 2

    def capital(r: Rec) -> Num:
        return None if r.get("equity") is None or r.get("borrow") is None else r["equity"] + (r.get("minority") or 0) + r["borrow"]

    def days(top: str, bottom: str) -> Callable[[Rec], Num]:
        return lambda r: None if (x := div(r.get(top), r.get(bottom))) is None else x * 365

    def costs(r: Rec) -> Num:  # what the stock cost: the real line if there is one, else all running expenses
        return r.get("cogs") if r.get("cogs") is not None else r.get("expenses")

    def cost_days(key: str) -> Callable[[Rec], Num]:
        return lambda r: None if (x := div(r.get(key), costs(r))) is None else x * 365

    def cycle(r: Rec) -> Num:
        parts = [days("receivables", "sales")(r), cost_days("inventory")(r), cost_days("payables")(r)]
        return None if parts[0] is None or parts[2] is None else parts[0] + (parts[1] or 0) - parts[2]

    def working(r: Rec) -> Num:
        if r.get("ca") is None or r.get("cl") is None or not r.get("sales"):
            return None
        return (r["ca"] - (r.get("cash") or 0) - (r.get("invest_cur") or 0) - r["cl"]) / r["sales"] * 365

    # Profit before interest and tax is normally worked out from the two lines. Some US companies stopped giving their interest (Apple, 2024): then the
    # operating income they report is used, for EVERY year, so that no year is measured differently from the one next to it. The note says so.
    reported = any(r.get("pbt") is not None and r.get("interest") is None and r.get("ebit") is not None for r in recs)

    def ebit(r: Rec) -> Num:
        if reported:
            return r.get("ebit")
        return None if r.get("pbt") is None or r.get("interest") is None else r["pbt"] + r["interest"]

    def net_debt(r: Rec) -> Num:
        return None if r.get("borrow") is None or r.get("cash") is None else r["borrow"] - r["cash"] - (r.get("invest_cur") or 0)

    def to_sales(key: str) -> Callable[[Rec], Num]:
        return lambda r: div(r.get(key), r.get("sales"))

    def shares(r: Rec) -> Num:  # the number that turns the year's profit into its earnings per share
        return None if not r.get("eps") or not r.get("owners") or r["owners"] / r["eps"] <= 0 else r["owners"] / r["eps"]

    groups: list[tuple[str, list[tuple[str, str, Callable[[Rec], Num]]]]] = [
        ("Returns", [("Return on equity (ROE)", "pct", lambda r: div(r.get("owners"), avg(r, "equity"))), ("Return on assets (ROA)", "pct", lambda r: div(r.get("net"), avg(r, "total"))),
                     *([] if lender else [("Return on capital employed (ROCE)", "pct", lambda r: div(ebit(r), avg(r, capital)))]),
                     ("Cash return on capital", "pct", lambda r: None if lender else div(r.get("cfo"), avg(r, capital)))]),
        ("Why ROE is what it is", [("Net margin", "pct", lambda r: div(r.get("owners"), r.get("sales"))), ("Sales / assets", "x", lambda r: div(r.get("sales"), avg(r, "total"))),
                                   ("Assets / equity", "x", lambda r: div(avg(r, "total"), avg(r, "equity")))]),
        ("Margins", [("Gross margin", "pct", to_sales("gross")), *([] if lender else [("Operating margin", "pct", to_sales("op")), ("After depreciation (EBIT)", "pct", lambda r: div(minus(r.get("op"), r.get("dep")), r.get("sales")))]),
                     ("Before tax", "pct", to_sales("pbt")), ("Free cash flow margin", "pct", lambda r: None if lender else div(r.get("fcf"), r.get("sales")))]),
        ("Where each unit of sales goes", [("Raw materials", "pct", to_sales("materials")), ("Staff", "pct", to_sales("staff")), ("Selling and admin", "pct", to_sales("sga")), ("Research and development", "pct", to_sales("rnd")),
                                           ("Other expenses", "pct", to_sales("other_exp")), ("Depreciation", "pct", to_sales("dep")), ("Interest", "pct", to_sales("interest")), ("Tax", "pct", to_sales("tax"))]),
        ("Days", [] if lender else [("Customers take to pay", "days", days("receivables", "sales")), ("Stock is held", "days", cost_days("inventory")), ("Company takes to pay suppliers", "days", cost_days("payables")),
                                    ("Cash tied up (cash cycle)", "days", cycle), ("Working capital", "days", working)]),
        ("Lending", [] if not lender else [("Interest paid / revenue", "pct", to_sales("interest")), ("Set aside for bad loans / loans", "pct", lambda r: div(r.get("provisions"), avg(r, "loans"))),
                                           ("Loans / deposits", "pct", lambda r: div(r.get("loans"), r.get("deposits"))), ("Loans / assets", "pct", lambda r: div(r.get("loans"), r.get("total"))),
                                           ("Revenue / loans", "pct", lambda r: div(r.get("sales"), avg(r, "loans"))), ("Equity / assets", "pct", lambda r: div(r.get("equity"), r.get("total")))]),
        ("Can it pay its bills", [] if lender else [("Current ratio", "x", lambda r: div(r.get("ca"), r.get("cl"))),
                                                    ("Quick ratio", "x", lambda r: div(minus(r.get("ca"), r.get("inventory") or 0), r.get("cl"))), ("Cash ratio", "x", lambda r: div(r.get("cash"), r.get("cl"))),
                                                    ("Profit before interest and tax / interest", "x", lambda r: div(ebit(r), r.get("interest"))), ("Cash from the business / interest", "x", lambda r: div(r.get("cfo"), r.get("interest")))]),
        ("Debt", [("Debt / equity", "x", lambda r: div(r.get("borrow"), r.get("equity"))), ("Debt / assets", "x", lambda r: div(r.get("borrow"), r.get("total"))),
                  *([] if lender else [("Net debt / operating profit", "x", lambda r: div(net_debt(r), r.get("op"))), ("Debt / cash from the business", "x", lambda r: div(r.get("borrow"), r.get("cfo"))),
                                       ("Interest rate paid on debt", "pct", lambda r: div(r.get("interest"), avg(r, "borrow")))])]),
        ("How hard the assets work", [] if lender else [("Sales / fixed assets", "x", lambda r: div(r.get("sales"), avg(r, "fixed"))), ("Capital spending / sales", "pct", to_sales("capex")),
                                                        ("Capital spending / depreciation", "x", lambda r: div(r.get("capex"), r.get("dep")))]),
        ("Is the profit real cash", [] if lender else [("Cash from the business / operating profit", "pct", lambda r: div(r.get("cfo"), r.get("op"))), ("Cash from the business / net profit", "pct", lambda r: div(r.get("cfo"), r.get("net"))),
                                                       ("Free cash flow / net profit", "pct", lambda r: div(r.get("fcf"), r.get("net"))),
                                                       ("Profit not backed by cash / assets", "pct", lambda r: div(minus(r.get("net"), r.get("cfo")), avg(r, "total")))]),
        ("Per share", [("Earnings", "per", lambda r: r.get("eps")), ("Sales", "per", lambda r: div(r.get("sales"), shares(r))), ("Book value", "per", lambda r: div(r.get("equity"), shares(r))),
                       ("Cash from the business", "per", lambda r: div(r.get("cfo"), shares(r))), ("Free cash flow", "per", lambda r: None if lender else div(r.get("fcf"), shares(r)))]),
        ("Dividends", [("Share of profit paid out", "pct", lambda r: div(r.get("dividends"), r.get("owners"))), ("Dividends and buybacks / net profit", "pct", lambda r: None if r.get("buybacks") is None else div((r.get("dividends") or 0) + r["buybacks"], r.get("owners")))]),
    ]
    rows = [{**_line(recs, name, get, kind), "group": group} for group, lines in groups for name, kind, get in lines]
    for key, name in (("sales", "Sales"), ("op", "Operating profit"), ("net", "Net profit"), ("eps", "Earnings per share"), ("total", "Total assets"), ("equity", "Equity"), ("cfo", "Cash from the business")):
        if not (lender and key == "op"):
            rows.append({"label": name, "kind": "pct", "level": 0, "group": "Growth in a year", "v": _year_ago(recs, key)})
    return table("ratios", "Ratios by year", source, None, _cols(recs), rows,
                 "Worked out by OpenTerm from the statements. Balances are the average of the start and the end of the year."
                 + (" Interest is not given for every year, so ROCE uses the operating income that the company reports." if reported and not lender else ""))


# --- the long view ------------------------------------------------------------------------------------------------------------------------------
def long_view(id_: str, title: str, recs: list[Rec], source: str, currency: str | None, closes: dict[str, float] | None = None) -> Table | None:
    """About 20 years (or 32 quarters) of headline lines. `closes` = {"2026-03": share price at the end of that month}."""
    def price(r: Rec) -> Num:
        return (closes or {}).get(r["end"][:7])

    rows = [_line(recs, "Sales", "sales", level=2), {"label": "Growth in a year", "kind": "pct", "level": 1, "v": _year_ago(recs, "sales")}, _line(recs, "Gross profit", "gross"),
            _line(recs, "Operating profit (EBITDA)", "op", level=2), _line(recs, "Margin", lambda r: div(r.get("op"), r.get("sales")), "pct", 1),
            _line(recs, "Net profit", "net", level=2), {"label": "Growth in a year", "kind": "pct", "level": 1, "v": _year_ago(recs, "net")},
            _line(recs, "Net margin", lambda r: div(r.get("net"), r.get("sales")), "pct", 1), _line(recs, "Free cash flow", "fcf"), _line(recs, "Total assets", "total"), _line(recs, "Debt", "borrow"),
            _line(recs, "Debt / assets", lambda r: div(r.get("borrow"), r.get("total")), "x", 1), _line(recs, "Earnings per share", "eps", "per"), _line(recs, "Dividend per share", "dps", "per")]
    if closes:
        rows += [_line(recs, "Share price at the end", price, "per"), _line(recs, "Price / earnings", lambda r: div(price(r), r.get("eps")), "x", 1),
                 _line(recs, "Dividend yield", lambda r: div(r.get("dps"), price(r)), "pct", 1)]
    return table(id_, title, source, currency, [{"end": r["end"], "label": label(r["end"])} for r in recs], rows)


def cagr(new: Num, old: Num, years: int) -> Num:
    """Yearly growth that turns `old` into `new` over `years`; None when either is not above zero."""
    return None if new is None or old is None or new <= 0 or old <= 0 else (new / old) ** (1 / years) - 1


def growth_boxes(years: list[Rec], quarters: list[Rec], roe: Table | None, closes: dict[str, float], today: date) -> list[dict]:
    """Yearly growth over 10, 5, 3 and 1 years for sales, profit and the share price, and the average return on equity."""
    by_end = {r["end"]: r for r in years}
    boxes = []
    for title, key in (("Sales growth", "sales"), ("Profit growth", "net"), ("Earnings per share growth", "eps")):
        if years:
            end = years[-1]["end"]
            rows = [[f"{n} years" if n > 1 else "Last year", cagr(years[-1].get(key), (by_end.get(back(end, 12 * n)) or {}).get(key), n)] for n in (15, 10, 5, 3, 1)]
            now, before = quarters[-4:], quarters[-8:-4]
            if len(before) == 4 and all(r.get(key) is not None for r in (*now, *before)):
                rows.append(["Last 12 months", growth(sum(r[key] for r in now), sum(r[key] for r in before))])
            boxes.append({"title": title, "rows": rows})
    if closes:
        last = closes[max(closes)]
        month = f"{today:%Y-%m}-01"
        boxes.append({"title": "Share price, growth in a year", "rows": [[f"{n} years" if n > 1 else "Last year", cagr(last, closes.get(back(month, 12 * n)[:7]), n)] for n in (15, 10, 5, 3, 1)]})
    line = next((r["v"] for r in (roe or {}).get("rows", []) if r["label"].startswith("Return on equity")), [])
    if any(v is not None for v in line):
        def mean(n: int) -> Num:
            part = line[-n:]
            return sum(part) / n if len(part) == n and None not in part else None
        boxes.append({"title": "Average return on equity", "rows": [[f"{n} years" if n > 1 else "Last year", mean(n)] for n in (10, 5, 3, 1)]})
    return [{**b, "rows": [r for r in b["rows"] if r[1] is not None]} for b in boxes if any(r[1] is not None for r in b["rows"])]


def holdings(quarters: list[dict], source: str) -> Table | None:
    """Who owns the company, one column per quarter: [{end, promoters, foreign, ...}] oldest first."""
    names = (("Promoters", "promoters", 2), ("Foreign funds", "foreign", 2), ("Indian institutions", "domestic", 2), ("Mutual funds", "funds", 1), ("Insurers", "insurance", 1),
             ("Government", "government", 2), ("Public", "public", 2))
    rows = [_line(quarters, name, key, "pct", level) for name, key, level in names]
    rows.append(_line(quarters, "Number of shareholders", "count", "n"))
    return table("owners", "Who owns it", source, None, [{"end": q["end"], "label": label(q["end"])} for q in quarters], rows)
