"""The TradingView side of FA's deeper views: one request gives about 20 years of headline figures and 100 ratios for a company in any country.

Pure functions: what to ask, and how to read the answer. `providers/tradingview.py` sends it.

- A column ending in `_fy_h` is a list with one value per financial year, newest first; `_fq_h` the same by quarter (up to 32).
- `price_conversion: to_symbol false` asks for money in the currency the share trades in (pounds, not pence). Without it some columns come in dollars.
"""

from __future__ import annotations

from calendar import monthrange
from datetime import UTC, datetime
from typing import Any

from ..providers.keyed_market import fnum
from .records import Rec, settle

MONEY = {"price_conversion": {"to_symbol": False}}
# Yahoo's ending of a symbol -> TradingView's name(s) for that exchange
EXCHANGES: dict[str, tuple[str, ...]] = {
    "NS": ("NSE",), "BO": ("BSE",), "L": ("LSE",), "DE": ("XETR",), "F": ("FWB",), "PA": ("EURONEXT",), "AS": ("EURONEXT",), "BR": ("EURONEXT",), "LS": ("EURONEXT",),
    "IR": ("EURONEXT",), "MI": ("MIL",), "MC": ("BME",), "SW": ("SIX",), "ST": ("OMXSTO",), "CO": ("OMXCOP",), "HE": ("OMXHEX",), "OL": ("OSL",), "T": ("TSE",), "HK": ("HKEX",),
    "AX": ("ASX",), "TO": ("TSX",), "V": ("TSXV",), "KS": ("KRX",), "KQ": ("KRX",), "SS": ("SSE",), "SZ": ("SZSE",), "TW": ("TWSE",), "TWO": ("TPEX",), "SA": ("BMFBOVESPA",),
    "MX": ("BMV",), "SI": ("SGX",), "JK": ("IDX",), "BK": ("SET",), "NZ": ("NZX",), "TA": ("TASE",), "JO": ("JSE",), "SR": ("TADAWUL",), "IS": ("BIST",), "VI": ("VIE",),
    "WA": ("GPW",), "BA": ("BCBA",), "QA": ("QSE",), "CA": ("EGX",), "VN": ("HOSE", "HNX")}
US = ("NASDAQ", "NYSE", "AMEX")
DOTTED = ("TO", "V")  # share classes are written with a dot in North America (RCI.B) and with _ everywhere else (VOLV_B)


def tickers(symbol: str) -> list[str]:
    """`VOD.L` -> [`LSE:VOD`]. Empty = not a share of a market TradingView lists (an index, a currency pair, a coin)."""
    base, dot, suffix = symbol.strip().upper().rpartition(".")
    if not dot:
        return [f"{e}:{suffix.replace('-', '.')}" for e in US] if suffix.replace("-", "").isalnum() else []
    if suffix not in EXCHANGES or not base:
        return []
    name = base.replace("-", "." if suffix in DOTTED else "_")
    if suffix == "HK" and name.isdigit():
        name = str(int(name))  # Yahoo pads Hong Kong numbers to four digits, TradingView does not
    names = [f"{e}:{name}" for e in EXCHANGES[suffix]]
    return [*names, *(f"{n}." for n in names)] if suffix == "L" else names  # London writes short names with a dot at the end (BP.)


_BACK = {names[0]: s for s, names in reversed(list(EXCHANGES.items()))}


def yahoo_symbol(ticker: str) -> str | None:
    """`NSE:BAJAJ_AUTO` -> `BAJAJ-AUTO.NS`; None when one exchange name covers several Yahoo endings (Euronext, Korea) and the name cannot tell which."""
    exchange, _, name = ticker.partition(":")
    if exchange in US:
        return name.replace(".", "-")
    if exchange in ("EURONEXT", "KRX") or exchange not in _BACK:
        return None
    suffix = _BACK[exchange]
    if suffix == "HK" and name.isdigit():
        name = name.zfill(4)
    return name.rstrip(".").replace("_", "-").replace(".", "-") + "." + suffix


