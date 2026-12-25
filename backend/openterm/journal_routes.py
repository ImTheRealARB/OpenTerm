"""JRNL routes (`/api/journal/*`): import a broker file, list fills, the analysis (round trips, stats, diagnostics) and the Shadow Account job.

The server parses and matches in plain Python; the Shadow Account fetches daily bars here, writes them to a content-addressed data file and
submits an internal `journal.shadow` job, so pandas and the backtester load in a worker, never in the request thread (as BT and the quant jobs do).
"""

import asyncio
import re
import statistics
import time
from datetime import date

from fastapi import APIRouter, Query, Request

from .api import bt_of
from .barfetch import fetch_bars
from .bt import catalog
from .errors import DataError
from .http_util import error, jobs_of, json_object, loopback, svc, user
from .jobs.kinds import BadParams
from .journal import roundtrips, tax
from .journal.parsers import BROKERS, JournalError, inspect, parse
from .journal.store import MAX_FILLS_SHOWN, JournalStore
from .research.table import col, head, payload, section
from .responses import Orjson, OrjsonRoute
from .symbols import resolve
from .userdata import UserDataError

router = APIRouter(prefix="/api/journal", route_class=OrjsonRoute)
HEADLINE = "HISTORICAL SIMULATION, NOT A FORECAST"
MIN_TRIPS = 5
RULES = ("hold", "stop_target")


def store_of(request: Request) -> JournalStore:
    return JournalStore(user(request).db)


def local_only() -> Orjson:
    return Orjson({"error": "THE JOURNAL CAN ONLY BE CHANGED FROM THIS MACHINE", "kind": "forbidden"}, status_code=403)


def bad(msg: str, detail: str | None = None) -> Orjson:
    return Orjson({"error": msg, "kind": "bad_request", **({"detail": detail} if detail else {})}, status_code=400)


async def _text_body(request: Request) -> tuple[dict, str]:
    body = await json_object(request)
    text = body.get("text")
    if not isinstance(text, str) or not text.strip():
        raise UserDataError("bad_request", "BODY NEEDS text: THE FILE'S CONTENT")
    return body, text


@router.post("/preview")
async def journal_preview(request: Request):
    """What a file looks like: the broker it is detected as, its columns and a guessed mapping (the generic mapping step)."""
    try:
        _, text = await _text_body(request)
        return inspect(text)
    except JournalError as e:
        return bad(str(e), e.detail)
    except UserDataError as e:
        return error(e)


@router.post("/import")
async def journal_import(request: Request):
    if not loopback(request):
        return local_only()
    try:
        body, text = await _text_body(request)
        mapping = body.get("mapping")
        if mapping is not None and not isinstance(mapping, dict):
            raise UserDataError("bad_request", "MAPPING MUST BE AN OBJECT {field: column}")
        broker, trades, ignored = parse(text, str(body.get("broker") or "auto").lower(), mapping, body.get("date_order"),
                                        str(body.get("currency") or "USD"))
    except JournalError as e:
        return bad(str(e), e.detail)
    except UserDataError as e:
        return error(e)
    out = await store_of(request).add(trades, broker, str(body.get("name") or f"pasted {broker}"), ignored)
    return {**out, "first": min(t.time for t in trades), "last": max(t.time for t in trades)}


@router.get("/summary")
async def journal_summary(request: Request):
    return {**await store_of(request).summary(), "brokers": list(BROKERS)}


@router.get("/trades")
async def journal_trades(request: Request, currency: str | None = Query(None, max_length=3), symbol: str | None = Query(None, max_length=32)):
    fills = await store_of(request).fills(currency.upper() if currency else None, symbol.upper() if symbol else None)
    return {"fills": fills[-MAX_FILLS_SHOWN:], "total": len(fills), "truncated": len(fills) > MAX_FILLS_SHOWN}


@router.get("/analysis")
async def journal_analysis(request: Request, currency: str | None = Query(None, max_length=3)):
    try:
        return await store_of(request).analysis(currency.upper() if currency else None)
    except KeyError:
        return bad(f"NO TRADES IN {currency.upper() if currency else ''}")


