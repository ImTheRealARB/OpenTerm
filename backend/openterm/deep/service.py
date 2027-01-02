"""FA's deeper views on top of DataService: asks every source at once, picks the deepest one for each table, and says which source each table came from.

Which source fills the detailed tables (one source per table, so a statement always adds up):
- Indian companies: the results each company filed with NSE since 2018 (needs SETTINGS NSE ON), else Yahoo.
- US companies: SEC filings (12 years, 16 quarters), else Yahoo.
- everybody else: Yahoo (about 4 years, 5 quarters).
The 20-year table, the quarter table and the ratio list come from TradingView for every country.

NSE allows one request a second and a large company has about 50 filings, so they are read in the background: the page is drawn from Yahoo at once,
says how many filings are still to come, and asks again. A filed document never changes, so its numbers are kept in the database for good.
"""

from __future__ import annotations

import asyncio
import zlib
from collections.abc import Awaitable
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any, ClassVar

import msgpack

from .. import freshness
from ..errors import DataError
from ..india import parse
from ..router import AllFailed
from ..symbols import resolve
from ..world.india import nse_symbol
from . import records, scan, tables

if TYPE_CHECKING:
    from ..service import DataService

RESULTS = 20  # newest results filings to read, besides every year-end one
HOLDINGS = 40  # newest shareholding filings to read
VERSION = 1  # part of the stored key: raise it when records.from_nse or records.holding reads more lines, so old rows are read again
PENCE = {"GBp": 0.01, "GBX": 0.01, "ZAc": 0.01, "ILA": 0.01}  # shares quoted in a hundredth of the currency the accounts use


