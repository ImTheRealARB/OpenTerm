"""JRNL TAX: Indian capital gains from the trades in the journal, one row per lot sold. Pure Python. Not tax advice, and it says so on screen.

How a sale finds its purchase (this is why `roundtrips.match` is not reused here):
  1. Shares bought and sold on the same day on the same exchange never reach the demat account. That is intraday (speculative business income),
     so those are taken out first.
  2. What is left is delivery: the oldest shares are sold first (first in, first out, the rule for demat holdings). A share bought on NSE may be
     sold on BSE, so lots are kept per company and not per exchange.
A sale with no purchase in the journal is listed and NOT counted: a guessed cost would make a wrong tax figure look exact.
"""

from __future__ import annotations

from collections import defaultdict, deque
from datetime import date

EPS = 1e-9
LISTED = (".NS", ".BO")
GRANDFATHERED = date(2018, 2, 1)  # shares bought before this date may use their price of 31 January 2018 as cost
# Financial year of the sale -> (short-term rate, long-term rate, long-term gains that are free of tax). Only years whose rates were checked.
# FY 2024-25 is left out on purpose: the rates changed on 23 July 2024, inside the year.
RATES = {2025: (0.20, 0.125, 125_000.0), 2026: (0.20, 0.125, 125_000.0)}


def fy(day: date) -> int:
    """The Indian financial year (April to March) as its first calendar year."""
    return day.year if day.month >= 4 else day.year - 1


def fy_name(year: int) -> str:
    return f"{year}-{(year + 1) % 100:02d}"


def anniversary(day: date) -> date:
    try:
        return day.replace(year=day.year + 1)
    except ValueError:  # 29 February
        return date(day.year + 1, 3, 1)


def _row(kind: str, symbol: str, qty: float, bought: date | None, sold: date, cost: float | None, value: float, fees: float) -> dict:
    return {"type": kind, "symbol": symbol, "qty": round(qty, 6), "bought": bought.isoformat() if bought else None, "sold": sold.isoformat(),
            "days": (sold - bought).days if bought else None, "cost": cost, "value": value, "fees": fees,
            "gain": value - cost - fees if cost is not None else None, "fy": fy(sold)}


def gains(fills: list[dict]) -> dict:
    """{rows, missing, other}: matched sales, sales without a purchase, and how many trades were left out (not listed Indian shares)."""
    mine = [f for f in fills if f["currency"] == "INR" and f["symbol"].endswith(LISTED)]
    days: dict[tuple[date, str], dict[str, deque]] = defaultdict(lambda: {"buy": deque(), "sell": deque()})
    for f in sorted(mine, key=lambda f: (f["ts"], f["id"])):
        q = float(f["qty"])
        days[date.fromisoformat(f["time"][:10]), f["symbol"]][f["side"]].append([q, float(f["price"]), float(f["fee"]) / q])
    rows: list[dict] = []
    missing: list[dict] = []
    lots: dict[str, deque] = defaultdict(deque)  # company -> [quantity, price, fee per share, day bought], oldest first

    def take(a: list, b: list) -> float:
        n = min(a[0], b[0])
        a[0] -= n
        b[0] -= n
        return n

    by_day: dict[date, list[str]] = defaultdict(list)
    for day, symbol in days:
        by_day[day].append(symbol)
    for day in sorted(by_day):
        # Every exchange's intraday part and purchases first, then the deliveries: a buy on NSE and a sale on BSE the same day are two deliveries.
        for symbol in by_day[day]:
            buys, sells = days[day, symbol]["buy"], days[day, symbol]["sell"]
            while buys and sells:
                b, s = buys[0], sells[0]
                n = take(b, s)
                rows.append(_row("Intraday", symbol, n, day, day, n * b[1], n * s[1], n * (b[2] + s[2])))
                if b[0] <= EPS:
                    buys.popleft()
                if s[0] <= EPS:
                    sells.popleft()
            lots[symbol[:-3]].extend([*b, day] for b in buys)
        for symbol in by_day[day]:
            book = lots[symbol[:-3]]
            for s in days[day, symbol]["sell"]:
                while s[0] > EPS and book:
                    lot = book[0]
                    n = take(lot, s)
                    kind = "Long term" if day > anniversary(lot[3]) else "Short term"
                    rows.append(_row(kind, symbol, n, lot[3], day, n * lot[1], n * s[1], n * (lot[2] + s[2])))
                    if lot[0] <= EPS:
                        book.popleft()
                if s[0] > EPS:
                    missing.append(_row("No purchase", symbol, s[0], None, day, None, s[0] * s[1], s[0] * s[2]))
    return {"rows": rows, "missing": missing, "other": len(fills) - len(mine)}


def estimate(year: int, short: float, long: float) -> dict | None:
    """Tax at the special share rates, before cess and surcharge. None for a year whose rates are not in RATES.
    A short-term loss may reduce long-term gains. A long-term loss may not reduce short-term gains."""
    if year not in RATES:
        return None
    st_rate, lt_rate, free = RATES[year]
    if short < 0 < long:
        long, short = max(0.0, long + short), 0.0
    taxable_long = max(0.0, long - free)
    return {"tax": max(0.0, short) * st_rate + taxable_long * lt_rate, "taxable_long": taxable_long}