TAX_NOTES = [
    "NOT TAX ADVICE. CHECK IT AGAINST YOUR BROKER'S TAX REPORT BEFORE YOU FILE",
    "OLDEST SHARES ARE SOLD FIRST. HELD OVER 12 MONTHS = LONG TERM. BOUGHT AND SOLD THE SAME DAY = INTRADAY, WHICH IS BUSINESS INCOME",
    "EVERY SYMBOL IS TREATED AS A LISTED SHARE OR SHARE FUND. GOLD, SILVER, DEBT AND OVERSEAS FUNDS HAVE OTHER RULES",
    "SPLITS, BONUS SHARES, MERGERS AND IPO SHARES ARE NOT IN A TRADE FILE: CHECK THOSE COMPANIES BY HAND",
]
TAX_COLS = [col("symbol", "SYMBOL", width=16), col("type", "TYPE", width=12), col("qty", "SHARES", "num"), col("bought", "BOUGHT", "date"), col("sold", "SOLD", "date"),
            col("days", "DAYS HELD", "int"), col("cost", "COST", "num"), col("value", "SOLD FOR", "num"), col("fees", "CHARGES", "num"), col("gain", "GAIN", "num"),
            col("check", "CHECK", width=60)]


def _tax_table(fills: list[dict], year: int | None) -> dict:
    got = tax.gains(fills)
    every = [*got["rows"], *got["missing"]]
    years = sorted({r["fy"] for r in every}, reverse=True)
    if not years:
        return payload(None, "Capital gains", [], [], ["NO SALES OF INDIAN SHARES IN THE JOURNAL: JRNL IMPORT ADDS A BROKER FILE (ZERODHA: CONSOLE, REPORTS, TRADEBOOK)"], "your journal")
    year = years[0] if year is None else year
    rows = [r for r in got["rows"] if r["fy"] == year]
    missing = [r for r in got["missing"] if r["fy"] == year]
    unsure = {r["symbol"][:-3] for r in got["missing"]}  # a split shows up as sales without purchases: the matched rows may be wrong too
    for r in rows:
        why = []
        if r["symbol"][:-3] in unsure:
            why.append("SOME PURCHASES ARE MISSING, OR THE SHARE SPLIT")
        if r["type"] == "Long term" and date.fromisoformat(r["bought"]) < tax.GRANDFATHERED:
            why.append("BOUGHT BEFORE FEB 2018: THE PRICE OF 31 JAN 2018 MAY LOWER THE GAIN")
        r["check"] = " · ".join(why) or None
    kinds = {k: [r for r in rows if r["type"] == k] for k in ("Short term", "Long term", "Intraday")}
    total = {k: sum(r["gain"] for r in v) for k, v in kinds.items()}
    est = tax.estimate(year, total["Short term"], total["Long term"])
    tops = [head("YEAR", f"{tax.fy_name(year)} (APR TO MAR)"), *(head(f"{k.upper()} GAIN", f"{total[k]:,.0f} INR", total[k]) for k in kinds),
            head("TAX ESTIMATE", f"{est['tax']:,.0f} INR" if est else "-", est["tax"] if est else None)]
    notes = list(TAX_NOTES)
    if est:
        st, lt, free = tax.RATES[year]
        notes.insert(1, f"ESTIMATE = {st:.0%} OF SHORT-TERM AND {lt:.1%} OF LONG-TERM GAINS OVER {free:,.0f} INR. BEFORE CESS, SURCHARGE, INTRADAY INCOME AND LOSSES OF EARLIER YEARS")
    else:
        notes.insert(1, "NO TAX ESTIMATE FOR THIS YEAR: OPENTERM KNOWS THE RATES OF " + " AND ".join(tax.fy_name(y) for y in sorted(tax.RATES))
                     + (". THE RATES CHANGED ON 23 JULY 2024, INSIDE THIS YEAR" if year == 2024 else ""))
    if rows and not any(r["fees"] for r in rows):
        notes.append("YOUR FILE HAS NO CHARGES, SO THESE GAINS ARE BEFORE BROKERAGE")
    if got["other"]:
        notes.append(f"{got['other']} TRADES LEFT OUT: FUTURES, OPTIONS, OTHER CURRENCIES OR SHARES THAT ARE NOT ON NSE OR BSE")
    summary = [{"type": k, "sales": len(v), "cost": sum(r["cost"] for r in v), "value": sum(r["value"] for r in v), "fees": sum(r["fees"] for r in v), "gain": total[k]}
               for k, v in kinds.items()]
    sections = [
        section("summary", "SUMMARY", [col("type", "TYPE", width=14), col("sales", "LOTS SOLD", "int"), *TAX_COLS[6:10]], summary,
                f"Years with sales: {', '.join(tax.fy_name(y) for y in years)}. JRNL TAX {tax.fy_name(years[-1])} opens that year. V shows the next table, E saves it as CSV."),
        section("lots", "EACH LOT SOLD", TAX_COLS, sorted(rows, key=lambda r: (r["sold"], r["symbol"], r["bought"])))]
    if missing:
        sections.append(section("missing", "SOLD WITHOUT A PURCHASE", [c for c in TAX_COLS if c["key"] in ("symbol", "qty", "sold", "value")], missing,
                                "Not counted above. Import the older trade files, or add these by hand: IPO, bonus, split or transferred shares have no purchase in the file."))
    return payload(None, "Capital gains, India", tops, sections, notes, "your journal")


