"""Three sources, one shape. Every function here turns one source's answer into plain "records": one dict per period.

    {"end": "2026-03-31", "months": 12, "sales": 3.19e9, "net": 8.1e8, ...}

Money is in full units (not crore, not millions). A line the source does not have is simply absent: nothing is guessed.
The rest of FA's deeper views (tables.py) never knows which source a record came from, so a new source only needs a new function here.

Pure functions, no network, no database.
"""

from __future__ import annotations

import re
from calendar import monthrange
from datetime import date, timedelta
from typing import Any

from ..providers.keyed_market import fnum

Rec = dict[str, Any]


def add(*values: float | None) -> float | None:
    """Sum of the numbers that exist; None when none does (0 would claim the company reported a zero)."""
    got = [v for v in values if v is not None]
    return sum(got) if got else None


def minus(a: float | None, b: float | None) -> float | None:
    return None if a is None or b is None else a - b


def month_end(day: str) -> str:
    """The month end a period is named after. Many US companies close on a weekday (Apple: the last Saturday of September, which can be the 24th or
    the 30th; others close on 2 January), and a year can only be compared with the one before it when both carry the same kind of date."""
    d = date.fromisoformat(day)
    if d.day <= 7:
        d -= timedelta(days=d.day)
    return d.replace(day=monthrange(d.year, d.month)[1]).isoformat()


def settle(r: Rec) -> Rec:
    """Works out the lines that follow from others, the same way for every source, and drops the empty ones.

    - op: operating profit BEFORE depreciation (what Indian readers call operating profit and others call EBITDA).
    - expenses: what was spent to get there.
    - other_inc: whatever else stands between operating profit and profit before tax: interest received, one-off gains and losses.
      It is a remainder on purpose, so the column always adds up to the profit the company reported."""
    if r.get("expenses") is None:
        r["expenses"] = minus(r.get("sales"), r.get("op"))
    elif r.get("op") is None:
        r["op"] = minus(r.get("sales"), r["expenses"])
    if r.get("op") is not None and r.get("pbt") is not None:
        r["other_inc"] = r["pbt"] - r["op"] + (r.get("interest") or 0) + (r.get("dep") or 0)
    if r.get("equity") is None:
        # Both halves are needed: share capital on its own is a sliver of what the owners have in the company.
        r["equity"] = minus(r.get("equity_cap"), -r["reserves"]) if r.get("reserves") is not None else None
    elif r.get("reserves") is None:
        r["reserves"] = minus(r["equity"], r.get("equity_cap"))
    if r.get("fcf") is None and r.get("cfo") is not None and r.get("capex") is not None:
        r["fcf"] = r["cfo"] - r["capex"] + (r.get("asset_sales") or 0)
    return {k: v for k, v in r.items() if v is not None}


