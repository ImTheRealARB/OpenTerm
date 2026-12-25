"""MF RANK: Indian mutual funds ranked inside their category by return over 6 months, 1, 3 and 5 years.

AMFI's daily file gives today's price (NAV) of every fund, and its archive gives the same file for any past day. So a ranking of all funds costs
five downloads: today and one day for each period. A past day never changes, so each one is kept in the database and downloaded once.

Only DIRECT plans with the GROWTH option are ranked: a dividend plan's price falls at every payout and a regular plan pays a commission, so mixing them
would rank the plan and not the fund.
"""

from __future__ import annotations

import asyncio
import re
import zlib
from datetime import date, timedelta
from statistics import median
from typing import Any

import msgpack

from ..errors import DataError
from ..research.table import col, head, payload, section
from .mfund import minus_months

TTL_S = 21600.0
PERIODS = (("m6", "6 MONTHS", 6), ("y1", "1 YEAR", 12), ("y3", "3 YEARS, A YEAR", 36), ("y5", "5 YEARS, A YEAR", 60))
MIN_FUNDS = 3000  # a working day lists over 8,000 schemes; a holiday only the few hundred that publish every day
MAX_BACK = 7
# A yearly change beyond this is not an investment result: the fund changed the face value of its units.
ODD = 1.5
_DIRECT = re.compile(r"\bdirect\b", re.IGNORECASE)
_PAYOUT = re.compile(r"idcw|dividend|payout|reinvest|bonus|income distribution|segregated|unclaimed", re.IGNORECASE)
_GROWTH = re.compile(r"growth|\bgr\b", re.IGNORECASE)


def category(raw: str | None) -> str | None:
    """`Open Ended Schemes(Equity Schemes - Large Cap Fund)` -> `Large Cap Fund`. Closed funds, ETFs (they trade like shares) and old labels: None."""
    m = re.fullmatch(r"Open Ended Schemes?\s*\(\s*(.+?)\s+-\s*(.+?)\s*\)", (raw or "").strip())
    if not m or "exchange traded" in m[1].lower() or "etf" in m[2].lower():
        return None
    name = re.sub(r"[ -]+", " ", m[2].replace("’", "'")).strip()
    # The file names some categories in two ways, old and new; one name each, or half of the funds would be missing from the ranking.
    name = re.sub(r"\s*Funds?$", "", name, flags=re.IGNORECASE)
    group = "Index " if m[1].lower().startswith("index") else ""
    return f"{group}{name} Fund"