_HISTORY = {"total_revenue": "sales", "gross_profit": "gross", "ebitda": "op", "net_income": "net", "earnings_per_share_diluted": "eps",
            "total_assets": "total", "total_debt": "borrow", "free_cash_flow": "fcf", "dps_common_stock_prim_issue": "dps"}
_ABOUT = ["name", "description", "exchange", "country", "sector", "industry", "currency", "fundamental_currency_code", "close", "market_cap_basic", "price_52_week_high",
          "price_52_week_low", "fiscal_period_end_fy", "fiscal_period_end_fq", "number_of_employees_fy", "number_of_shareholders_fy", "float_shares_percent_current",
          "total_shares_outstanding_current", "beta_1_year", "earnings_release_next_date"]

# (group, label, column name without its ending, kind). Kind: x = times, pct = percent, per = money per share, n = plain number, days.
RATIOS: list[tuple[str, str, str, str]] = [
    ("Price compared with results", "Price / earnings", "price_earnings", "x"), ("Price compared with results", "Price / earnings / growth (PEG)", "price_earnings_growth", "x"),
    ("Price compared with results", "Price / sales", "price_revenue", "x"), ("Price compared with results", "Price / book value", "price_book", "x"),
    ("Price compared with results", "Price / operating cash flow", "price_to_cash_f_operating_activities", "x"), ("Price compared with results", "Price / free cash flow", "price_free_cash_flow", "x"),
    ("Price compared with results", "Price / working capital", "price_to_working_capital", "x"),
    ("Price compared with results", "Company value (EV) / sales", "enterprise_value_to_revenue", "x"), ("Price compared with results", "EV / gross profit", "enterprise_value_to_gross_profit", "x"),
    ("Price compared with results", "EV / EBITDA", "enterprise_value_ebitda", "x"), ("Price compared with results", "EV / operating profit (EBIT)", "enterprise_value_to_ebit", "x"),
    ("Price compared with results", "EV / free cash flow", "enterprise_value_to_free_cash_flow", "x"), ("Price compared with results", "Tobin's Q", "tobin_q_ratio", "x"),
    ("Margins", "Gross margin", "gross_margin", "pct"), ("Margins", "EBITDA margin", "ebitda_margin", "pct"), ("Margins", "Operating margin", "operating_margin", "pct"),
    ("Margins", "Margin before tax", "pre_tax_margin", "pct"), ("Margins", "Net margin", "net_margin", "pct"), ("Margins", "Free cash flow margin", "free_cash_flow_margin", "pct"),
    ("Margins", "Research and development / sales", "research_and_dev_ratio", "pct"), ("Margins", "Selling and admin costs / sales", "sell_gen_admin_exp_other_ratio", "pct"),
    ("Returns", "Return on equity (ROE)", "return_on_equity", "pct"), ("Returns", "Return on common equity", "return_on_common_equity", "pct"),
    ("Returns", "ROE adjusted for price / book", "return_on_equity_adjust_to_book", "pct"), ("Returns", "Return on capital employed (ROCE)", "return_on_capital_employed", "pct"),
    ("Returns", "Return on invested capital (ROIC)", "return_on_invested_capital", "pct"), ("Returns", "Return on total capital", "return_on_total_capital", "pct"),
    ("Returns", "Return on assets (ROA)", "return_on_assets", "pct"), ("Returns", "Return on tangible assets", "return_on_tang_assets", "pct"),
    ("Returns", "Return on tangible equity", "return_on_tang_equity", "pct"), ("Returns", "Growth it can pay for itself", "sustainable_growth_rate", "pct"),
    ("Can it pay its bills", "Current ratio", "current_ratio", "x"), ("Can it pay its bills", "Quick ratio", "quick_ratio", "x"),
    ("Can it pay its bills", "Cash / bills due in a year", "cash_n_short_term_invest_to_total_current_liabilities", "x"), ("Can it pay its bills", "Cash / debt", "cash_n_short_term_invest_to_total_debt", "x"),
    ("Can it pay its bills", "Operating profit / interest", "interst_cover", "x"), ("Can it pay its bills", "EBITDA / interest", "ebitda_interst_cover", "x"),
    ("Can it pay its bills", "EBITDA less capital spending / interest", "ebitda_less_capex_interst_cover", "x"),
    ("Debt", "Debt / equity", "debt_to_equity", "x"), ("Debt", "Long-term debt / equity", "long_term_debt_to_equity", "x"), ("Debt", "Debt / assets", "debt_to_asset", "x"),
    ("Debt", "Long-term debt / assets", "long_term_debt_to_assets", "x"), ("Debt", "Debt / capital", "total_debt_to_capital", "x"), ("Debt", "Debt / sales", "debt_to_revenue", "x"),
    ("Debt", "Debt / EBITDA", "total_debt_to_ebitda", "x"), ("Debt", "Net debt / EBITDA", "net_debt_to_ebitda", "x"), ("Debt", "Equity / assets", "shrhldrs_equity_to_total_assets", "x"),
    ("Debt", "Assets / equity", "total_assets_to_equity", "x"), ("Debt", "Interest rate it pays", "effective_interest_rate_on_debt", "pct"),
    ("How hard the assets work", "Sales / assets", "asset_turnover", "x"), ("How hard the assets work", "Sales / fixed assets", "fixed_assets_turnover", "x"),
    ("How hard the assets work", "Cost of sales / stock held", "invent_turnover", "x"), ("How hard the assets work", "Sales / money owed by customers", "receivables_turnover", "x"),
    ("Per share", "Earnings per share (basic)", "earnings_per_share_basic", "per"), ("Per share", "Earnings per share (diluted)", "earnings_per_share_diluted", "per"),
    ("Per share", "Sales per share", "revenue_per_share", "per"), ("Per share", "EBITDA per share", "ebitda_per_share", "per"), ("Per share", "Operating profit per share", "ebit_per_share", "per"),
    ("Per share", "Operating cash flow per share", "operating_cash_flow_per_share", "per"), ("Per share", "Free cash flow per share", "free_cash_flow_per_share", "per"),
    ("Per share", "Capital spending per share", "capex_per_share", "per"), ("Per share", "Book value per share", "book_value_per_share", "per"),
    ("Per share", "Tangible book value per share", "book_tangible_per_share", "per"), ("Per share", "Cash per share", "cash_per_share", "per"), ("Per share", "Debt per share", "total_debt_per_share", "per"),
    ("Per share", "Working capital per share", "working_capital_per_share", "per"), ("Per share", "Net current assets per share", "ncavps_ratio", "per"),
    ("Dividends and buybacks", "Dividend yield", "dividends_yield", "pct"), ("Dividends and buybacks", "Share of profit paid out", "dividend_payout_ratio", "pct"),
    ("Dividends and buybacks", "Cash flow / dividends", "cash_dividend_coverage_ratio", "x"), ("Dividends and buybacks", "Shares bought back", "share_buyback_ratio", "pct"),
    ("Health scores", "Altman Z (below 1.8 is a warning)", "altman_z_score", "n"), ("Health scores", "Piotroski F (0 to 9, higher is better)", "piotroski_f_score", "n"),
    ("Health scores", "Zmijewski (above 0 is a warning)", "zmijewski_score", "n"), ("Health scores", "Sloan ratio (profit not backed by cash)", "sloan_ratio", "pct"),
    ("Per employee", "Sales per employee", "revenue_per_employee", "money"), ("Per employee", "Net profit per employee", "net_income_per_employee", "money"),
    ("Per employee", "Operating profit per employee", "oper_income_per_employee", "money"), ("Per employee", "Free cash flow per employee", "free_cash_flow_per_employee", "money"),
]
# name -> which endings exist (from TradingView's own field list, 2027-01-02). A column that does not exist would fail the whole request.
_NOW = ("ttm", "current")
ENDINGS: dict[str, str] = {
    "price_earnings": "ttm", "price_earnings_growth": "ttm", "price_revenue": "ttm", "price_book": "fq", "price_to_cash_f_operating_activities": "ttm", "price_free_cash_flow": "ttm",
    "price_to_working_capital": "fq", "enterprise_value_to_revenue": "ttm", "enterprise_value_to_gross_profit": "ttm", "enterprise_value_ebitda": "ttm", "enterprise_value_to_ebit": "ttm",
    "enterprise_value_to_free_cash_flow": "ttm", "tobin_q_ratio": "fq fy", "pre_tax_margin": "ttm", "return_on_equity": "fq fy", "return_on_capital_employed": "fq fy",
    "return_on_invested_capital": "fq fy", "return_on_total_capital": "fq fy", "return_on_assets": "fq fy", "return_on_tang_assets": "fq fy", "return_on_tang_equity": "fq fy",
    "current_ratio": "current fq fy", "quick_ratio": "current fq fy", "cash_n_short_term_invest_to_total_current_liabilities": "fq fy", "cash_n_short_term_invest_to_total_debt": "fq fy",
    "debt_to_equity": "fq fy", "long_term_debt_to_equity": "fq", "debt_to_asset": "fq fy", "long_term_debt_to_assets": "fq fy", "total_debt_to_capital": "fq fy", "total_debt_to_ebitda": "fq fy",
    "net_debt_to_ebitda": "fq fy", "shrhldrs_equity_to_total_assets": "fq fy", "total_assets_to_equity": "fq fy", "asset_turnover": "current fy", "fixed_assets_turnover": "fq fy",
    "invent_turnover": "current fy", "receivables_turnover": "fq fy", "earnings_per_share_basic": "ttm fq fy", "earnings_per_share_diluted": "ttm fq fy",
    "revenue_per_share": "ttm fq fy", "ebitda_per_share": "ttm fq fy", "ebit_per_share": "ttm fq fy", "operating_cash_flow_per_share": "ttm fq fy", "free_cash_flow_per_share": "ttm fq fy",
    "capex_per_share": "ttm fq fy", "book_value_per_share": "fq fy", "book_tangible_per_share": "fq fy", "cash_per_share": "fq fy", "total_debt_per_share": "fq fy",
    "working_capital_per_share": "fq fy", "ncavps_ratio": "fq fy", "dividends_yield": "current fy", "share_buyback_ratio": "fq fy", "altman_z_score": "ttm",
    "revenue_per_employee": "fy", "net_income_per_employee": "fy", "oper_income_per_employee": "fy", "free_cash_flow_per_employee": "fy"}