# --- Yahoo: any country, about 4 years and 5 quarters -----------------------------------------------------------------------------------
# our line -> Yahoo's field(s); a tuple means "the first one Yahoo filled".
YAHOO: dict[str, tuple[str, ...]] = {
    "sales": ("TotalRevenue", "OperatingRevenue"), "cogs": ("CostOfRevenue",), "gross": ("GrossProfit",), "sga": ("SellingGeneralAndAdministration",),
    "rnd": ("ResearchAndDevelopment",), "ebit": ("OperatingIncome",), "dep": ("ReconciledDepreciation",), "interest": ("InterestExpense",),
    "interest_inc": ("InterestIncome",), "nii": ("NetInterestIncome",), "pbt": ("PretaxIncome",), "tax": ("TaxProvision",),
    "net": ("NetIncomeIncludingNoncontrollingInterests", "NetIncome"), "owners": ("NetIncomeCommonStockholders", "NetIncome"), "eps": ("DilutedEPS", "BasicEPS"),
    "total": ("TotalAssets",), "ca": ("CurrentAssets",), "cash": ("CashAndCashEquivalents",), "cash_all": ("CashCashEquivalentsAndShortTermInvestments",),
    "receivables": ("AccountsReceivable", "Receivables"), "inventory": ("Inventory",), "fixed": ("NetPPE",), "intangibles": ("GoodwillAndOtherIntangibleAssets",),
    "invest": ("InvestmentsAndAdvances",), "liabilities": ("TotalLiabilitiesNetMinorityInterest",), "cl": ("CurrentLiabilities",), "payables": ("AccountsPayable", "Payables"),
    "debt_cur": ("CurrentDebtAndCapitalLeaseObligation", "CurrentDebt"), "borrow": ("TotalDebt",), "equity_cap": ("CapitalStock", "CommonStock"),
    "retained": ("RetainedEarnings",), "equity": ("StockholdersEquity",), "minority": ("MinorityInterest",), "shares": ("OrdinarySharesNumber",),
    "cfo": ("OperatingCashFlow",), "wc_change": ("ChangeInWorkingCapital",), "cfi": ("InvestingCashFlow",), "capex": ("CapitalExpenditure",),
    "cff": ("FinancingCashFlow",), "debt_in": ("IssuanceOfDebt",), "debt_out": ("RepaymentOfDebt",), "dividends": ("CashDividendsPaid",),
    "buybacks": ("RepurchaseOfCapitalStock",), "stock_pay": ("StockBasedCompensation",),
}
YAHOO_FIELDS = tuple(dict.fromkeys(f for names in YAHOO.values() for f in names))  # a fixed order: fixtures replay by request
_OUTFLOWS = ("capex", "debt_out", "dividends", "buybacks")  # Yahoo writes money going out as a negative number; a record holds the amount


def yahoo_types() -> str:
    return ",".join(p + f for p in ("annual", "quarterly") for f in YAHOO_FIELDS)


def from_yahoo(body: Any) -> dict[str, Any]:
    """{currency, A: [records], Q: [records]}, oldest first. Only periods in the newest period's currency are kept (Yahoo can change it)."""
    found: dict[str, dict[str, dict[str, float]]] = {"annual": {}, "quarterly": {}}
    currency: dict[str, str] = {}
    for series in ((body or {}).get("timeseries") or {}).get("result") or []:
        name = ((series.get("meta") or {}).get("type") or [""])[0]
        kind = next((k for k in found if name.startswith(k)), None)
        for v in (series.get(name) or []) if kind else []:
            raw = fnum(((v or {}).get("reportedValue") or {}).get("raw"))
            if raw is None or v.get("periodType") != {"annual": "12M", "quarterly": "3M"}[kind]:
                continue
            field = name.removeprefix(kind)
            found[kind].setdefault(v["asOfDate"], {})[field] = raw
            if field in ("OperatingRevenue", "TotalAssets", "PretaxIncome") and v.get("currencyCode"):
                currency[v["asOfDate"]] = v["currencyCode"]
    cur = currency[max(currency)] if currency else None
    out: dict[str, Any] = {"currency": cur}
    for kind, view, months in (("annual", "A", 12), ("quarterly", "Q", 3)):
        out[view] = []
        for end, got in sorted(found[kind].items()):
            if currency.get(end) != cur:
                continue
            r: Rec = {k: next((got[f] for f in names if f in got), None) for k, names in YAHOO.items()}
            r |= {k: abs(r[k]) for k in _OUTFLOWS if r[k] is not None}
            r["op"] = minus(r["ebit"], -r["dep"]) if r["dep"] is not None else None
            r["invest_cur"] = minus(r.pop("cash_all"), r["cash"])
            out[view].append(settle({"end": month_end(end), "months": months, **r}))
    return out


# --- SEC (US companies): the payload FA already uses, 12 years and 16 quarters -----------------------------------------------------------
_SEC = {"revenue": "sales", "cost_of_revenue": "cogs", "gross_profit": "gross", "rnd": "rnd", "sga": "sga", "operating_income": "ebit", "pretax_income": "pbt",
        "income_tax": "tax", "interest_expense": "interest", "net_income": "net", "eps_diluted": "eps", "shares_diluted": "shares", "cash": "cash", "current_assets": "ca",
        "total_assets": "total", "current_liabilities": "cl", "total_liabilities": "liabilities", "current_debt": "debt_cur", "long_term_debt": "debt_long", "equity": "equity",
        "operating_cf": "cfo", "capex": "capex", "investing_cf": "cfi", "financing_cf": "cff", "dividends": "dividends", "buybacks": "buybacks", "da": "dep",
        "retained_earnings": "retained", "receivables": "receivables", "inventory": "inventory", "ppe": "fixed", "lt_investments": "invest"}