def name_of(row: dict) -> str:
    """The fund's name without the plan and option words that every ranked fund shares."""
    text = re.sub(r"[-\s(]*\b(direct|growth|plan|option)\b[)\s]*", " ", row["name"], flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", text).strip(" -") or row["name"]


def growth_direct(table: dict[str, Any]) -> list[dict]:
    """The rankable schemes of a parsed NAVAll file: [{code, name, category, nav, date}]."""
    out = []
    for r in table["rows"]:
        d = dict(zip(table["cols"], r, strict=True))
        cat = category(table["cats"][d["category"]] if d["category"] >= 0 else None)
        words = f"{d['name']} {d.get('plan') or ''} {d.get('option') or ''}"
        if cat and d["nav"] > 0 and _DIRECT.search(words) and _GROWTH.search(words) and not _PAYOUT.search(words):
            out.append({"code": int(d["code"]), "name": d["name"], "category": cat, "nav": d["nav"], "date": d["date"]})
    return out


def rank(funds: list[dict], past: dict[str, dict[int, float]]) -> list[dict]:
    """Adds the return of each period. Over a year it is per year (compound); a fund younger than the period stays blank."""
    for f in funds:
        for key, _, months in PERIODS:
            old = past.get(key, {}).get(f["code"])
            change = None if not old else (f["nav"] / old) ** (12 / months if months > 12 else 1) - 1
            f[key] = None if change is None or abs(change) > ODD else change
    return funds


def overview(funds: list[dict], day: str) -> dict:
    groups: dict[str, list[dict]] = {}
    for f in funds:
        groups.setdefault(f["category"], []).append(f)
    rows = []
    for name, fs in groups.items():
        best = max((f for f in fs if f["y3"] is not None), key=lambda f: f["y3"], default=None)
        rows.append({"category": name, "n": len(fs), "best": name_of(best) if best else None,
                     **{k: median(v) if (v := [f[k] for f in fs if f[k] is not None]) else None for k, _, _ in PERIODS}})
    rows.sort(key=lambda r: (r["y3"] is None, -(r["y3"] or 0)))
    return payload(None, "Mutual funds in India: every category", [head("FUNDS", f"{len(funds):,}"), head("CATEGORIES", str(len(rows))), head("PRICES OF", day)], [
        section("categories", "CATEGORIES", [col("category", "CATEGORY", width=38), col("n", "FUNDS", "int"), *(col(k, t, "pct") for k, t, _ in PERIODS),
                                             col("best", "BEST FUND OVER 3 YEARS", width=44)], rows,
                "The middle fund of each category (half did better, half did worse). Enter opens the ranking of a category.")], NOTES, "amfi")


NOTES = ["DIRECT PLANS WITH GROWTH OPTION ONLY. RETURNS ARE AFTER THE FUND'S YEARLY COSTS, BEFORE EXIT LOAD AND TAX",
         "A PAST RETURN SAYS LITTLE ABOUT THE NEXT ONE. FUNDS THAT CLOSED OR MERGED ARE NOT IN THE LIST, SO CATEGORIES LOOK A LITTLE BETTER THAN THEY WERE"]


def ranking(funds: list[dict], words: str, day: str) -> dict:
    want = [w for w in re.split(r"[^a-z0-9&]+", words.lower()) if w and w not in ("fund", "funds")]
    names = sorted({f["category"] for f in funds})
    hits = [n for n in names if all(w in re.split(r"[^a-z0-9&]+", n.lower()) for w in want)] or [n for n in names if all(w in n.lower() for w in want)]
    if not hits:
        raise DataError("not_found", f"NO FUND CATEGORY LIKE {words.upper()[:40]}", "TRY: LARGE CAP, SMALL CAP, FLEXI CAP, ELSS, LIQUID, GILT, OR MF RANK FOR ALL")
    exact = [n for n in hits if re.split(r"[^a-z0-9&]+", n.lower())[:-1] == want]  # "large cap" is that category, not "large & mid cap" too
    chosen = set(exact or hits)
    fs = [f for f in funds if f["category"] in chosen]
    mid = {k: median(v) if (v := [f[k] for f in fs if f[k] is not None]) else None for k, _, _ in PERIODS}
    sort = next((k for k in ("y3", "y1", "m6") if mid[k] is not None), "y3")
    fs.sort(key=lambda f: (f[sort] is None, -(f[sort] or 0)))
    rows = [{"rank": i if f[sort] is not None else None, "name": name_of(f), "code": str(f["code"]), "nav": f["nav"], "diff": f[sort] - mid[sort] if f[sort] is not None else None,
             **{k: f[k] for k, _, _ in PERIODS}} for i, f in enumerate(fs, 1)]
    title = " and ".join(sorted(chosen)) if len(chosen) <= 2 else f"{len(chosen)} categories like {words}"
    by = next(t for k, t, _ in PERIODS if k == sort)
    return payload(None, f"{title}: {len(fs)} funds ranked", [head("RANKED BY", by), head("MIDDLE FUND", f"{mid[sort] * 100:.1f}%" if mid[sort] is not None else None), head("PRICES OF", day)], [
        section("funds", "FUNDS", [col("rank", "RANK", "int"), col("name", "FUND", width=52), *(col(k, t, "pct") for k, t, _ in PERIODS), col("diff", "AGAINST THE MIDDLE FUND", "pct"),
                                   col("nav", "PRICE (NAV)", "num"), col("code", "CODE")], rows, "Enter opens a fund.")], NOTES, "amfi")


async def _past(svc: Any, db: Any, target: date) -> dict[int, float]:
    """Prices of the last working day on or before `target`: {scheme code: NAV}. From the database, or one archive download."""
    key = f"amfi:nav:{target.isoformat()}"
    async with db.execute("SELECT value FROM kv WHERE key = ?", (key,)) as cur:
        row = await cur.fetchone()
    if row is not None:
        return msgpack.unpackb(zlib.decompress(row[0]), strict_map_key=False)
    for back in range(MAX_BACK):
        day = target - timedelta(days=back)
        if day.weekday() > 4:
            continue
        table, _ = await svc.router.call("mfnav", lambda p, day=day: p.nav_on(day))
        if len(table["rows"]) < (1 if svc.fixed_today else MIN_FUNDS):  # the recorded test files hold a few hundred funds
            continue
        ci, ni = table["cols"].index("code"), table["cols"].index("nav")
        navs = {int(r[ci]): r[ni] for r in table["rows"]}
        await db.execute("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, zlib.compress(msgpack.packb(navs))))
        await db.commit()
        return navs
    raise DataError("unavailable", f"AMFI HAS NO PRICES AROUND {target.isoformat()}")


async def mf_rank(svc: Any, db: Any, q: str) -> dict:
    async def fetch() -> dict:
        table, failed = await svc.router.call("mfnav", lambda p: p.navall())
        funds = growth_direct(table)
        if not funds:
            raise DataError("unavailable", "AMFI'S FILE LISTS NO DIRECT GROWTH FUND: ITS FORMAT MAY HAVE CHANGED")
        day = date.fromisoformat(table["nav_date"])
        funds = [f for f in funds if (day - date.fromisoformat(f["date"])).days <= 10]  # a fund that stopped publishing is closed
        # One bad period must not hide the others: its column stays blank and the note says why.
        past = await asyncio.gather(*(_past(svc, db, minus_months(day, m)) for _, _, m in PERIODS), return_exceptions=True)
        missing = []
        for (_, title, _), p in zip(PERIODS, past, strict=True):
            if isinstance(p, Exception):
                missing.append(f"MISSING: {title} ({p})")
        if len(missing) == len(PERIODS):
            raise next(p for p in past if isinstance(p, Exception))
        ranked = rank(funds, {k: p for (k, _, _), p in zip(PERIODS, past, strict=True) if not isinstance(p, Exception)})
        return {"data": {"funds": ranked, "day": table["nav_date"], "missing": missing}, "source": "amfi", "fallback_from": failed}

    env = await svc.swr("w:mfrank", TTL_S, fetch)
    d = env["data"]
    funds = [dict(f) for f in d["funds"]]
    out = ranking(funds, q, d["day"]) if q.strip() else overview(funds, d["day"])
    out["notes"] = [*d["missing"], *out["notes"]]
    return {**env, "data": out}