_DEFAULT = "ttm fy"


def _ratio_columns() -> list[str]:
    return [f"{name}_{end}" for _, _, name, _ in RATIOS for end in ENDINGS.get(name, _DEFAULT).split()]


COLUMNS = [*_ABOUT, *(c + e for c in _HISTORY for e in (("_fy_h",) if c.startswith("dps") else ("_fy_h", "_fq_h"))), *_ratio_columns()]


def company_query(symbol: str) -> dict[str, Any]:
    return {"symbols": {"tickers": tickers(symbol)}, "columns": COLUMNS, **MONEY}


def back(end: str, months: int) -> str:
    """The month end that is `months` before a month end."""
    y, m = int(end[:4]), int(end[5:7]) - months
    y, m = y + (m - 1) // 12, (m - 1) % 12 + 1
    return f"{y}-{m:02d}-{monthrange(y, m)[1]:02d}"


def _end(v: Any) -> str | None:
    n = fnum(v)
    return None if n is None else back(datetime.fromtimestamp(n, UTC).date().isoformat(), 0)


def _series(d: dict[str, Any], ending: str, end: str | None, step: int) -> list[Rec]:
    """Lists, newest first -> records, oldest first. TradingView gives the end of the newest period only: the others are whole years (quarters) before it."""
    lists = {ours: v for c, ours in _HISTORY.items() if isinstance(v := d.get(c + ending), list)}
    if end is None or not lists:
        return []
    out = []
    for i in range(max(map(len, lists.values()))):
        r = {"end": back(end, step * i), "months": step, **{k: fnum(v[i]) for k, v in lists.items() if i < len(v)}}
        if r.get("sales") is not None or r.get("net") is not None:
            out.append(settle(r))
    return out[::-1]


