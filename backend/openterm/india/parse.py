"""NSE answers -> plain rows. Pure functions: no network, no clock, no database, so every rule here has a test on a real recording.

NSE writes numbers as text ("1,234.50", "-", " 71.97"), dates in four different ways, and percentages sometimes as 14.7 and sometimes as
0.147. All of that is settled here, once. A value NSE left out stays None: it is never turned into a zero.
"""

from __future__ import annotations

import csv
import io
import re
from datetime import UTC, date, datetime
from typing import Any
from urllib.parse import urlsplit

from ..providers.base import ProviderError

_DATE_FORMS = ("%d-%b-%Y", "%d-%m-%Y", "%b %d, %Y", "%Y-%m-%d")


def num(v: Any) -> float | None:
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).replace(",", "").strip()
    try:
        return float(s)
    except ValueError:
        return None  # "-", "", "NA": NSE's ways of writing "not reported"


def day(v: Any) -> date | None:
    """'24-Dec-2026 20:59:19', '30-SEP-2026', '31-12-2018' or 'Dec 24, 2026' -> a date."""
    text = str(v or "").strip()
    for form in _DATE_FORMS:
        head = " ".join(text.split()[: form.count(" ") + 1])
        try:
            return datetime.strptime(head.title() if "%b" in form else head, form).date()
        except ValueError:
            continue
    return None


def iso(v: Any) -> str | None:
    d = day(v)
    return d.isoformat() if d else None


def epoch(d: date) -> int:
    """Option expiries travel as 00:00 UTC of the expiry date, like Yahoo's."""
    return int(datetime(d.year, d.month, d.day, tzinfo=UTC).timestamp())


def _csv(text: str) -> list[dict[str, str]]:
    return [{(k or "").strip(): (v or "").strip() for k, v in row.items() if isinstance(v, str) or v is None}
            for row in csv.DictReader(io.StringIO(text))]


def _rows(body: Any, key: str = "data") -> list[dict]:
    rows = body.get(key) if isinstance(body, dict) else body
    if not isinstance(rows, list):
        raise ProviderError("unavailable", "NSE SENT AN ANSWER OPENTERM DOES NOT UNDERSTAND")
    return [r for r in rows if isinstance(r, dict)]


# --- files ------------------------------------------------------------------------------------------------------------------------
def delivery(text: str) -> tuple[date, dict[str, list]]:
    """The full security-wise file -> (trading day, {symbol: [close, % change, volume, delivered shares, delivered %, turnover in rupees]}).
    EQ and BE only: the ordinary share series. BE is settled trade for trade, so NSE prints no delivery figure for it."""
    out: dict[str, list] = {}
    when: date | None = None
    for r in _csv(text):
        if r.get("SERIES") not in ("EQ", "BE"):
            continue
        when = when or day(r.get("DATE1"))
        close, prev = num(r.get("CLOSE_PRICE")), num(r.get("PREV_CLOSE"))
        turnover = num(r.get("TURNOVER_LACS"))
        out[r["SYMBOL"]] = [close, (close / prev - 1) if close and prev else None, num(r.get("TTL_TRD_QNTY")), num(r.get("DELIV_QTY")),
                            None if (p := num(r.get("DELIV_PER"))) is None else p / 100, None if turnover is None else turnover * 1e5]
    if when is None or not out:
        raise ProviderError("unavailable", "NSE DELIVERY FILE HAS NO ROWS")
    return when, out


def deals(text: str) -> list[dict]:
    """bulk.csv / block.csv. On a day without deals NSE sends one row that says NO RECORDS: that is an empty list, not an error."""
    out = []
    for r in _csv(text):
        qty, price = num(r.get("Quantity Traded")), num(r.get("Trade Price / Wght. Avg. Price"))
        if not iso(r.get("Date")) or qty is None:
            continue
        out.append({"date": iso(r["Date"]), "symbol": f"{r['Symbol']}.NS", "name": r.get("Security Name"), "client": r.get("Client Name"),
                    "side": r.get("Buy/Sell", "").upper(), "qty": qty, "price": price, "value": None if price is None else qty * price})
    return out