@router.get("/tax")
async def journal_tax(request: Request, year: str | None = Query(None, max_length=7)):
    """JRNL TAX: Indian capital gains per lot for one financial year (`2025-26` or `2025`), the newest year with a sale when none is named."""
    if year and not (re.fullmatch(r"20\d\d(-\d\d)?", year) and (len(year) == 4 or int(year[5:]) == (int(year[:4]) + 1) % 100)):
        return bad("YEAR MUST LOOK LIKE 2025-26")
    now = time.time()
    data = _tax_table(await store_of(request).fills(), int(year[:4]) if year else None)
    return {"data": data, "source": "journal", "as_of": now, "age_s": 0.0, "stale": False, "fallback_from": []}


@router.delete("/trades")
async def journal_clear(request: Request, broker: str | None = Query(None, max_length=16)):
    if not loopback(request):
        return local_only()
    return {"deleted": await store_of(request).clear(broker.lower() if broker else None)}


# --- Shadow Account -----------------------------------------------------------------------------------------------------------------------
def _covering_range(first: date) -> str:
    days = (date.today() - first).days + 45
    for r, n in (("1Y", 366), ("2Y", 731), ("3Y", 1096), ("5Y", 1827), ("10Y", 3653), ("20Y", 7305)):
        if days <= n:
            return r
    return "MAX"


def _num(body: dict, key: str, lo: float, hi: float, default):
    v = body.get(key)
    if v is None or v == "":
        return default
    if isinstance(v, bool) or not isinstance(v, int | float) or not lo <= v <= hi:
        raise UserDataError("bad_request", f"{key.upper()} MUST BE A NUMBER {lo:g}-{hi:g}")
    return float(v)


def shadow_rule(body: dict, trips: list[dict]) -> dict:
    """The rule to replay. Its numbers come from the user's own trips unless typed: hold = the median holding time in days (at least 1),
    stop = the median loss in percent, target = twice the stop."""
    kind = str(body.get("rule") or "hold").lower()
    if kind not in RULES:
        raise UserDataError("bad_request", f"RULE MUST BE {' OR '.join(RULES)}")
    med_days = statistics.median(t["hold_s"] for t in trips) / 86400
    losses = [abs(t["pnl_pct"]) * 100 for t in trips if t["pnl"] < 0]
    stop_auto = min(30.0, max(0.5, round(statistics.median(losses), 1))) if losses else 2.0
    hold = _num(body, "hold_days", 1, 250, max(1, round(med_days)))
    stop = _num(body, "stop_pct", 0.1, 50, stop_auto)
    target = _num(body, "target_pct", 0.1, 200, round(2 * stop, 1))
    if kind == "hold":
        return {"kind": "hold", "hold_days": int(hold), "text": f"HOLD EVERY ENTRY {int(hold)} TRADING DAYS"}
    return {"kind": "stop_target", "stop_pct": stop, "target_pct": target, "max_days": 60,
            "text": f"STOP {stop:g}% (YOUR MEDIAN LOSS UNLESS TYPED), TARGET {target:g}%, AT MOST 60 DAYS; CHECKED ON DAILY CLOSES"}


