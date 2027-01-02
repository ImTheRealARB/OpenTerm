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

The calculators (DCF, SCORE ...) put a share price next to the accounts, so they never read this payload directly: they ask
`service.priced_accounts`, which first turns the accounts into rupees (`in_rupees` below).
"""

from __future__ import annotations

from datetime import date, timedelta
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
    "total_liabilities": ("BS", "TotalLiabilitiesNetMinorityInterest", None), "current_debt": ("BS", ("CurrentDebt", "CurrentDebtAndCapitalLeaseObligation"), None),
    # A company whose only debt is its leases has no LongTermDebt line, only the total with leases (Infosys, TCS).
    "long_term_debt": ("BS", ("LongTermDebt", "LongTermDebtAndCapitalLeaseObligation"), None), "equity": ("BS", "StockholdersEquity", None),
    "operating_cf": ("CF", "OperatingCashFlow", None), "capex": ("CF", "CapitalExpenditure", _abs),
    "investing_cf": ("CF", "InvestingCashFlow", None), "financing_cf": ("CF", "FinancingCashFlow", None),
    "dividends": ("CF", "CashDividendsPaid", _abs), "buybacks": ("CF", "RepurchaseOfCapitalStock", _abs),
    "da": ("CF", "ReconciledDepreciation", None),
}
# Lines FA does not show but the calculators need, all from the balance sheet: same keys as sec_parse.EXTRA_ROWS, plus minority interest.
EXTRA: dict[str, str] = {
    "retained_earnings": "RetainedEarnings", "receivables": "AccountsReceivable", "inventory": "Inventory", "ppe": "NetPPE",
    "lt_investments": "InvestmentsAndAdvances", "shares_out": "OrdinarySharesNumber", "minority_interest": "MinorityInterest",
}
NO_CURRENCY = {"DilutedAverageShares", "OrdinarySharesNumber"}
# Yahoo field -> its statement, in a fixed order (the order is part of the request, and fixture mode replays by request).
STATEMENT_OF: dict[str, str] = {
    f: spec[0] for spec in FIELDS.values() for f in ((spec[1],) if isinstance(spec[1], str) else spec[1])
} | dict.fromkeys(EXTRA.values(), "BS")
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
            if (cur := v.get("currencyCode")) and field not in NO_CURRENCY and currency.setdefault(end, cur) != cur:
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
    extra: dict[str, dict] = {}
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
        sheets = {r["date"]: r for r in keep["BS"]}
        extra[m] = {}
        for key, field in EXTRA.items():
            values = [fnum((sheets.get(p["end"]) or {}).get(field)) for p in view["periods"]]
            extra[m][key] = {"values": values, "tags": [field if v is not None else None for v in values]}
    return {"cik": None, "name": None, "currency": cur, **out, "extra": extra, "symbol": symbol, "source": source, "as_of": as_of}


# SEBI Regulation 33: annual results within 60 days of the year end, quarterly within 45. The source has no publication dates, so a past
# P/E uses each result only from its deadline on: later than the truth, never earlier, so it cannot look into the future.
DEADLINE = {"A": 60, "Q": 45}


def in_rupees(d: dict, rate: float | None) -> dict:
    """The accounts as the calculators need them: in rupees like the share price, with share counts and EPS filled in. Returns a copy.

    ONE rate, today's, converts every year. A calculator values the company now, so today's rate is the right one for the newest
    figures; and because every year is multiplied by the same number, growth rates and margins stay exactly what the company reported.
    Converting each year at its own rate would mix the fall of the rupee into the growth of the business.

    Yahoo has no diluted share count or EPS for most Indian companies. Shares outstanding is in the balance sheet, so the count comes from
    there and EPS is net income / shares, and the notes say so."""
    factor = rate or 1.0
    out = {**d, "currency": "INR"}
    filled = False
    for m in ("A", "Q"):
        view, extra = d[m], (d.get("extra") or {}).get(m) or {}
        money = lambda values: [None if v is None else v * factor for v in values]
        statements = {s: [{**r, "values": r["values"] if r["unit"] == "shares" else money(r["values"]), "unit": r["unit"].replace(d["currency"], "INR")}
                          for r in rows] for s, rows in view["statements"].items()}
        extra = {k: r if k == "shares_out" else {**r, "values": money(r["values"])} for k, r in extra.items()}
        by = {r["key"]: r for rows in statements.values() for r in rows}
        for i, shares in enumerate((extra.get("shares_out") or {}).get("values") or []):
            if not shares:
                continue
            if by["shares_diluted"]["values"][i] is None:
                by["shares_diluted"]["values"] = [shares if j == i else v for j, v in enumerate(by["shares_diluted"]["values"])]
                filled = True
            if by["eps_diluted"]["values"][i] is None and by["net_income"]["values"][i] is not None:
                eps = by["net_income"]["values"][i] / shares
                by["eps_diluted"]["values"] = [eps if j == i else v for j, v in enumerate(by["eps_diluted"]["values"])]
        periods = [{**p, "filed": (date.fromisoformat(p["end"]) + timedelta(days=DEADLINE[m])).isoformat()} for p in view["periods"]]
        out[m] = {**view, "periods": periods, "statements": statements}
        out["extra"] = {**(out.get("extra") or {}), m: extra}
    out["price_notes"] = [
        *([f"ACCOUNTS CONVERTED FROM {d['currency']} TO RUPEES AT TODAY'S RATE, {rate:,.2f}, FOR EVERY YEAR"] if rate else []),
        "A RESULT COUNTS AS KNOWN 60 DAYS AFTER A YEAR ENDS AND 45 DAYS AFTER A QUARTER ENDS (SEBI'S DEADLINES): THE SOURCE HAS NO PUBLICATION DATES",
        *(["SHARES = SHARES OUTSTANDING AT THE BALANCE SHEET DATE; EPS = NET INCOME / THOSE SHARES (THE SOURCE HAS NO DILUTED FIGURES)"] if filled else [])]
    return out


class YahooStatementsProvider(YahooProvider):
    name = "yahoo_fa"
    label = "Yahoo company accounts (unofficial)"
    capabilities = frozenset({FUNDAMENTALS, "deep_accounts"})
    markets = "NSE (.NS) and BSE (.BO) companies: income statement, balance sheet, cash flow; about 4 years and 5 quarters"
    rate = (2.0, 4)

    def supports(self, capability: str, symbol: str | None = None) -> bool:
        return capability in self.capabilities and (symbol is None or covers(symbol))

    async def fundamentals(self, symbol: str) -> dict:
        # One call carries every line of both views.
        return statements_from_body(symbol, await self.get_json(URL.format(symbol=symbol), query(self.now())), self.source, self.now())

    async def series(self, symbol: str, types: str) -> dict:
        """FA's deeper views: the same endpoint with a longer list of lines, for a company in any country (deep/records.py reads it)."""
        return await self.get_json(URL.format(symbol=symbol), {**query(self.now()), "type": types})

    async def warm(self) -> None:
        """Nothing to log in to: this endpoint needs no crumb."""

    async def probe(self) -> None:
        await self.fundamentals("TCS.NS")