def participants(text: str) -> tuple[str | None, list[dict]]:
    """Open futures and options contracts by type of investor. The first line is a title with the date, the table starts at line two."""
    title, _, table = text.lstrip().partition("\n")
    m = re.search(r"as on (\w{3} \d{1,2}, \d{4})", title)
    names = {"Client": "RETAIL AND OTHERS", "DII": "INDIAN FUNDS (DII)", "FII": "FOREIGN FUNDS (FII)", "Pro": "BROKERS' OWN BOOKS"}
    out = []
    for r in _csv(table):
        who = names.get(r.get("Client Type", ""))
        if who is None:
            continue
        g = {k: num(v) for k, v in r.items()}
        long, short = g.get("Future Index Long"), g.get("Future Index Short")
        out.append({
            "who": who, "fut_long": long, "fut_short": short, "fut_net": None if long is None or short is None else long - short,
            "long_share": long / (long + short) if long is not None and short is not None and long + short else None,
            "call_net": _minus(g.get("Option Index Call Long"), g.get("Option Index Call Short")),
            "put_net": _minus(g.get("Option Index Put Long"), g.get("Option Index Put Short")),
            "stock_net": _minus(g.get("Future Stock Long"), g.get("Future Stock Short"))})
    if not out:
        raise ProviderError("unavailable", "NSE PARTICIPANT FILE HAS NO ROWS")
    return iso(m.group(1)) if m else None, out


def _minus(a: float | None, b: float | None) -> float | None:
    return None if a is None or b is None else a - b


def ban_list(text: str) -> tuple[str | None, set[str]]:
    lines = text.strip().splitlines()
    m = re.search(r"(\d{2}-\w{3}-\d{4})", lines[0]) if lines else None
    return iso(m.group(1)) if m else None, {ln.split(",")[1].strip() for ln in lines[1:] if ln.count(",") >= 1}


_ARCHIVE_HOSTS = ("nsearchives.nseindia.in", "nsearchives.nseindia.com")


def archive_path(url: str, pattern: str = r"/corporate/xbrl/[\w.-]+\.xml") -> str | None:
    """`https://nsearchives.nseindia.in/corporate/xbrl/X.xml` -> `corporate/xbrl/X.xml` (or another `pattern`: a filed PDF). Anything else -> None, so an address inside an
    answer can never make OpenTerm fetch from another host or folder (an allowlist, not a denylist)."""
    u = urlsplit(url or "")
    ok = u.scheme == "https" and u.netloc in _ARCHIVE_HOSTS
    return u.path.lstrip("/") if ok and re.fullmatch(pattern, u.path) and ".." not in u.path else None


_PCT = re.compile(r'<[\w-]+:ShareholdingAsAPercentageOfTotalNumberOfShares [^>]*contextRef="([^"]+)"[^>]*>([^<]*)<')
_NAME = re.compile(r'<[\w-]+:NameOfTheShareholder [^>]*contextRef="([^"]+)"[^>]*>([^<]*)<')
# Our key -> the context names of the two layouts NSE has used (2024: `MutualFundsOrUtiI`, percent; since late 2025: `..._ContextI`, ratio)
_GROUPS = {"promoters": "shareholdingofpromoterandpromotergroup", "foreign": "institutionsforeign", "domestic": "institutionsdomestic",
           "funds": "mutualfundsoruti", "insurance": "insurancecompanies", "government": "governments", "public": "noninstitutions"}
_OWNERS = {"mutualfunds": "MUTUAL FUND", "insurance": "INSURER", "foreignportfolio": "FOREIGN FUND", "providentfunds": "PENSION FUND",
           "banks": "BANK", "sovereign": "SOVEREIGN FUND", "alternative": "ALTERNATIVE FUND"}