def from_sec(d: dict) -> dict[str, Any]:
    out: dict[str, Any] = {"currency": d.get("currency") or "USD"}
    for view, months in (("A", 12), ("Q", 3)):
        block = d.get(view) or {}
        lines = {r["key"]: r["values"] for rows in (block.get("statements") or {}).values() for r in rows}
        lines |= {k: r["values"] for k, r in ((d.get("extra") or {}).get(view) or {}).items()}
        recs = []
        for i, p in enumerate(block.get("periods") or []):
            r: Rec = {ours: lines[k][i] for k, ours in _SEC.items() if k in lines and i < len(lines[k])}
            r["op"] = None if r.get("ebit") is None or r.get("dep") is None else r["ebit"] + r["dep"]
            r["borrow"] = add(r.get("debt_cur"), r.pop("debt_long", None))
            r["owners"] = r.get("net")  # the SEC tag behind it (NetIncomeLoss) is already the share of this company's owners
            recs.append(settle({"end": month_end(p["end"]), "months": months, **r}))
        out[view] = sorted(recs, key=lambda r: r["end"])
    return out


# --- NSE (Indian companies): the results file each company sends to the exchange (XBRL: a file of labelled numbers) ------------------------
_FACT = re.compile(r'<in-[\w-]+:(\w+)\s[^>]*?contextRef="(OneD|FourD|OneI)"[^>]*>([^<]*)<')
# Lines whose amount is money going out, although the file writes it without a minus sign.
_CAPEX = ("PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities", "PurchaseOfTangibleAssetsClassifiedAsInvestingActivities",
          "PurchaseOfIntangibleAssetsClassifiedAsInvestingActivities", "PurchaseOfIntangibleAssetsUnderDevelopment", "PurchaseOfInvestmentPropertyClassifiedAsInvestingActivities")
_SOLD = ("ProceedsFromSalesOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities", "ProceedsFromSalesOfTangibleAssetsClassifiedAsInvestingActivities",
         "ProceedsFromSalesOfIntangibleAssetsClassifiedAsInvestingActivities", "ProceedsFromSalesOfInvestmentPropertyClassifiedAsInvestingActivities")


_EPS = ("DilutedEarningsLossPerShareFromContinuingAndDiscontinuedOperations", "DilutedEarningsPerShareAfterExtraordinaryItems",
        "BasicAndDilutedEPSAfterExtraordinaryItemsNetOfTaxExpenseForThePeriodNotToBeAnnualized", "BasicEarningsLossPerShareFromContinuingAndDiscontinuedOperations",
        "BasicEarningsPerShareAfterExtraordinaryItems")


