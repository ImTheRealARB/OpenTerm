"""Company accounts (FA) for Indian listings, from Yahoo's fundamentals time series. Keyless and unofficial.

SEC EDGAR only has companies that file with the SEC, so `RELIANCE.NS FA` used to be an empty panel. Yahoo publishes the
income statement, balance sheet and cash flow of NSE (.NS) and BSE (.BO) companies: about four years and five quarters.

What a reader must know, and how it is handled here:
- CURRENCY. The accounts are in the company's REPORTING currency, which is not always rupees: Infosys reports in US dollars
  while its share trades in rupees. Every money row therefore carries its real currency as its unit.
- MIXED CURRENCIES. Yahoo can switch currency between years (HCL Technologies: older years USD, newer INR). Numbers in two
  currencies side by side would read as a growth rate that never happened, so only periods in the NEWEST period's currency
  are kept, and a note says which periods were left out.
- GAPS. Most Indian companies have no EPS, share count or quarterly cash flow at Yahoo, and banks have no gross profit or
  operating income. A missing line stays blank; it is never estimated.

DCF, SCORE and the other calculators still take SEC filers only (`service.sec_only`): they combine per-share prices with the
accounts, which is wrong when the two are in different currencies. That needs its own work first.
"""

from __future__ import annotations

from datetime import date
from typing import Any

from .base import ProviderError
from .http import SEARCH_BASE
from .keyed_market import build_fa, fnum
from .sec import FUNDAMENTALS
from .yahoo import YahooProvider

URL = SEARCH_BASE + "/ws/fundamentals-timeseries/v1/finance/timeseries/{symbol}"
SUFFIXES = (".NS", ".BO")
PERIOD1 = 493590046  # 1985: "everything you have" (Yahoo then answers its own maximum, about 4 years / 5 quarters)
PREFIX = {"A": "annual", "Q": "quarterly"}
PERIOD_TYPE = {"A": "12M", "Q": "3M"}  # a value of any other length (a year-to-date total, say) must not enter the column


def _abs(v: float) -> float:
    return abs(v)


# sec_parse.ROWS key -> (statement, Yahoo field(s), transform). Yahoo writes capex, dividends and buybacks as negative cash
# flows; OpenTerm's rows are positive amounts (like SEC's "payments"), so those three are made positive.
# A tuple means "the first one Yahoo filled".
FIELDS: dict[str, tuple[str, str | tuple[str, ...], Any]] = {
    "revenue": ("IS", ("TotalRevenue", "OperatingRevenue"), None), "cost_of_revenue": ("IS", "CostOfRevenue", None),
    "gross_profit": ("IS", "GrossProfit", None), "rnd": ("IS", "ResearchAndDevelopment", None),
    "sga": ("IS", "SellingGeneralAndAdministration", None), "operating_income": ("IS", "OperatingIncome", None),
    "pretax_income": ("IS", "PretaxIncome", None), "income_tax": ("IS", "TaxProvision", None),
    "interest_expense": ("IS", "InterestExpense", None), "net_income": ("IS", "NetIncome", None),
    "eps_basic": ("IS", "BasicEPS", None), "eps_diluted": ("IS", "DilutedEPS", None),
    "shares_diluted": ("IS", "DilutedAverageShares", None),
    "cash": ("BS", "CashAndCashEquivalents", None), "current_assets": ("BS", "CurrentAssets", None),
    "total_assets": ("BS", "TotalAssets", None), "current_liabilities": ("BS", "CurrentLiabilities", None),
    "total_liabilities": ("BS", "TotalLiabilitiesNetMinorityInterest", None), "current_debt": ("BS", "CurrentDebt", None),
    "long_term_debt": ("BS", "LongTermDebt", None), "equity": ("BS", "StockholdersEquity", None),
    "operating_cf": ("CF", "OperatingCashFlow", None), "capex": ("CF", "CapitalExpenditure", _abs),
    "investing_cf": ("CF", "InvestingCashFlow", None), "financing_cf": ("CF", "FinancingCashFlow", None),
    "dividends": ("CF", "CashDividendsPaid", _abs), "buybacks": ("CF", "RepurchaseOfCapitalStock", _abs),
    "da": ("CF", "ReconciledDepreciation", None),
}
# Yahoo field -> its statement, in a fixed order (the order is part of the request, and fixture mode replays by request).
STATEMENT_OF: dict[str, str] = {
    f: spec[0] for spec in FIELDS.values() for f in ((spec[1],) if isinstance(spec[1], str) else spec[1])
}
TYPES = ",".join(p + f for p in PREFIX.values() for f in STATEMENT_OF)


def query(now: float) -> dict[str, str]:
    """The request for one company. period2 must be near today: with a date decades ahead (tried: the year 2100) Yahoo
    answers 200 with every series EMPTY, which looks exactly like a company without accounts."""
    return {"type": TYPES, "period1": str(PERIOD1), "period2": str(int(now))}


def covers(symbol: str) -> bool:
    """True for a share listed on the NSE or BSE."""
    return symbol.strip().upper().endswith(SUFFIXES)