def shareholding(xml: str) -> dict:
    """One quarter's filed shareholding -> {promoters, foreign, domestic, ...: ratio, holders: [{name, kind, pct}]}.
    Only organisations are listed by name. Private people above 1% are in the filing too, but this screen does not need them."""
    pct = {}
    for ctx, v in _PCT.findall(xml):
        pct[re.sub(r"(_context)?i$", "", ctx.lower()) if re.search(r"(_Context)?I$", ctx) else ctx.lower()] = num(v)
    total = pct.get("shareholdingpattern")
    if not total:
        raise ProviderError("unavailable", "NSE SHAREHOLDING FILE HAS NO TOTAL")
    out: dict[str, Any] = {k: None if pct.get(name) is None else pct[name] / total for k, name in _GROUPS.items()}
    holders = []
    for ctx, name in _NAME.findall(xml):
        key = ctx.removeprefix("D_").lower()
        kind = next((label for word, label in _OWNERS.items() if word in key), None)
        share = pct.get(key)
        if kind and share:
            holders.append({"name": " ".join(name.split()).upper().replace("&AMP;", "&"), "kind": kind, "pct": share / total})
    out["holders"] = sorted(holders, key=lambda h: -h["pct"])
    return out


# --- website pages (only with SETTINGS NSE ON) ----------------------------------------------------------------------------------------
def flows(body: Any) -> dict:
    """{date, fii: {buy, sell, net}, dii: {...}} in rupees (NSE prints crore)."""
    out: dict[str, Any] = {}
    for r in _rows(body):
        who = "dii" if r.get("category") == "DII" else "fii" if str(r.get("category", "")).startswith("FII") else None
        if who:
            out[who] = {k: None if (v := num(r.get(f"{k}Value"))) is None else v * 1e7 for k in ("buy", "sell", "net")}
            out["date"] = iso(r.get("date"))
    if "fii" not in out or "dii" not in out or out.get("date") is None:
        raise ProviderError("unavailable", "NSE FII/DII TABLE IS INCOMPLETE")
    return out


def announcements(body: Any) -> list[dict]:
    out = []
    for r in _rows(body):
        url = str(r.get("attchmntFile") or "")
        out.append({"date": str(r.get("sort_date") or "")[:16], "kind": (r.get("desc") or "").strip(),
                    "text": " ".join(str(r.get("attchmntText") or "").split()),
                    "url": url if urlsplit(url).netloc in _ARCHIVE_HOSTS else None})
    return sorted(out, key=lambda x: x["date"], reverse=True)


def shareholding_index(body: Any) -> list[dict]:
    """The quarters on file, newest first, one row per quarter end (a corrected filing replaces the first one)."""
    out: dict[str, dict] = {}
    for r in _rows(body):
        d = day(r.get("date"))
        if d is None or (d.month, d.day) not in ((3, 31), (6, 30), (9, 30), (12, 31)):
            continue  # filings made after a merger or a buyback carry odd dates: they are not quarter ends
        row = {"date": d.isoformat(), "promoters": _ratio(r.get("pr_and_prgrp")), "public": _ratio(r.get("public_val")), "xbrl": r.get("xbrl"),
               "filed": iso(r.get("submissionDate")) or ""}
        if d.isoformat() not in out or row["filed"] > out[d.isoformat()]["filed"]:
            out[d.isoformat()] = row
    return sorted(out.values(), key=lambda x: x["date"], reverse=True)


def _ratio(v: Any) -> float | None:
    return None if (n := num(v)) is None else n / 100


def insiders(body: Any) -> list[dict]:
    """Trades that insiders reported. Free shares (ESOP), gifts and transfers inside a family are marked: only a market trade says something
    about what the insider thinks of the price."""
    out = []
    for r in _rows(body):
        side = (r.get("tdpTransactionType") or "").strip()
        qty, value = num(r.get("secAcq")), num(r.get("secVal"))
        mode = (r.get("acqMode") or "").strip()
        out.append({"date": iso(r.get("acqtoDt")), "filed": iso(r.get("date")), "name": (r.get("acqName") or "").strip(),
                    "role": "" if r.get("personCategory") in (None, "-") else r["personCategory"], "side": "" if side == "-" else side.upper(), "how": mode,
                    "market": "YES" if mode.lower().startswith("market") else "", "qty": qty, "value": value or None,
                    "price": value / qty if value and qty else None, "after": _ratio(r.get("afterAcqSharesPer"))})
    return sorted(out, key=lambda x: x["date"] or "", reverse=True)