def _income(f: dict[str, str]) -> Rec:
    """One context's profit and loss. Three layouts: ordinary companies (and lenders that are not banks), banks, life insurers."""
    def n(*names: str) -> float | None:  # the first of these lines that the file has
        return next((v for name in names if (v := fnum(f.get(name))) is not None), None)

    interest, dep = n("FinanceCosts", "InterestExpended"), n("DepreciationDepletionAndAmortisationExpense", "DepreciationAndAmortisationExpense")
    r: Rec = {"interest": interest, "dep": dep, "materials": n("CostOfMaterialsConsumed"),
              "stock": add(n("PurchasesOfStockInTrade"), n("ChangesInInventoriesOfFinishedGoodsWorkInProgressAndStockInTrade")),
              "staff": n("EmployeeBenefitExpense", "EmployeesCost", "EmployeesRemunerationAndWelfareExpenses"), "other_exp": n("OtherExpenses", "OtherOperatingExpenses"),
              "pbt": n("ProfitBeforeTax", "ProfitLossFromOrdinaryActivitiesBeforeTax", "ProfitLossBeforeTax"), "tax": n("TaxExpense", "ProvisionsForTaxes"),
              # some companies fill only the basic figure and leave the diluted one at 0
              "eps": next((v for name in _EPS if (v := fnum(f.get(name)))), None),
              "equity_cap": n("PaidUpValueOfEquityShareCapital", "PaidUpEquityShareCapital"),
              # before the share of minority owners: the profit of the whole group
              "net": n("ProfitLossForPeriod", "ProfitLossForPeriodBeforeMinorityInterest", "ProfitLossAfterTaxAndExtraordinaryItems", "ProfitLossForThePeriod"),
              "owners": n("ProfitOrLossAttributableToOwnersOfParent", "ProfitLossAfterTaxesMinorityInterestAndShareOfProfitLossOfAssociates", "ProfitLossForThePeriod")}
    if "InterestExpended" in f:  # a bank: its sales are the interest it earns, and money set aside for bad loans is a running cost
        r |= {"sales": n("InterestEarned"), "provisions": n("ProvisionsOtherThanTaxAndContingencies"),
              "expenses": add(n("OperatingExpenses"), n("ProvisionsOtherThanTaxAndContingencies")), "gnpa": n("PercentageOfGrossNpa") or None, "nnpa": n("PercentageOfNpa") or None,
              "cet1": n("CET1Ratio") or None}  # consolidated filings write 0 for "see the standalone one"
    elif "NetPremiumIncome" in f:  # an insurer: premiums are its sales; "operating profit" means nothing here, so those lines stay away
        r["sales"] = n("NetPremiumIncome")
    else:
        r |= {"sales": n("RevenueFromOperations"), "provisions": n("ImpairmentOnFinancialInstruments")}
        if (spent := n("Expenses")) is not None and interest is not None and dep is not None:
            r["expenses"] = spent - interest - dep
    # Some files fill the year's "owners" line with 0 when a company has no minority owners at all.
    if not r["owners"]:
        r["owners"] = r["net"]
    return r


def _sheet(f: dict[str, str]) -> Rec:
    def n(*names: str) -> float | None:
        return next((v for name in names if (v := fnum(f.get(name))) is not None), None)

    def total(*names: str) -> float | None:
        return add(*(fnum(f.get(name)) for name in names))

    if (whole := n("EquityAndLiabilities", "CapitalAndLiabilities", "SourcesOfFunds", "Assets")) is None:
        return {}  # files before 2020-21 have no balance sheet
    return {"total": whole, "equity_cap": n("EquityShareCapital", "ShareCapital", "Capital"), "reserves": n("OtherEquity", "ReservesAndSurplus"),
            "minority": n("NonControllingInterest", "MinorityInterest"), "deposits": n("Deposits"),
            "borrow": total("BorrowingsNoncurrent", "BorrowingsCurrent", "LongTermBorrowings", "ShortTermBorrowings", "Borrowings", "DebtSecurities", "SubordinatedLiabilities", "Deposits"),
            "debt_cur": n("BorrowingsCurrent", "ShortTermBorrowings"),
            "payables": n("TradePayablesCurrent", "TradePayables"), "cl": n("CurrentLiabilities"), "ca": n("CurrentAssets"),
            "fixed": n("FixedAssets") if "FixedAssets" in f else total("PropertyPlantAndEquipment", "InvestmentProperty", "Goodwill", "OtherIntangibleAssets", "IntangibleAssets"),
            "cwip": total("CapitalWorkInProgress", "PropertyPlantAndEquipmentCapitalWorkInProgress", "IntangibleAssetsUnderDevelopment", "IntangibleAssetsUnderDevelopmentOrWorkInProgress"),
            "invest": total("NoncurrentInvestments", "CurrentInvestments", "InvestmentsAccountedForUsingEquityMethod") if "NoncurrentInvestments" in f else n("Investments"),
            "invest_cur": n("CurrentInvestments"), "inventory": n("Inventories"), "receivables": n("TradeReceivablesCurrent", "TradeReceivables"),
            "cash": total("CashAndCashEquivalents", "BankBalanceOtherThanCashAndCashEquivalents", "CashAndBalancesWithReserveBankOfIndia", "BalancesWithBanksAndMoneyAtCallAndShortNotice", "CashAndBankBalances"),
            "loans": n("Advances", "Loans")}


