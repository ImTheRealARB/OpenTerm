"""CAL: what is coming up for the companies the user holds or watches, plus the big economic releases.

The companies come from every portfolio and watchlist. Their dates come from Yahoo (next results, next dividend payment) and, for Indian companies when
NSE pages are on, from the board meetings they announced. An announced date replaces Yahoo's estimate for the same company.
"""

from __future__ import annotations

import asyncio
import time
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from . import freshness
from .errors import DataError
from .portfolio import Portfolios
from .providers.nse_site import OFF
from .redact import redact
from .research.table import col, head, payload, section
from .service import envelope

MAX_SYMBOLS = 200  # one Yahoo request
AHEAD_DAYS = 92
TTL_S = 3600.0


async def my_companies(userdata: Any) -> dict[str, str]:
    """{symbol: "HOLD" or "WATCH"} from every portfolio and watchlist, holdings first."""
    out: dict[str, str] = {}
    for p in await Portfolios(userdata.db).all():
        for x in (await Portfolios(userdata.db).get(p["name"]))["positions"]:
            out[x["symbol"]] = "HOLD"
    for w in await userdata.watchlists():
        for s in (await userdata.watchlist(w["name"]))["symbols"]:
            out.setdefault(s, "WATCH")
    return out


def local_day(ts: float, symbol: str) -> date:
    """The calendar day of a moment where the company is listed: results after the New York close are already tomorrow in UTC."""
    zone = "Asia/Kolkata" if symbol.endswith((".NS", ".BO")) else "America/New_York" if "." not in symbol else "UTC"
    return datetime.fromtimestamp(ts, UTC).astimezone(ZoneInfo(zone)).date()


def company_rows(dates: list[dict], meetings: list[dict], mine: dict[str, str], today: date) -> list[dict]:
    """One row per event, soonest first."""
    end = today + timedelta(days=AHEAD_DAYS)
    rows, announced = [], set()
    for m in meetings:
        if m["symbol"] in mine and today.isoformat() <= m["date"] <= end.isoformat():
            rows.append({"date": m["date"], "symbol": m["symbol"], "name": m["name"], "what": f"Board meeting: {m['what']}", "sure": "announced"})
            if "result" in str(m["what"]).lower():
                announced.add(m["symbol"])
    for d in dates:
        s = d["symbol"]
        if d["results"] and s not in announced and today <= (day := local_day(d["results"], s)) <= end:
            rows.append({"date": day.isoformat(), "symbol": s, "name": d["name"], "what": "Results", "sure": "estimate" if d["estimated"] else "announced"})
        # A payment date is a plain day sent as midnight UTC, so no time zone may move it.
        if d["dividend"] and today <= (day := datetime.fromtimestamp(d["dividend"], UTC).date()) <= end:
            rows.append({"date": day.isoformat(), "symbol": s, "name": d["name"], "what": "Dividend is paid", "sure": "announced"})
    for r in rows:
        r["mine"] = mine[r["symbol"]]
        r["days"] = (date.fromisoformat(r["date"]) - today).days
    return sorted(rows, key=lambda r: (r["date"], r["mine"], r["symbol"]))


async def calendar(svc: Any, userdata: Any) -> dict:
    mine = await my_companies(userdata)
    today = svc.today()
    symbols = [s for s in mine if s and s[0] != "^" and "=" not in s and not s.endswith("-USD")][:MAX_SYMBOLS]
    notes: list[str] = []

    async def dates() -> list[dict]:
        if not symbols:
            return []

        async def fetch() -> dict:
            got, failed = await svc.router.call("dates", lambda p: p.dates(symbols))
            return {"data": got, "source": "yahoo_research", "fallback_from": failed}

        env = await svc.swr("cal:" + ",".join(sorted(symbols)), TTL_S, fetch)
        freshness.note(env)
        return env["data"]

    async def meetings() -> list[dict]:
        return await svc.india.calendar() if any(s.endswith(".NS") for s in symbols) else []

    async def economy() -> list[dict]:
        env = await svc.eco(today.isoformat(), 31)
        freshness.note(env)
        return env["data"]["events"]

    with freshness.collect() as seen:
        got = await asyncio.gather(dates(), meetings(), economy(), return_exceptions=True)
    for label, g in zip(("RESULTS DATES", "INDIAN BOARD MEETINGS", "ECONOMIC RELEASES"), got, strict=True):
        if isinstance(g, DataError) and str(g) == OFF:
            notes.append("INDIAN BOARD MEETINGS ARE OFF: SWITCH ON NSE DATA IN SETTINGS TO ADD THEM (SETTINGS NSE ON). RESULTS DATES OF INDIAN COMPANIES THEN COME FROM NSE ITSELF")
        elif isinstance(g, Exception) and not isinstance(g, DataError):
            raise g
        elif isinstance(g, DataError):
            notes.append(f"MISSING: {label} ({redact(str(g))})")
    d, m, e = ([] if isinstance(g, BaseException) else g for g in got)
    rows = company_rows(d, m, mine, today)
    eco = [{"date": x["date"], "time": x.get("time"), "name": x["name"], "agency": x["agency"], "days": (date.fromisoformat(x["date"]) - today).days} for x in e if x.get("major")]
    week = sum(1 for r in rows if r["days"] <= 7)
    if not mine:
        empty = "Add a company to a watchlist (WL), or the shares you own to a portfolio (PORT). Their dates then show here."
    else:
        empty = f"Nothing is known for your companies in the next {AHEAD_DAYS} days."
    if len(mine) > len(symbols):
        notes.append(f"{len(mine) - len(symbols)} OF YOUR {len(mine)} SYMBOLS ARE INDEXES, CURRENCIES OR OVER THE LIMIT OF {MAX_SYMBOLS} AND HAVE NO DATES HERE")
    out = payload(None, "My calendar", [head("MY COMPANIES", str(len(symbols))), head("NEXT 7 DAYS", str(week))], [
        section("companies", "MY COMPANIES", [col("date", "DATE", "date"), col("days", "IN DAYS", "int"), col("symbol", "STOCK"), col("name", "COMPANY", width=34), col("what", "WHAT", width=40),
                                              col("sure", "DATE IS"), col("mine", "YOU")], rows,
                empty if not rows else "Enter opens the company. An estimate can move until the company announces its date."),
        section("economy", "ECONOMY (US)", [col("date", "DATE", "date"), col("days", "IN DAYS", "int"), col("time", "NEW YORK TIME"), col("name", "WHAT", width=52), col("agency", "FROM")], eco)],
        notes, "yahoo_research" + (" + nse_site" if m else ""))
    return freshness.stamp(envelope({"data": out, "source": out["source"]}, time.time(), stale=False), seen)