class Deep:
    TTL: ClassVar[dict[str, float]] = {"scan": 1800.0, "peers": 1800.0, "accounts": 21600.0}

    def __init__(self, svc: DataService, db: Any):
        self.svc = svc
        self.db = db
        self._reading: dict[str, dict] = {}  # NSE company -> progress of its background read: {done, total, error, running}

    async def accounts(self, raw: str, basis: str = "C") -> dict:
        symbol, basis = resolve(raw), basis.upper()
        if basis not in ("C", "S"):
            raise DataError("bad_request", "BASIS: C (WHOLE GROUP) OR S (THE COMPANY ALONE)")
        asked = scan.tickers(symbol)
        if not asked:
            raise DataError("bad_request", "COMPANY SHARE NEEDED, FOR EXAMPLE AAPL, VOD.L OR RELIANCE.NS")
        with freshness.collect() as notes:
            data = await self._build(symbol, basis)
        return freshness.stamp({"data": data, "source": data["source"]}, notes)

    async def _try(self, name: str, work: Awaitable[Any], failed: list[str]) -> Any:
        """One source. It may be down without taking the page with it, but the page then says so."""
        try:
            return await work
        except (DataError, AllFailed) as e:
            if e.kind != "not_found":
                failed.append(f"{name}: {e}")
            return None

    async def _cached(self, key: str, ttl: str, capability: str, call: Any, source: str) -> Any:
        async def fetch() -> dict:
            out, _ = await self.svc.router.call(capability, call)
            return {"data": out, "source": source, "fallback_from": []}

        return (await self.svc.swr(f"deep:{key}", self.TTL[ttl], fetch))["data"]

    # --- the sources --------------------------------------------------------------------------------------------------------------------------
    async def _scan(self, symbol: str) -> dict | None:
        async def call(p: Any) -> dict | None:
            return scan.read_company(await p.world_scan(scan.company_query(symbol)))

        return await self._cached(f"scan:{symbol}", "scan", "deep_scan", call, "tradingview")

    async def _peers(self, about: dict) -> dict | None:
        exchange, industry = about["ticker"].split(":")[0], about["industry"]
        if not industry:
            return None
        body = await self._cached(f"peers:{exchange}:{industry}", "peers", "deep_scan", lambda p: p.world_scan(scan.peers_query(exchange, industry)), "tradingview")
        return scan.read_peers(body, about["ticker"])

    async def _yahoo(self, symbol: str) -> dict:
        async def call(p: Any) -> dict:
            return records.from_yahoo(await p.series(symbol, records.yahoo_types()))

        return await self._cached(f"yahoo:{symbol}", "accounts", "deep_accounts", call, "yahoo_fa")

    async def _sec(self, symbol: str) -> dict | None:
        """SEC's own accounts. The router may answer from another source when SEC is down: its columns are fewer, so Yahoo is then the better choice."""
        facts = await self.svc.priced_accounts(symbol)
        return records.from_sec(facts) if str(facts.get("source")).startswith("sec") else None

    async def _closes(self, symbol: str) -> dict[str, float]:
        """Share price at the end of each month, in the currency of the accounts (pounds, not pence)."""
        with freshness.collect():  # its own scope: which source the monthly prices came from says nothing about the accounts
            bars = (await self.svc.history(symbol, "MAX", "1mo"))["data"]
        unit = PENCE.get(bars.get("currency") or "", 1.0)
        # The middle of the bar's month: a bar is stamped at the month's first midnight in the exchange's own time zone, which can be the day before in UTC.
        return {f"{datetime.fromtimestamp(t + 86400, UTC):%Y-%m}": c * unit for t, c in zip(bars["t"], bars["c"], strict=False) if c is not None}

    # --- NSE filings ----------------------------------------------------------------------------------------------------------------------------
    async def _stored(self, urls: list[str]) -> dict[str, Any]:
        keys = {self._key(u): u for u in urls}
        out: dict[str, Any] = {}
        if keys:
            marks = ",".join("?" * len(keys))
            async with self.db.execute(f"SELECT key, value FROM kv WHERE key IN ({marks})", tuple(keys)) as cur:
                async for key, value in cur:
                    out[keys[key]] = msgpack.unpackb(zlib.decompress(value))
        return out

    @staticmethod
    def _key(url: str) -> str:
        return f"deep:{VERSION}:{url.rsplit('/', 1)[-1]}"

    async def _nse_lists(self, symbol: str) -> dict[str, Any]:
        """What the company has filed. Small companies (the SME board) are in lists of their own, so an empty answer is asked again there."""
        name, page = nse_symbol(symbol), self.svc.india._page
        new: Any = {}
        board = "equities"
        for board in ("equities", "sme"):
            new = await page(f"deep:new:{board}:{name}", "slow", "integrated-filing-results", lambda b: b, index=board, symbol=name, type="Integrated Filing- Financials", size=100)
            if (new or {}).get("data"):
                break
        old = await page(f"deep:old:{board}:{name}", "slow", "corporates-financial-results", lambda b: b, index=board, symbol=name, period="Half-Yearly" if board == "sme" else "Quarterly")
        held = await page(f"deep:held:{board}:{name}", "slow", "corporate-share-holdings-master", parse.shareholding_index, index=board, symbol=name)
        return {"results": records.nse_list(old, new), "held": held}

    async def _nse_read(self, symbol: str, basis: str, state: dict) -> None:
        """Background: the lists, then every filing that is not in the database yet, newest first."""
        try:
            lists = state["lists"] = await self._nse_lists(symbol)
            jobs = self._wanted(lists, basis)
            have = await self._stored([u for u, _ in jobs])
            state["total"], state["done"] = len(jobs), len(have)
            for url, read in jobs:
                if url in have:
                    continue
                try:
                    text, _ = await self.svc.router.call("nse_files", lambda p, u=url: p.shareholding_file(u))
                    value = read(text)
                except AllFailed as e:
                    if e.kind != "not_found":
                        raise
                    value = {}  # listed but not there: NSE has a few of these, and asking again never helps
                await self.db.execute("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                                      (self._key(url), zlib.compress(msgpack.packb(value))))
                await self.db.commit()
                state["done"] += 1
        except (DataError, AllFailed) as e:
            state["error"] = f"NSE: {e}"
        finally:
            state["running"] = False

    @staticmethod
    def _wanted(lists: dict[str, Any], basis: str) -> list[tuple[str, Any]]:
        results = [r for r in lists["results"] if r["basis"] == basis]
        year_end = {r["end"] for r in results if r["end"][5:7] == "03"}  # Indian companies close their year in March
        jobs = [(r["url"], records.from_nse) for i, r in enumerate(results) if i < RESULTS or r["end"] in year_end]
        return [*jobs, *((h["xbrl"], records.holding) for h in lists["held"][:HOLDINGS] if str(h["xbrl"]).endswith(".xml"))]

    async def _nse(self, symbol: str, basis: str) -> dict:
        """What is known now: {state, lists, A, Q, lender, held}. Starts the background read when something may be missing."""
        key = f"{symbol}:{basis}"
        state = self._reading.get(key)
        if state is None or (not state["running"] and (state["error"] or state["done"] < state["total"] or self._expired(state))):
            lists = (state or {}).get("lists")
            state = self._reading[key] = {"running": True, "done": 0, "total": 0, "error": None, "lists": lists, "at": asyncio.get_running_loop().time()}
            task = asyncio.ensure_future(self._nse_read(symbol, basis, state))
            self.svc._background(task)
            await asyncio.wait([task], timeout=0.4)  # with everything in the database this finishes at once, and the first answer is complete
        out = {"state": state, "A": [], "Q": [], "lender": False, "held": [], "bases": []}
        if state.get("lists"):
            lists = state["lists"]
            have = await self._stored([u for u, _ in self._wanted(lists, basis)])
            periods: dict[tuple[str, int], dict] = {}
            for r in lists["results"]:
                value = have.get(r["url"]) if r["basis"] == basis else None
                for rec in (value or {}).get("periods") or []:
                    periods.setdefault((rec["end"], rec["months"]), rec)
                    out["lender"] |= value["lender"]
            short = 3 if any(m == 3 for _, m in periods) else 6  # small companies report twice a year
            ordered = sorted(periods.items())
            out |= {"A": [r for (_, m), r in ordered if m == 12], "Q": [r for (_, m), r in ordered if m == short], "bases": sorted({r["basis"] for r in lists["results"]}),
                    # a half-year balance sheet sits in the September filing, whatever the length of the period next to it
                    "sheet": next((r for (_, m), r in reversed(ordered) if r.get("total") and m != 12), None),
                    "held": [{"end": h["date"], "promoters": h["promoters"], "public": h["public"], **{k: v for k, v in (have.get(h["xbrl"]) or {}).items() if v is not None}} for h in lists["held"]][::-1]}
        return out

    @staticmethod
    def _expired(state: dict) -> bool:
        return asyncio.get_running_loop().time() - state["at"] > 21600.0  # look for new filings every six hours

    # --- the page -------------------------------------------------------------------------------------------------------------------------------
    async def _build(self, symbol: str, basis: str) -> dict:
        failed: list[str] = []
        indian, american = nse_symbol(symbol) is not None, "." not in symbol
        nse_on = indian and self.svc.india.nse.pages_on
        world, yahoo, sec, closes, nse, held = await asyncio.gather(
            self._try("TRADINGVIEW", self._scan(symbol), failed), self._try("YAHOO ACCOUNTS", self._yahoo(symbol), failed),
            self._try("SEC", self._sec(symbol), failed) if american else _none(), self._try("PRICES", self._closes(symbol), failed),
            self._try("NSE", self._nse(symbol, basis), failed) if nse_on else _none(), self._try("HOLDERS", self.svc.holders(symbol), failed) if not indian else _none())
        world = world or {"about": None, "A": [], "Q": [], "ratios": []}
        closes = closes or {}
        state = (nse or {}).get("state") or {}
        if state.get("error"):
            failed.append(state["error"])
        # The filed results replace Yahoo's once all of them are read: a table that grows a column every second is hard to read.
        filed = nse if nse and not state["running"] and len(nse["A"]) > 1 else None
        detail, source = (filed, "nse_site") if filed else (sec, "sec") if sec and sec["A"] else (yahoo or {"A": [], "Q": [], "currency": None}, "yahoo_fa")
        if basis == "S" and not filed:
            detail = {"A": [], "Q": [], "currency": None}  # Yahoo has the whole group only: showing it under this name would be wrong
        if not detail["A"] and not detail["Q"] and not world["A"] and not state.get("running"):
            if failed:
                raise DataError("unavailable", "; ".join(failed))
            raise DataError("not_found", f"NO ACCOUNTS FOR {symbol}")
        about = world["about"] or {}
        peers = await self._try("PEERS", self._peers(about), failed) if about else None
        years, parts, currency = detail["A"], detail["Q"], "INR" if filed else detail.get("currency")
        industry = f"{about.get('sector')} {about.get('industry')}"
        lender = bool(filed["lender"]) if filed else any(w in industry for w in ("Bank", "Savings", "Finance/Rental/Leasing"))
        half = bool(parts) and parts[-1]["months"] == 6
        money = about.get("fundamental_currency_code")
        adjusted = False
        if currency == money:  # copies, because the lists come from the cache
            years, parts = [dict(r) for r in years], [dict(r) for r in parts]
            adjusted = any([tables.adjust_eps(years, world["A"]), tables.adjust_eps(parts, world["Q"])])
        last = tables.ttm(years, parts)
        # Not for banks and insurers: Yahoo counts their sales in another way.
        if filed and basis == "C" and yahoo and yahoo["currency"] == currency and not lender and years[0].get("op") is not None:
            # A company that listed last year has filed little, but Yahoo has the years from its prospectus: they go in front, marked as Yahoo's.
            years = [*({**r, "src": "yahoo_fa"} for r in yahoo["A"] if r["end"] < years[0]["end"]), *years]
        sheet = detail.get("sheet") or next((r for r in reversed(parts) if r.get("total")), None)
        sheets = [*years, sheet] if sheet and years and sheet["end"] > years[-1]["end"] else years
        ratio_years = tables.ratios(years, source, lender)
        basis_note = None if not filed else "The whole group." if basis == "C" else "The company alone, without its daughter companies."
        eps_note = "Earnings per share are restated for later share splits and bonus issues (from TradingView)." if adjusted else None

        def note(recs: list[dict]) -> str | None:
            return " ".join(x for x in (basis_note, tables.gaps(recs), eps_note) if x) or None

        out = [
            tables.income("parts", "Half-yearly results" if half else "Quarterly results", parts, source, currency, lender, note=note(parts)),
            tables.income("years", "Profit and loss", years, source, currency, lender, last, note(years)), tables.balance(sheets, source, currency, lender), tables.cash(years, source, currency),
            ratio_years, tables.long_view("long", "The long view, by year", world["A"], "tradingview", money, closes),
            tables.long_view("long_parts", "The long view, by quarter", world["Q"], "tradingview", money),
            tables.holdings(nse["held"], "nse_site") if nse else None]
        return {"symbol": symbol, "source": source, "about": {**about, "price_unit": about.get("currency")}, "basis": basis, "bases": nse["bases"] if nse else [], "tables": [t for t in out if t],
                "growth": tables.growth_boxes(world["A"] or years, world["Q"], ratio_years, closes, datetime.now(UTC).date()), "growth_source": "tradingview" if world["A"] else source,
                "ratios": world["ratios"], "peers": peers, "holders": (held or {}).get("data") if held else None,
                "loading": {"done": state["done"], "total": state["total"]} if state.get("running") else None, "nse_off": indian and not nse_on, "failed": failed}


async def _none() -> None:
    return None