@router.post("/shadow")
async def journal_shadow(request: Request):
    try:
        body = await json_object(request)
        fills = await store_of(request).fills()
        trips, _ = roundtrips.match(fills)
        n_by: dict[str, int] = {}
        for t in trips:
            n_by[t["currency"]] = n_by.get(t["currency"], 0) + 1
        cur = str(body.get("currency") or "").upper() or max(n_by, key=lambda c: (n_by[c], c), default="")
        mine = [t for t in trips if t["currency"] == cur]
        if len(mine) < MIN_TRIPS:
            raise UserDataError("bad_request", f"NOT RUNNABLE: {len(mine)} ROUND TRIPS{' IN ' + cur if cur else ''}, NEED {MIN_TRIPS}. IMPORT MORE TRADES")
        rule = shadow_rule(body, mine)
        fees = _num(body, "fees_bps", 0, 1000, 0.0)
        max_syms = int(_num(body, "max_symbols", 1, 12, 8))
        count: dict[str, int] = {}
        for t in mine:
            count[t["symbol"]] = count.get(t["symbol"], 0) + 1
        picked = sorted(count, key=lambda s: (-count[s], s))[:max_syms]
        rows = [t for t in mine if t["symbol"] in picked]
        first = date.fromisoformat(min(t["entry_time"][:10] for t in rows))
        range_ = _covering_range(first)
        sym_of = {s: resolve(s) for s in picked}
        envs, errs = await fetch_bars(svc(request), sorted(set(sym_of.values())), range_, tolerate=True)
        skipped = [{"symbol": s, "why": str(errs[sym_of[s]]).upper()[:160]} for s in picked if sym_of[s] in errs]
        have = {s: sym_of[s] for s in picked if sym_of[s] in envs}
        if not have:
            raise DataError("unavailable", "NO DAILY BARS FOR ANY OF YOUR SYMBOLS: " + "; ".join(f"{k['symbol']}: {k['why']}" for k in skipped))
        engine = catalog.engine_for(sorted(have.values()))
        if engine not in catalog.BUILT or engine == "options":
            raise UserDataError("bad_request", f"ENGINE {engine.upper()} CANNOT RUN THE SHADOW ACCOUNT")
        payload = {"bars": {have[s]: envs[have[s]]["data"] for s in have}}
        sha, path = await asyncio.to_thread(bt_of(request).write_data, payload)
        trip_rows = [{"symbol": have[t["symbol"]], "entry": t["entry_time"][:10], "exit": t["exit_time"][:10],
                      "dir": 1 if t["side"] == "long" else -1, "pnl": t["pnl"]} for t in rows if t["symbol"] in have]
        params = {
            "data_path": str(path), "data_sha": sha, "trips": trip_rows, "rule": rule, "engine": engine, "currency": cur,
            "config": {"initial_cash": 100_000.0, **({"fees_bps": fees} if fees else {})}, "bars_per_year": 365 if engine == "crypto" else 252,
            "skipped": skipped,
            "labels": {"headline": HEADLINE, "engine": engine, "fees_bps": fees, "costs": catalog.COSTS.get(engine, ""),
                       "sources": [{"symbol": have[s], "name": envs[have[s]].get("source"), "as_of": envs[have[s]].get("as_of"),
                                    "age_s": envs[have[s]].get("age_s"), "stale": bool(envs[have[s]].get("stale"))} for s in have],
                       "fixtures": bool(request.app.state.settings.openterm_fixtures)},
        }
        return Orjson(await jobs_of(request).submit("journal.shadow", params, internal=True))
    except (UserDataError, DataError) as e:
        return error(e)
    except BadParams as e:
        return error(DataError("bad_request", str(e)))