def read_company(body: Any) -> dict[str, Any] | None:
    """The scan answer -> {about, A, Q, ratios}; None when TradingView does not know the share."""
    rows = (body or {}).get("data") or []
    if not rows:
        return None
    d = dict(zip(COLUMNS, rows[0].get("d") or [], strict=False))
    about = {k: d.get(k) for k in _ABOUT}
    about |= {"ticker": rows[0].get("s"), "fy_end": _end(d["fiscal_period_end_fy"]), "fq_end": _end(d["fiscal_period_end_fq"])}
    ratios = []
    for group, label, name, kind in RATIOS:
        v = {e: fnum(d.get(f"{name}_{e}")) for e in ENDINGS.get(name, _DEFAULT).split()}
        if kind == "pct":
            v = {k: None if x is None else x / 100 for k, x in v.items()}
        row = {"group": group, "label": label, "kind": kind, "now": next((v[e] for e in _NOW if v.get(e) is not None), None), "fq": v.get("fq"), "fy": v.get("fy")}
        if any(row[k] is not None for k in ("now", "fq", "fy")):
            ratios.append(row)
    return {"about": about, "A": _series(d, "_fy_h", about["fy_end"], 12), "Q": _series(d, "_fq_h", about["fq_end"], 3), "ratios": ratios}