def _reports(result: list[dict], mode: str) -> tuple[dict[str, dict[str, dict]], dict[str, str]]:
    """The series of one view, turned from one-list-per-field into one-row-per-period.

    Returns ({statement: {period end: {"date": end, field: value}}}, {period end: currency})."""
    out: dict[str, dict[str, dict]] = {"IS": {}, "BS": {}, "CF": {}}
    currency: dict[str, str] = {}
    mixed: set[str] = set()
    for series in result:
        name = ((series.get("meta") or {}).get("type") or [""])[0]
        field = name.removeprefix(PREFIX[mode])
        stmt = STATEMENT_OF.get(field)
        if not name.startswith(PREFIX[mode]) or stmt is None:
            continue
        for v in series.get(name) or []:  # Yahoo pads missing periods with null
            if not v or v.get("periodType") != PERIOD_TYPE[mode] or not v.get("asOfDate"):
                continue
            raw = fnum((v.get("reportedValue") or {}).get("raw"))
            if raw is None:
                continue
            end = v["asOfDate"]
            out[stmt].setdefault(end, {"date": end})[field] = raw
            # Share counts have no currency of their own, so they do not vote.
            if (cur := v.get("currencyCode")) and field != "DilutedAverageShares" and currency.setdefault(end, cur) != cur:
                mixed.add(end)
    for end in mixed:  # one period in two currencies cannot be shown under one unit
        currency[end] = "MIXED"
    return out, currency


def _fiscal(end: str, year_end_month: int | None, mode: str) -> tuple[str, int | None, str | None]:
    """Column label. An Indian fiscal year is named after the calendar year it ENDS in: April 2025 to March 2026 is FY2026.

    A quarter that does not sit on a quarter boundary of that year (the company moved its year end) is named by its date."""
    d = date.fromisoformat(end)
    if year_end_month is None:
        return end, None, None
    months_left = (year_end_month - d.month) % 12
    fy = d.year + (1 if d.month > year_end_month else 0)
    if mode == "A":
        return (f"FY{fy}", fy, "FY") if months_left == 0 else (end, None, None)
    if months_left % 3:
        return end, None, None
    q = 4 - months_left // 3
    return f"Q{q} FY{fy}", fy, f"Q{q}"


def statements_from_body(symbol: str, body: Any, source: str, as_of: float) -> dict:
    """The FA payload in the same shape `sec_parse.parse_companyfacts` gives, so the FA panel reads it unchanged."""
    ts = body.get("timeseries") if isinstance(body, dict) else None
    if not isinstance(ts, dict) or ts.get("error"):
        raise ProviderError("unavailable", f"unexpected Yahoo statements answer: {(ts or {}).get('error') or 'no timeseries'}")
    views = {m: _reports(ts.get("result") or [], m) for m in ("A", "Q")}
    # Columns are the periods with an income statement. The newest one, annual or quarterly, decides the currency.
    ends = {m: sorted(views[m][0]["IS"], reverse=True) for m in views}
    known = [(e, views[m][1][e]) for m in views for e in ends[m] if views[m][1].get(e) not in (None, "MIXED")]
    if not known:
        raise ProviderError("not_found", "no statements")
    cur = max(known)[1]
    year_end = date.fromisoformat(ends["A"][0]).month if ends["A"] else None
    out: dict[str, dict] = {}
    for m in ("A", "Q"):
        rows, currency = views[m]
        notes: list[str] = []  # kept with the view they are about: FA shows one view at a time
        dropped = sorted((e for e in ends[m] if currency.get(e) != cur), reverse=True)
        if dropped:
            what = ", ".join(f"{e} ({currency.get(e) or 'CURRENCY UNKNOWN'})" for e in dropped)
            notes.append(f"PERIODS NOT SHOWN BECAUSE THEY ARE NOT IN {cur}: {what}")
        keep = {s: [r for e, r in by.items() if currency.get(e) == cur] for s, by in rows.items()}
        view = build_fa(keep, FIELDS, "date", lambda r, m=m: _fiscal(r["date"], year_end, m), m)
        for stmt_rows in view["statements"].values():
            for r in stmt_rows:  # build_fa labels money rows USD: say the real currency
                r["unit"] = r["unit"].replace("USD", cur)
        out[m] = {**view, "notes": notes}
    return {"cik": None, "name": None, "currency": cur, **out, "symbol": symbol, "source": source, "as_of": as_of}


class YahooStatementsProvider(YahooProvider):
    name = "yahoo_fa"
    label = "Yahoo company accounts (unofficial)"
    capabilities = frozenset({FUNDAMENTALS})
    markets = "NSE (.NS) and BSE (.BO) companies: income statement, balance sheet, cash flow; about 4 years and 5 quarters"
    rate = (2.0, 4)

    def supports(self, capability: str, symbol: str | None = None) -> bool:
        return capability in self.capabilities and (symbol is None or covers(symbol))

    async def fundamentals(self, symbol: str) -> dict:
        # One call carries every line of both views.
        return statements_from_body(symbol, await self.get_json(URL.format(symbol=symbol), query(self.now())), self.source, self.now())

    async def warm(self) -> None:
        """Nothing to log in to: this endpoint needs no crumb."""

    async def probe(self) -> None:
        await self.fundamentals("TCS.NS")