def pledge(body: Any) -> dict | None:
    """The newest pledge disclosure: how much of the promoters' own holding is pledged as security for loans."""
    rows = _rows(body)
    if not rows:
        return None
    r = max(rows, key=lambda x: iso(x.get("shp")) or "")
    return {"date": iso(r.get("shp")), "of_promoters": _ratio(r.get("percPromoterShares")), "of_company": _ratio(r.get("percTotShares"))}


def watch_lists(asm: Any, gsm: Any) -> dict[str, list[str]]:
    """symbol -> the plain-English reasons it is under extra supervision at NSE."""
    out: dict[str, list[str]] = {}
    for part, label in (("longterm", "LONG-TERM"), ("shortterm", "SHORT-TERM")):
        for r in _rows((asm or {}).get(part) or {"data": []}):
            out.setdefault(str(r.get("symbol")), []).append(f"NSE EXTRA WATCH, {label} ({str(r.get('asmSurvIndicator') or '').upper()})")
    for r in _rows(gsm):
        out.setdefault(str(r.get("symbol")), []).append(f"NSE GRADED SURVEILLANCE ({str(r.get('gsmStage') or '').upper()})")
    return out


def events(body: Any) -> list[dict]:
    out = [{"date": iso(r.get("date")), "symbol": f"{r.get('symbol')}.NS", "name": r.get("company"), "what": r.get("purpose"),
            "detail": " ".join(str(r.get("bm_desc") or "").split())} for r in _rows(body)]
    seen: dict[tuple, dict] = {(x["date"], x["symbol"], x["what"]): x for x in out if x["date"]}
    return sorted(seen.values(), key=lambda x: (x["date"], x["symbol"]))


def expiry_days(info: Any) -> list[date]:
    days = (info or {}).get("expiryDates") if isinstance(info, dict) else None
    return sorted(d for d in (day(x) for x in days or []) if d)


def option_chain(symbol: str, body: Any, days: list[date], want: date, source: str) -> dict:
    """NSE's chain -> the chain every option screen reads (options/chain.py). NSE prints 0 for "no quote" and "no trade": those become None."""
    rec = (body or {}).get("records") if isinstance(body, dict) else None
    if not rec or not rec.get("data") or num(rec.get("underlyingValue")) is None:
        raise ProviderError("not_found", "NSE SENT AN EMPTY OPTION CHAIN")
    calls, puts = [], []
    for row in rec["data"]:
        for key, out in (("CE", calls), ("PE", puts)):
            o = row.get(key)
            if not o or not num(o.get("strikePrice")):  # NSE pads the list with an empty strike of 0
                continue
            iv = num(o.get("impliedVolatility"))
            out.append({"strike": float(o["strikePrice"]), "bid": num(o.get("buyPrice1")) or None, "ask": num(o.get("sellPrice1")) or None,
                        "last": num(o.get("lastPrice")) or None, "volume": num(o.get("totalTradedVolume")), "oi": num(o.get("openInterest")),
                        "oi_chg": num(o.get("changeinOpenInterest")), "iv_vendor": iv / 100 if iv else None, "iv_from": "NSE", "itm": False})
    stamp = rec.get("timestamp")
    try:
        quoted = datetime.strptime(f"{stamp} +0530", "%d-%b-%Y %H:%M:%S %z").timestamp()
    except (TypeError, ValueError):
        quoted = None
    # Trading in Indian options ends at 15:30 IST (10:00 UTC) on the expiry day; the US close the other chains use would add most of a day.
    return {"symbol": symbol, "spot": float(rec["underlyingValue"]), "quote_time": quoted, "currency": "INR", "close": epoch(want) + 10 * 3600,
            "expirations": [epoch(d) for d in days], "expiry": epoch(want), "calls": calls, "puts": puts, "source": source}