# --- companies in the same business ------------------------------------------------------------------------------------------------------
PEER_COLS = ["name", "description", "close", "market_cap_basic", "price_earnings_ttm", "dividends_yield_current", "net_income_fq", "net_income_yoy_growth_fq", "total_revenue_fq",
             "total_revenue_yoy_growth_fq", "return_on_capital_employed_fy", "return_on_equity_fy", "price_book_fq", "enterprise_value_ebitda_ttm", "operating_margin_ttm", "debt_to_equity_fq", "Perf.Y"]
PEER_KEYS = ["name", "title", "price", "cap", "pe", "yield", "net_q", "net_yoy", "sales_q", "sales_yoy", "roce", "roe", "pb", "ev_ebitda", "margin", "de", "year"]
_PCT = ("yield", "net_yoy", "sales_yoy", "roce", "roe", "margin", "year")


def peers_query(exchange: str, industry: str) -> dict[str, Any]:
    """The 60 largest companies of one industry on the same exchange (the US exchanges count as one market)."""
    return {"columns": PEER_COLS, "filter": [{"left": "exchange", "operation": "in_range", "right": list(US) if exchange in US else [exchange]},
                                             {"left": "industry", "operation": "equal", "right": industry}, {"left": "type", "operation": "equal", "right": "stock"},
                                             {"left": "is_primary", "operation": "equal", "right": True}],
            "sort": {"sortBy": "market_cap_basic", "sortOrder": "desc"}, "range": [0, 60], **MONEY}


def read_peers(body: Any, ticker: str, want: int = 12) -> dict[str, Any] | None:
    """The company itself and the others nearest to it in size, largest first, with the middle value of each column."""
    rows = []
    for r in (body or {}).get("data") or []:
        d: dict[str, Any] = dict(zip(PEER_KEYS, r.get("d") or [], strict=False))
        exchange, _, name = str(r.get("s")).partition(":")
        if exchange == "NSE" and "." in name:
            continue  # partly paid shares: the same company a second time
        d |= {k: fnum(d.get(k)) for k in PEER_KEYS[2:]}
        d |= {k: d[k] / 100 for k in _PCT if d[k] is not None}
        rows.append({**d, "ticker": r["s"], "symbol": yahoo_symbol(r["s"]), "self": r["s"] == ticker})
    me = next((i for i, r in enumerate(rows) if r["self"]), None)
    if len(rows) < 2:
        return None
    start = 0 if me is None else min(max(0, me - want // 2), max(0, len(rows) - want))
    shown = rows[start:start + want]
    middle = {}
    for k in PEER_KEYS[3:]:
        v = sorted(r[k] for r in rows if r[k] is not None)
        middle[k] = None if not v else (v[(len(v) - 1) // 2] + v[len(v) // 2]) / 2
    return {"rows": shown, "median": middle, "count": len(rows), "rank": None if me is None else me + 1}