def _cash(f: dict[str, str]) -> Rec:
    def n(name: str) -> float | None:
        return fnum(f.get(name))

    if n("CashFlowsFromUsedInOperatingActivities") is None:
        return {}
    return {"cfo": n("CashFlowsFromUsedInOperatingActivities"), "cfi": n("CashFlowsFromUsedInInvestingActivities"), "cff": n("CashFlowsFromUsedInFinancingActivities"),
            "netcash": n("IncreaseDecreaseInCashAndCashEquivalents"), "wc_change": n("AdjustmentsForWorkingCapital"),
            "tax_paid": n("IncomeTaxesPaidRefundClassifiedAsOperatingActivities"), # Most companies write money spent as a plain number, a few with a minus sign: a record holds the amount.
            # 0 on every line means "written somewhere else" (a 2025 filing has it under "other"), so it stays empty and no free cash flow is worked out.
            "capex": add(*(abs(v) for x in _CAPEX if (v := n(x)))), "asset_sales": add(*(abs(v) for x in _SOLD if (v := n(x)) is not None)),
            "debt_in": n("ProceedsFromBorrowingsClassifiedAsFinancingActivities"), "debt_out": n("RepaymentsOfBorrowingsClassifiedAsFinancingActivities"),
            "dividends": n("DividendsPaidClassifiedAsFinancingActivities"), "interest_paid": n("InterestPaidClassifiedAsFinancingActivities")}


def _span(f: dict[str, str]) -> tuple[str, int] | None:
    """(end date, months). Read from the labelled dates: older files give the year-to-date block the dates of the quarter."""
    try:
        a, b = date.fromisoformat(f["DateOfStartOfReportingPeriod"][:10]), date.fromisoformat(f["DateOfEndOfReportingPeriod"][:10])
    except (KeyError, ValueError):
        return None
    return b.isoformat(), (b.year - a.year) * 12 + b.month - a.month + 1


_SPAN = re.compile(r'<(?:\w+:)?context id="OneD".*?<(?:\w+:)?startDate>([\d-]{10})<.*?<(?:\w+:)?endDate>([\d-]{10})<', re.DOTALL)


def from_nse(xml: str) -> dict[str, Any]:
    """One filed result -> {"periods": [records], "lender": bool}: the quarter (or half year) and, at the year end, the year as well.

    The balance sheet belongs to the END of the longest period, so it goes with that one; cash flows are only filed for the year to date."""
    facts: dict[str, dict[str, str]] = {"OneD": {}, "FourD": {}, "OneI": {}}
    for name, ctx, value in _FACT.findall(xml):
        facts[ctx].setdefault(name, value.strip())
    spans = {c: s for c in ("OneD", "FourD") if (s := _span(facts[c]))}
    if spans.get("OneD", ("", 3))[1] not in (3, 6):
        # The first block is always the quarter or half year. Now and then a company types a wrong start date in it (seen: a quarter "from" a year
        # earlier); the file says the same dates a second time, and when those make no sense either the period is left out.
        m = _SPAN.search(xml)
        again = _span({"DateOfStartOfReportingPeriod": m[1], "DateOfEndOfReportingPeriod": m[2]}) if m else None
        if again and again[1] in (3, 6) and again[0] == spans["OneD"][0]:
            spans["OneD"] = again
        else:
            del spans["OneD"]
    periods: dict[int, Rec] = {}
    for ctx, (end, months) in spans.items():
        r = {"end": end, "months": months, **_income(facts[ctx])}
        if r.get("sales") is not None or r.get("net") is not None:
            periods.setdefault(months, r)
    if periods:
        longest = periods[max(periods)]
        sheet = {k: v for k, v in _sheet(facts["OneI"]).items() if v is not None}
        reserve = fnum(facts["FourD"].get("ReserveExcludingRevaluationReserves")) or fnum(facts["OneD"].get("ReserveExcludingRevaluationReserves"))
        if sheet:
            longest |= sheet
        elif reserve:  # before full balance sheets were filed, the yearly result still named the reserves
            longest["reserves"] = reserve
        longest |= _cash(facts["FourD"] or facts["OneD"])
        if "NetPremiumIncome" in facts["OneD"]:  # an insurer files the investments it buys under these lines: not capital spending
            longest = {**longest, "capex": None, "asset_sales": None}
            periods[longest["months"]] = longest
    return {"periods": [settle(r) for r in periods.values()], "lender": any(k in facts["OneD"] for k in ("InterestExpended", "InterestEarned", "ImpairmentOnFinancialInstruments"))}


