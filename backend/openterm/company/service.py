"""The company tools on top of DataService: which answers each one needs, and one currency for all of them."""

from __future__ import annotations

import asyncio
import time
from datetime import UTC, datetime
from typing import TYPE_CHECKING

from .. import freshness
from ..errors import DataError
from ..fund import metrics as mt
from ..providers import yahoo_statements
from ..providers.news import short_name
from ..redact import redact
from ..research.table import col, payload, section
from ..research.valuation import Fin, _flow_parts
from ..service import envelope
from ..symbols import resolve
from . import model as md

if TYPE_CHECKING:
    from ..service import DataService

MAX_COMPARE = 4
DAY = 86400


def _ratio(a: float | None, b: float | None) -> float | None:
    return a / b if a is not None and b else None


def _return(bars: dict, days: int) -> float | None:
    """Change of the closing price over the last `days` days. None when the history does not reach back that far."""
    points = [(t, c) for t, c in zip(bars["t"], bars["c"], strict=True) if c]
    if not points or points[0][0] > points[-1][0] - (days - 7) * DAY:
        return None
    start = [c for t, c in points if t <= points[-1][0] - days * DAY]
    return points[-1][1] / (start[-1] if start else points[0][1]) - 1


class Company:
    def __init__(self, svc: DataService):
        self.svc = svc

    async def fx(self, frm: str, to: str) -> float:
        """How much one unit of `frm` is worth in `to`, now."""
        if frm == to:
            return 1.0
        pair = f"{frm}{to}=X"
        q = (await self.svc.quotes([pair])).get(pair) or {}
        price = (q.get("data") or {}).get("price")
        if not price:
            raise DataError("unavailable", f"NO {frm} TO {to} RATE", q.get("error"))
        freshness.note(q)
        return price

    async def facts(self, symbol: str) -> dict:
        """Everything the tools need about one company. A source that fails leaves its lines empty and is named in `missing`."""
        async def accounts():
            d, rows, notes = await self.svc.fund.rows(symbol)
            return d, rows, notes

        got = await asyncio.gather(self.svc.profile(symbol), self.svc.quotes([symbol]), self.svc.history(symbol, "2Y", "1d"), accounts(), return_exceptions=True)
        missing = []
        for label, g in zip(("COMPANY DATA", "PRICE", "PRICE HISTORY", "ACCOUNTS"), got, strict=True):
            if isinstance(g, DataError):
                missing.append(f"{symbol} {label}: {redact(str(g))}")
            elif isinstance(g, BaseException):
                raise g
        prof, quotes, hist, acc = (None if isinstance(g, BaseException) else g for g in got)
        for env in (prof, hist):
            freshness.note(env)
        quote = (quotes or {}).get(symbol) or {}
        if quote.get("error"):
            missing.append(f"{symbol} PRICE: {quote['error']}")
        freshness.note(quote)
        p, q = (prof or {}).get("data") or {}, quote.get("data") or {}
        quoted = p.get("currency") or q.get("currency")
        pence = quoted == "GBp"  # London quotes pence; the company's size is given in pounds
        out = {"symbol": symbol, "name": p.get("name") or q.get("name") or symbol, "profile": p, "price": q.get("price"), "quoted": quoted, "currency": "GBP" if pence else quoted,
               "bars": (hist or {}).get("data"), "rows": [], "notes": [], "missing": missing, "ttm": {}, "cap": p.get("market_cap"), "facts": None}
        if acc:
            d, out["rows"], out["notes"] = acc
            out["facts"], out["money"] = d, d.get("currency") or "USD"
            extra = d.get("extra") or {}
            year, quarter = Fin({**d, **d["A"]}, extra.get("A")), Fin({**d, **d["Q"]}, extra.get("Q"))
            for key in ("revenue", "net_income"):
                parts = _flow_parts(year, quarter, lambda f, i, k=key: f.v(k, i))
                if parts[0] is not None:
                    out["ttm"][key] = parts[0] + parts[1] - parts[2]
        return out

    # --- COMP A B: companies side by side -------------------------------------------------------------------
    async def compare(self, symbols: list[str]) -> dict:
        names = list(dict.fromkeys(resolve(s) for s in symbols if s.strip()))
        if not 2 <= len(names) <= MAX_COMPARE:
            raise DataError("bad_request", f"GIVE 2 TO {MAX_COMPARE} COMPANIES, LIKE: TCS.NS COMP INFY.NS")
        with freshness.collect() as notes:
            all_ = await asyncio.gather(*(self.facts(s) for s in names))
            if all(not f["profile"] and not f["bars"] and not f["rows"] for f in all_):
                raise DataError("not_found", "NO DATA FOR THESE COMPANIES", "; ".join(m for f in all_ for m in f["missing"])[:300])
            common = next((f["currency"] for f in all_ if f["currency"]), None)
            missing = [m for f in all_ for m in f["missing"]]
            values = []
            for f in all_:
                try:
                    cap_rate = await self.fx(f["currency"], common) if f["currency"] else None
                    money_rate = await self.fx(f["money"], common) if f["rows"] else None
                    own = await self.fx(f["money"], f["currency"]) if f["rows"] and f["currency"] else None  # accounts -> the share's currency, for P/E
                except DataError as e:
                    missing.append(f"{f['symbol']}: {e}")
                    cap_rate = money_rate = own = None
                values.append(self._figures(f, cap_rate, money_rate, own))
        keys = [f"c{i}" for i in range(len(all_))]

        def line(title: str, key: str, kind: str, means: str = "", level: bool = True) -> dict:
            return {"what": title, "_kind": kind, "_level": level, "means": means, **{k: v.get(key) for k, v in zip(keys, values, strict=True)}}

        amount, unit = ("crore", "Rs crore") if common == "INR" else ("money", common)
        columns = [col("what", "", width=26), *(col(k, short_name(f["name"]).upper()[:26], "num", 14) for k, f in zip(keys, all_, strict=True)), col("means", "WHAT IT MEANS", width=60)]

        def group(title: str) -> dict:
            return {"what": title, "_kind": "text", "means": " ", **dict.fromkeys(keys, " ")}  # a blank, not a dash: a title has no figure to miss

        rows = [
            {"what": "TICKER", "_kind": "text", "means": " ", **{k: f["symbol"] for k, f in zip(keys, all_, strict=True)}},
            {"what": "SHARE PRICE", "_kind": "text", "means": "each in its own currency",
             **{k: f"{f['price']:,.2f} {f['quoted'] or ''}".strip() if f["price"] else None for k, f in zip(keys, all_, strict=True)}},
            group("SIZE"),
            line(f"  Company value, {unit}", "cap", amount, "what all its shares cost together"),
            line(f"  Sales last year, {unit}", "revenue", amount, "everything it sold"),
            line(f"  Profit last year, {unit}", "profit", amount, "what was left after all costs and tax"),
            group("HOW EXPENSIVE"),
            line("  P/E", "pe", "num", "price for 1 of yearly profit: lower is cheaper"),
            line("  P/E on next year's profit", "forward_pe", "num", "the same with the profit analysts expect"),
            line("  Price to sales", "ps", "num", "price for 1 of yearly sales"),
            line("  Price to book", "pb", "num", "price for 1 of the owners' money in the company"),
            line("  Dividend yield", "dividend", "pct", "cash paid to owners in a year, as a share of the price"),
            group("HOW GOOD THE BUSINESS IS"),
            line("  Sales growth, 1 year", "growth1", "pct", "how much more it sold than the year before", False),
            line("  Sales growth a year, 3 years", "growth3", "pct", "the average speed over three years", False),
            line("  Operating margin", "om", "pct", "of 100 of sales, what is left after running costs"),
            line("  Profit margin", "nm", "pct", "of 100 of sales, what is left at the end"),
            line("  Return on equity", "roe", "pct", "yearly profit for 100 of the owners' money"),
            line("  Debt to equity", "de", "num", "borrowed money for 1 of the owners' money: lower is safer"),
            line("  Free cash flow margin", "fcfm", "pct", "of 100 of sales, the cash left after investments"),
            group("SHARE PRICE CHANGE"),
            line("  1 month", "r30", "pct", " ", False), line("  6 months", "r182", "pct", " ", False), line("  1 year", "r365", "pct", " ", False),
            line("  Below its 1 year high", "off_high", "pct", "how far the price is under its highest close of the year", False)]
        sections = [section("compare", "SIDE BY SIDE", columns, rows)]
        years = [f"{f['symbol']}: YEAR TO {f['rows'][-1]['end']}" for f in all_ if f["rows"]]
        remarks = [f"AMOUNTS ARE IN {common} AT TODAY'S EXCHANGE RATE" if len({f["currency"] for f in all_} | {f.get("money") or common for f in all_}) > 1 else None,
                   f"LAST YEAR = {', '.join(years)}" if years else None, "P/E AND PRICE TO SALES USE THE LAST 12 MONTHS", *(f"MISSING: {m}" for m in missing)]
        d = payload(names[0], " vs ".join(f["name"] for f in all_), [], sections, [r for r in remarks if r], " + ".join(sorted({"yahoo", *("sec" for f in all_ if (f["facts"] or {}).get("cik"))})))
        return freshness.stamp(envelope({"data": d, "source": d["source"]}, time.time(), stale=False), notes)

    @staticmethod
    def _figures(f: dict, cap_rate: float | None, money_rate: float | None, own: float | None) -> dict:
        p, bars = f["profile"], f["bars"]
        out: dict = {"forward_pe": p.get("forward_pe"), "dividend": p.get("dividend_yield"), "cap": f["cap"] * cap_rate if f["cap"] and cap_rate else None}
        if bars:
            closes = [c for t, c in zip(bars["t"], bars["c"], strict=True) if c and t >= bars["t"][-1] - 365 * DAY]
            out |= {f"r{n}": _return(bars, n) for n in (30, 182, 365)}
            out["off_high"] = closes[-1] / max(closes) - 1 if closes else None
        if f["rows"]:
            r = f["rows"][-1]
            ratio = {k: mt.FUNDAMENTAL[code][2](r) for k, code in (("om", "OM"), ("nm", "NM"), ("roe", "ROE"))}
            prev, old = f["rows"][-2] if len(f["rows"]) > 1 else {}, f["rows"][-4] if len(f["rows"]) > 3 else {}
            grow = _ratio(r.get("revenue"), old.get("revenue"))
            # Debt that the accounts do not name is unknown, never zero.
            debt = None if r.get("long_term_debt") is None and r.get("current_debt") is None else (r.get("long_term_debt") or 0) + (r.get("current_debt") or 0)
            cap = f["cap"] / own if f["cap"] and own else None  # the company's value in the currency of its accounts
            earned = f["ttm"].get("net_income")
            out |= {**ratio, "revenue": r["revenue"] * money_rate if r.get("revenue") is not None and money_rate else None,
                    "profit": r["net_income"] * money_rate if r.get("net_income") is not None and money_rate else None,
                    "growth1": g - 1 if (g := _ratio(r.get("revenue"), prev.get("revenue"))) is not None else None,
                    "growth3": grow ** (1 / 3) - 1 if grow and grow > 0 else None, "de": _ratio(debt, r.get("equity")), "fcfm": _ratio(r.get("fcf"), r.get("revenue")),
                    "pe": _ratio(cap, earned) if earned and earned > 0 else None, "ps": _ratio(cap, f["ttm"].get("revenue")), "pb": _ratio(cap, r.get("equity"))}
        return out

    # --- MODEL: the three year forecast ------------------------------------------------------------------------
    async def _model(self, raw: str, given: dict[str, str | None]) -> tuple:
        symbol = resolve(raw)
        f = await self.facts(symbol)
        rows = [r for r in f["rows"] if (r.get("revenue") or 0) > 0 and r.get("net_income") is not None]
        if not rows or not f["price"] or not f["cap"] or not f["currency"]:
            raise DataError("not_found", f"NO FORECAST FOR {symbol}: IT NEEDS YEARLY ACCOUNTS, A PRICE AND A COMPANY VALUE", "; ".join(f["missing"])[:300] or None)
        rate = await self.fx(f["money"], f["currency"])
        if rate != 1.0:  # accounts in the share's currency; one rate for every year keeps growth and margins as reported
            rows = [{k: v * rate if isinstance(v, float) and k not in ("shares_diluted", "shares_out") else v for k, v in r.items()} for r in rows]
            f["notes"] = [f"ACCOUNTS CONVERTED FROM {f['money']} TO {f['currency']} AT TODAY'S RATE, {rate:,.4g}", *f["notes"]]
        price = f["price"] / (100 if f["quoted"] == "GBp" else 1)
        shares = f["cap"] / price  # also right for a foreign share certificate that stands for several shares
        earned = f["ttm"].get("net_income")
        pe_now = f["cap"] / (earned * rate) if earned and earned > 0 else None
        past = []
        try:
            t, c, _ = await self.svc.fund.bars(symbol, "5Y")
            past = [v for _, v in mt.valuation_series(f["rows"], "PE", t, c) if v] if rate == 1.0 else []
        except DataError as e:
            f["notes"].append(f"NO PRICE HISTORY FOR ITS PAST P/E: {redact(str(e))}")
        if given.get("g") is None:
            f["notes"] = [*md.jumps(rows), *f["notes"]]
        a = md.assumptions(rows, pe_now, past, given)
        return symbol, f["name"], f["currency"], rows, a, md.project(rows[-1], shares, a, price, self.svc.today()), price, shares, f

    async def model(self, raw: str, given: dict[str, str | None]) -> dict:
        with freshness.collect() as notes:
            symbol, name, cur, rows, a, p, price, shares, f = await self._model(raw, given)
        d = md.table(symbol, name, cur, rows, a, p, price, shares, f["notes"], "yahoo" if yahoo_statements.covers(symbol) else "sec + yahoo")
        return freshness.stamp(envelope({"data": d, "source": d["source"]}, time.time(), stale=False), notes)

    async def model_file(self, raw: str, given: dict[str, str | None]) -> tuple[str, bytes]:
        symbol, name, cur, rows, a, p, price, shares, f = await self._model(raw, given)
        return symbol, await asyncio.to_thread(md.workbook, symbol, name, cur, rows[-6:], a, p, price, shares, f["notes"])

    # --- DES PDF ----------------------------------------------------------------------------------------------------
    async def report(self, raw: str) -> tuple[str, bytes]:
        from . import report as rp

        symbol = resolve(raw)
        india = yahoo_statements.covers(symbol)

        async def safe(label: str, call):
            """An optional chapter: when its source fails the report says so instead of leaving the chapter out in silence."""
            try:
                return await call
            except DataError as e:
                return DataError(e.kind, f"{label}: {redact(str(e))}")

        with freshness.collect() as notes:
            f, news, owners, risk = await asyncio.gather(
                self.facts(symbol), safe("NEWS", self.svc.news(symbol=symbol, limit=8)),
                safe("OWNERS", self.svc.india.run("holders", symbol, None, None) if india else self.svc.holders(symbol)),
                safe("WARNINGS", self.svc.india.run("risk", symbol, None, None)) if india else asyncio.sleep(0, None))
            if not f["price"] and not f["profile"] and not f["rows"]:
                raise DataError("not_found", f"NO DATA FOR {symbol}", "; ".join(f["missing"])[:300])
            own = await self.fx(f["money"], f["currency"]) if f["rows"] and f["currency"] else None
        figures = self._figures(f, 1.0, 1.0, own)
        stale = freshness.summarize(notes) or {}
        return symbol, await asyncio.to_thread(rp.build, f, figures, news, owners, risk, stale, datetime.now(UTC))