_MONTHS = {m: i + 1 for i, m in enumerate(("JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"))}


def _iso(text: Any) -> str | None:
    m = re.match(r"(\d{1,2})-([A-Za-z]{3})-(\d{4})", str(text or ""))
    return f"{m[3]}-{_MONTHS[m[2].upper()]:02d}-{int(m[1]):02d}" if m and m[2].upper() in _MONTHS else None


def nse_list(old: Any, new: Any) -> list[dict]:
    """The result files of one company from NSE's two lists (to 2024, and since 2025): [{end, basis, url}], newest first, one per period and basis.
    A corrected filing replaces the one it corrects."""
    rows = []
    for r in (old if isinstance(old, list) else []):
        rows.append((_iso(r.get("toDate")), "S" if str(r.get("consolidated")).startswith("Non") else "C", str(r.get("seqNumber") or "").zfill(12), r.get("xbrl")))
    for r in ((new or {}).get("data") or [] if isinstance(new, dict) else []):
        if r.get("consolidated"):
            at = str(r.get("creation_Date") or "")
            rows.append((_iso(r.get("qe_Date")), "S" if r["consolidated"] == "Standalone" else "C", f"~{_iso(at)}{at[11:]}", r.get("xbrl")))
    best: dict[tuple[str, str], tuple[str, str]] = {}
    for end, basis, order, url in rows:
        if end and str(url).endswith(".xml") and (end, basis) not in best or end and str(url).endswith(".xml") and order > best[(end, basis)][0]:
            best[(end, basis)] = (order, url)
    return [{"end": e, "basis": b, "url": u} for (e, b), (_, u) in sorted(best.items(), reverse=True)]


# --- NSE: who owns the company, quarter by quarter ------------------------------------------------------------------------------------------
_HELD = re.compile(r'<in-[\w-]+:(ShareholdingAsAPercentageOfTotalNumberOfShares|NumberOfShareholders)\s[^>]*?contextRef="([^"]+)"[^>]*>([^<]*)<')
# our line -> the group's name in the file, newest layout first (the layout changed in 2022)
_HOLDERS = {"promoters": ("shareholdingofpromoterandpromotergroup",), "foreign": ("institutionsforeign", "institutionsforeignportfolioinvestor"),
            "domestic": ("institutionsdomestic",), "funds": ("mutualfundsoruti",), "insurance": ("insurancecompanies",),
            "government": ("governments", "goverments"), "public": ("noninstitutions",)}


def holding(xml: str) -> dict[str, float | None]:
    """One quarter's filed shareholding as shares of 1, plus `count`: how many shareholders there are."""
    pct: dict[str, float | None] = {}
    count: dict[str, float | None] = {}
    for fact, ctx, value in _HELD.findall(xml):
        key = re.sub(r"(_context)?i$", "", ctx.lower())
        (count if fact == "NumberOfShareholders" else pct).setdefault(key, fnum(value))
    whole = pct.get("shareholdingpattern")
    if not whole:
        return {}
    out = {k: next((v / whole for n in names if (v := pct.get(n)) is not None), None) for k, names in _HOLDERS.items()}
    if out["domestic"] is None and pct.get("institutions") is not None:  # the old layout has one total for all institutions, foreign ones included
        out["domestic"] = pct["institutions"] / whole - (out["foreign"] or 0)
    return {**out, "count": count.get("shareholdingpattern")}
