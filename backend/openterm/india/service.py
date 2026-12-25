"""Indian market screens on top of DataService: which NSE report each screen needs, how long it is kept, and the table it becomes.

Every method answers the usual envelope. Titles and column names are written for somebody who has never used a market terminal.
Reports that NSE publishes once a day (delivery, futures and options positions, FII/DII cash) are kept in the `kv` table, one row per day,
because NSE shows only the latest one for some of them: the history is what OpenTerm has collected.
"""

from __future__ import annotations

import asyncio
import zlib
from datetime import date, timedelta
from typing import TYPE_CHECKING, Any, ClassVar

import msgpack

from .. import freshness
from ..errors import DataError
from ..providers.base import ProviderError
from ..providers.nse_site import OFF
from ..providers.tradingview import PERIODS
from ..research.table import col, head, payload, section
from ..router import AllFailed
from ..symbols import resolve
from ..world.india import nse_symbol
from . import parse

if TYPE_CHECKING:
    from ..service import DataService

KEEP_DAYS = 120  # day files older than this are deleted: about 80 KB a day
HISTORY = 20  # trading days the delivery screen shows
NEW_FILES = 8  # day files one request may fetch (one a second): the screen fills up over a few openings instead of making you wait
QUARTERS = 5


def crore(v: float | None) -> str:
    """Rupees as Indian readers write them: 1 crore = 10 million."""
    return "-" if v is None else f"Rs {v / 1e7:,.0f} cr"


def signed_crore(v: float | None) -> str:
    return "-" if v is None else f"{'+' if v >= 0 else '-'}{crore(abs(v))}"


def pct(v: float | None) -> str:
    return "-" if v is None else f"{v * 100:.1f}%"


class India:
    TTL: ClassVar[dict[str, float]] = {"movers": 60.0, "sectors": 600.0, "boards": 120.0, "file": 1800.0, "page": 900.0, "slow": 21600.0, "chainlists": 7200.0}
    FUNCTIONS: ClassVar[tuple[str, ...]] = ("movers", "deals", "flows", "delivery", "filings", "holders", "insiders", "events", "risk", "sectors", "futures")
    NEEDS_SYMBOL: ClassVar[tuple[str, ...]] = ("delivery", "filings", "holders", "insiders", "risk")

    def __init__(self, svc: DataService, db: Any):
        self.svc = svc
        self.db = db

    @property
    def nse(self) -> Any:
        return self.svc.router.providers["nse_site"]

    def apply_settings(self, settings: dict | None) -> None:
        self.nse.pages_on = self.nse.fixture or bool((settings or {}).get("nse"))

    async def run(self, fn: str, symbol: str | None = None, market: str | None = None, q: str | None = None) -> dict:
        if fn not in self.FUNCTIONS:
            raise DataError("not_found", f"NO INDIA SCREEN {fn.upper()[:20]}")
        if fn in self.NEEDS_SYMBOL:
            return await getattr(self, fn)(self._company(symbol), **({"q": q} if fn == "filings" else {}))
        if fn == "sectors":
            return await self.sectors((market or "IN").upper())
        if fn in ("deals", "events"):
            return await getattr(self, fn)(q)
        return await getattr(self, fn)()

    @staticmethod
    def _company(raw: str | None) -> str:
        symbol = resolve(raw or "")
        if nse_symbol(symbol) is None:
            raise DataError("bad_request", "NSE COMPANY NEEDED, FOR EXAMPLE RELIANCE.NS")
        return symbol

    async def _call(self, capability: str, call: Any) -> Any:
        out, _ = await self.svc.router.call(capability, call)
        return out

    async def _cached(self, key: str, ttl: str, build: Any) -> dict:
        async def fetch() -> dict:
            data, source = await build()
            return {"data": data, "source": source, "fallback_from": []}

        return await self.svc.swr(f"in:{key}", self.TTL[ttl], fetch)

    async def _page(self, key: str, ttl: str, path: str, read: Any, **params: Any) -> Any:
        """One website page, parsed and cached (the parsed rows, not NSE's text). OFF is checked first, so switching the setting off hides
        cached pages too, and an "off" answer is never cached as an error."""
        if not self.nse.pages_on:
            raise DataError("unavailable", OFF)

        async def build() -> tuple[Any, str]:
            return read(await self._call("nse_pages", lambda p: p.page(path, **params))), "nse_site"

        env = await self._cached(f"p:{key}", ttl, build)
        freshness.note(env)
        return env["data"]

    # --- one file per trading day, kept in the database --------------------------------------------------------------------------------
    async def _load(self, kind: str, day: date) -> Any:
        async with self.db.execute("SELECT value FROM kv WHERE key = ?", (f"nse:{kind}:{day.isoformat()}",)) as cur:
            row = await cur.fetchone()
        return None if row is None else msgpack.unpackb(zlib.decompress(row[0]))

    async def _save(self, kind: str, day: date, value: Any) -> None:
        blob = zlib.compress(msgpack.packb(value))
        await self.db.execute("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                              (f"nse:{kind}:{day.isoformat()}", blob))
        if kind != "flow":  # flows are a few bytes a day and NSE does not offer them again: they are kept for good
            old = (self.nse.now().date() - timedelta(days=KEEP_DAYS)).isoformat()
            await self.db.execute("DELETE FROM kv WHERE key >= ? AND key < ?", (f"nse:{kind}:", f"nse:{kind}:{old}"))
        await self.db.commit()

    async def _days(self, kind: str, want: int, fetch: Any, read: Any, budget: int = NEW_FILES) -> tuple[list[tuple[date, Any]], bool]:
        """The newest `want` trading days of a daily file, newest first, and whether more could still be fetched.
        A weekday without a file is a holiday, or today before NSE has published: a holiday is remembered, today is asked again."""
        out: list[tuple[date, Any]] = []
        day, today = self.nse.now().date(), self.nse.now().date()
        for _ in range(want * 2 + 10):
            if len(out) == want:
                return out, False
            if day.weekday() < 5:
                value = await self._load(kind, day)
                if value is None:
                    if budget == 0:
                        return out, True
                    budget -= 1
                    try:
                        value = read(await self._call("nse_files", lambda p, d=day: fetch(p, d)))
                    except AllFailed as e:
                        if e.kind != "not_found":
                            if out:
                                return out, True  # show the days we have; the next opening asks for the rest
                            raise
                        value = {"holiday": True}
                    if "holiday" not in value or (today - day).days > 3:
                        await self._save(kind, day, value)
                if "holiday" not in value:
                    out.append((day, value))
            day -= timedelta(days=1)
        return out, False

    async def _delivery_days(self, want: int) -> tuple[list[tuple[date, Any]], bool]:
        def read(text: str) -> dict:
            when, rows = parse.delivery(text)
            return {"d": when.isoformat(), "rows": rows}

        return await self._days("dlv", want, lambda p, d: p.delivery_file(d), read)

    # --- MOV IN -------------------------------------------------------------------------------------------------------------------------
    async def movers(self) -> dict:
        async def build() -> tuple[dict, str]:
            m = await self._call("movers_in", lambda p: p.movers_india())
            data, note = m.model_dump(), None
            try:
                (day, latest), = (await self._delivery_days(1))[0]
                note = f"DELIVERY % IS FROM {day:%d %b %Y}, THE LAST DAY NSE HAS PUBLISHED"
                for rows in data["tables"].values():
                    for r in rows:
                        found = latest["rows"].get(nse_symbol(r["symbol"]))
                        r["delivery"] = found[4] if found else None
            except (AllFailed, ValueError) as e:  # the movers themselves are fine: the column stays empty and the note says why
                note = f"DELIVERY % UNAVAILABLE: {str(e)[:80]}"
            data.update(market="IN", currency="INR", note=note)
            return data, data["source"]

        return await self._cached("movers", "movers", build)

    async def delivery(self, symbol: str) -> dict:
        name = nse_symbol(symbol)

        async def build() -> tuple[dict, str]:
            days, more = await self._delivery_days(HISTORY)
            rows = [{"date": d.isoformat(), "close": r[0], "chg": r[1], "volume": r[2], "delivered": r[3], "share": r[4], "value": r[5]}
                    for d, v in days if (r := v["rows"].get(name))]
            if not rows:
                raise DataError("not_found", f"NO NSE DELIVERY FIGURES FOR {symbol}")
            known = [r["share"] for r in rows if r["share"] is not None]
            avg = sum(known) / len(known) if known else None
            notes = [("Delivery % is the share of a day's trades where the buyer kept the shares instead of selling them the same day. "
                     "A price move with high delivery is more likely to be real buying or selling than day trading.")]
            if more:
                notes.append(f"{len(rows)} trading days collected so far. Older days are added each time you open this screen.")
            if not known:
                notes.append("NSE prints no delivery figure for shares in the BE (trade for trade) series: every trade there is delivered.")
            points = [[i, r["share"] * 100 if r["share"] is not None else None] for i, r in enumerate(reversed(rows))]
            charts = [{"id": "dlv", "title": "DELIVERY %", "xlabel": "TRADING DAY, OLDEST FIRST", "ylabel": "%", "series": [{"name": "DELIVERY %", "points": points}]}]
            return payload(symbol, f"{name}: shares actually delivered", [
                head("LATEST", pct(rows[0]["share"]), rows[0]["share"]), head(f"AVERAGE OF {len(known)} DAYS", pct(avg), avg)], [
                section("days", "BY DAY", [col("date", "DATE", "date"), col("close", "CLOSE", "price"), col("chg", "CHANGE", "pct"), col("volume", "SHARES TRADED", "int"),
                                           col("delivered", "SHARES DELIVERED", "int"), col("share", "DELIVERY %", "pct"), col("value", "VALUE TRADED (RS CR)", "crore")], rows)],
                notes, "nse_site", charts=charts if len(known) > 2 else None), "nse_site"

        return await self._cached(f"dlv:{name}", "file", build)

    # --- DEALS --------------------------------------------------------------------------------------------------------------------------
    async def deals(self, q: str | None = None) -> dict:
        async def build() -> tuple[dict, str]:
            bulk, block = await asyncio.gather(*(self._call("nse_files", lambda p, f=f: p.file(f"content/equities/{f}.csv")) for f in ("bulk", "block")))
            return {"bulk": parse.deals(bulk), "block": parse.deals(block)}, "nse_site"

        env = await self._cached("deals", "file", build)
        want = (q or "").strip().upper().removesuffix(".NS")
        both = {k: [r for r in rows if not want or want in f"{r['symbol']} {r['name']} {r['client']}".upper()] for k, rows in env["data"].items()}
        cols = [col("symbol", "STOCK"), col("name", "COMPANY", width=26), col("client", "WHO", width=42), col("side", "BOUGHT / SOLD"), col("qty", "SHARES", "int"),
                col("price", "PRICE", "price"), col("value", "VALUE (RS CR)", "crore"), col("date", "DATE", "date")]
        for rows in both.values():
            rows.sort(key=lambda r: -(r["value"] or 0))
        dates = sorted({r["date"] for rows in env["data"].values() for r in rows})
        data = payload(None, "Large trades at NSE" + (f" matching {want}" if want else ""), [
            head("DAY", dates[-1] if dates else None), head("BULK DEALS", str(len(both["bulk"]))), head("BLOCK DEALS", str(len(both["block"])))], [
            section("bulk", "BULK DEALS", cols, both["bulk"], "One investor traded more than 0.5% of a company's shares in a day."),
            section("block", "BLOCK DEALS", cols, both["block"], "One large trade agreed between two parties in a special window.")],
            ["Amounts are in rupees. Enter opens the company. Type DEALS and a name to search, for example DEALS RELIANCE or DEALS VANGUARD."], "nse_site")
        return {**env, "data": data}

    # --- FLOWS --------------------------------------------------------------------------------------------------------------------------
    async def flows(self) -> dict:
        async def build() -> tuple[dict, str]:
            off = None
            try:
                today = await self._page("fiidii", "page", "fiidiiTradeReact", parse.flows)
                await self._save("flow", date.fromisoformat(today["date"]), today)
            except DataError as e:
                off = str(e)
            async with self.db.execute("SELECT value FROM kv WHERE key >= 'nse:flow:' AND key < 'nse:flow:~' ORDER BY key DESC LIMIT 250") as cur:
                cash = [msgpack.unpackb(zlib.decompress(v)) async for (v,) in cur]
            oi, _ = await self._days("oi", 2, lambda p, d: p.participant_file(d), lambda t: {"rows": parse.participants(t)[1]})
            if not cash and not oi:
                raise DataError("unavailable", off or "NSE SENT NO FLOWS")
            rows = [{"date": c["date"], "fii": c["fii"]["net"], "dii": c["dii"]["net"], "fii_buy": c["fii"]["buy"], "fii_sell": c["fii"]["sell"],
                     "dii_buy": c["dii"]["buy"], "dii_sell": c["dii"]["sell"]} for c in cash]
            before = {r["who"]: r for r in oi[1][1]["rows"]} if len(oi) > 1 else {}
            pos = [{**r, "chg": parse._minus(r["fut_net"], before.get(r["who"], {}).get("fut_net"))} for r in oi[0][1]["rows"]] if oi else []
            heads = [head("DAY", rows[0]["date"]), head("FOREIGN FUNDS (FII)", signed_crore(rows[0]["fii"]), rows[0]["fii"]),
                     head("INDIAN FUNDS (DII)", signed_crore(rows[0]["dii"]), rows[0]["dii"])] if rows else []
            cash_note = off or ("Shares bought minus shares sold, in rupees. NSE shows only the latest day, so this history grows from the first day you opened this "
                                "screen, and a day you do not open it is missing.")
            return payload(None, "Who is buying Indian shares", heads, [
                section("cash", "SHARES, BY DAY", [col("date", "DATE", "date"), col("fii", "FOREIGN NET (RS CR)", "crore"), col("dii", "INDIAN FUNDS NET (RS CR)", "crore"), col("fii_buy", "FOREIGN BOUGHT (RS CR)", "crore"),
                                                   col("fii_sell", "FOREIGN SOLD (RS CR)", "crore"), col("dii_buy", "INDIAN BOUGHT (RS CR)", "crore"), col("dii_sell", "INDIAN SOLD (RS CR)", "crore")], rows, cash_note),
                section("positions", "FUTURES AND OPTIONS HELD", [
                    col("who", "WHO", width=22), col("fut_net", "INDEX FUTURES NET", "int"), col("chg", "CHANGE IN A DAY", "int"), col("long_share", "BETTING ON A RISE", "pct"),
                    col("call_net", "CALLS NET", "int"), col("put_net", "PUTS NET", "int"), col("stock_net", "STOCK FUTURES NET", "int")], pos,
                    f"Open contracts at the end of {oi[0][0]:%d %b %Y}: bought minus sold. Above 50% in BETTING ON A RISE means more index futures bought than sold." if oi else None)],
                ["FII = foreign institutions. DII = Indian mutual funds, insurers and banks."], "nse_site"), "nse_site"

        return await self._cached("flows" + ("" if self.nse.pages_on else ":off"), "page", build)

    # --- the Indian side of FIL, HDS, OWN and ERN ------------------------------------------------------------------------------------------
    async def filings(self, symbol: str, q: str | None = None) -> dict:
        name, today = nse_symbol(symbol), self.nse.now().date()

        async def build() -> tuple[list, str]:
            return await self._page(f"ann:{name}", "page", "corporate-announcements", parse.announcements, index="equities", symbol=name,
                                    from_date=f"{today - timedelta(days=180):%d-%m-%Y}", to_date=f"{today:%d-%m-%Y}"), "nse_site"

        rows = await self._gated(f"fil:{name}", "page", build)
        words = (q or "").upper().split()
        shown = [r for r in rows["data"] if all(w in f"{r['kind']} {r['text']}".upper() for w in words)]
        data = payload(symbol, f"{name}: announcements to the stock exchange", [
            head("LAST 6 MONTHS", str(len(rows["data"]))), *([head(f"MATCHING {' '.join(words)}", str(len(shown)))] if words else [])], [
            section("all", "ANNOUNCEMENTS", [col("date", "WHEN (INDIA TIME)", width=17), col("kind", "ABOUT", width=34), col("text", "WHAT IT SAYS", width=110)], shown)],
            [f"Enter opens the document. To search, add a word: {name}.NS FIL DIVIDEND."], "nse_site")
        return {**rows, "data": data}

    async def transcripts(self, symbol: str) -> list[dict]:
        """The call transcripts a company filed in the last six months, newest first: {date, kind, text, url}."""
        env = await self.filings(symbol)
        return [r for r in env["data"]["sections"][0]["rows"] if r["url"] and "transcript" in f"{r['kind']} {r['text']}".lower()]

    async def announcement_pdf(self, url: str) -> bytes:
        try:
            return await self._call("nse_pages", lambda p: p.announcement_pdf(url))
        except AllFailed as e:
            raise DataError(e.kind, "NSE DID NOT SEND THE DOCUMENT", "; ".join(f"{n}: {err}" for n, err in e.errors)) from e

    async def _gated(self, key: str, ttl: str, build: Any) -> dict:
        """A screen made only of website pages. The switch is checked before the cache, so switching it off takes effect at once."""
        if not self.nse.pages_on:
            raise DataError("unavailable", OFF)
        return await self._cached(key, ttl, build)

    async def quarters(self, symbol: str) -> list[dict]:
        """Shareholding of the last quarters, newest first: {date, promoters, foreign, domestic, funds, insurance, government, public, holders}."""
        name = nse_symbol(symbol)
        index = (await self._page(f"shp:{name}", "slow", "corporate-share-holdings-master", parse.shareholding_index, index="equities", symbol=name))[:QUARTERS]
        if not index:
            raise DataError("not_found", f"NSE HAS NO SHAREHOLDING FOR {symbol}")

        async def one(row: dict) -> dict:
            async def build() -> tuple[dict, str]:
                return parse.shareholding(await self._call("nse_files", lambda p: p.shareholding_file(row["xbrl"]))), "nse_site"

            try:  # a filed quarter never changes, so its file is read once and kept
                env = await self.svc.swr(f"in:shpfile:{row['xbrl']}", 90 * 86400.0, lambda: self._envelope(build))
                return {**row, **{k: v for k, v in env["data"].items() if v is not None}}  # the file leaves out an empty group; the index says it is 0
            except DataError:  # the split is missing for this quarter: its totals from the index still stand
                return {**row, "holders": []}

        return list(await asyncio.gather(*(one(r) for r in index)))

    @staticmethod
    async def _envelope(build: Any) -> dict:
        data, source = await build()
        return {"data": data, "source": source, "fallback_from": []}

    async def holders(self, symbol: str) -> dict:
        name = nse_symbol(symbol)

        async def build() -> tuple[dict, str]:
            qs = await self.quarters(symbol)
            now, old = qs[0], qs[-1] if len(qs) > 1 else {}
            groups = (("promoters", "PROMOTERS (FOUNDERS AND THEIR FAMILY OR PARENT COMPANY)"), ("foreign", "FOREIGN FUNDS (FII)"), ("domestic", "INDIAN FUNDS, INSURERS AND BANKS (DII)"),
                      ("funds", "   OF WHICH MUTUAL FUNDS"), ("insurance", "   OF WHICH INSURERS"), ("government", "GOVERNMENT"), ("public", "PEOPLE AND OTHER COMPANIES"))
            labels = [f"{date.fromisoformat(q['date']):%b %Y}" for q in qs]
            rows = [{"who": label, "chg": parse._minus(now.get(k), old.get(k)), **{f"q{i}": q.get(k) for i, q in enumerate(qs)}} for k, label in groups]
            if all(q.get("foreign") is None for q in qs):  # no split at all: the index still gives everything that is not the promoters'
                rows = [rows[0], {"who": "EVERYBODY ELSE", **{f"q{i}": q.get("public") for i, q in enumerate(qs)}}]
            past = {h["name"]: h["pct"] for h in qs[1]["holders"]} if len(qs) > 1 else {}
            big = [{**h, "owns": h["pct"], "chg": h["pct"] - past[h["name"]] if h["name"] in past else None} for h in now["holders"]]
            return payload(symbol, f"{name}: who owns the company", [
                head("PROMOTERS", pct(now.get("promoters")), now.get("promoters")), head("FOREIGN FUNDS", pct(now.get("foreign")), now.get("foreign")),
                head("INDIAN FUNDS", pct(now.get("domestic")), now.get("domestic")), head("AS OF", labels[0])], [
                section("quarters", "BY QUARTER", [col("who", "WHO", width=58), *(col(f"q{i}", lb.upper(), "pct") for i, lb in enumerate(labels)),
                                                   col("chg", f"CHANGE SINCE {labels[-1].upper()}", "pct")], rows),
                section("big", "LARGEST FUNDS", [col("name", "NAME", width=56), col("kind", "TYPE", width=18), col("owns", "OWNS", "pct"), col("chg", "CHANGE IN A QUARTER", "pct")], big,
                        "Funds, insurers and banks that own more than 1% of the company.")],
                ["Percent of all shares, from the company's own quarterly filing with NSE. Changes are in percentage points."], "nse_site"), "nse_site"

        return await self._gated(f"hds:{name}", "slow", build)

    async def insiders(self, symbol: str) -> dict:
        name, today = nse_symbol(symbol), self.nse.now().date()

        async def build() -> tuple[dict, str]:
            rows = await self._page(f"pit:{name}", "page", "corporates-pit", parse.insiders, index="equities", symbol=name,
                                    from_date=f"{today - timedelta(days=365):%d-%m-%Y}", to_date=f"{today:%d-%m-%Y}")
            market = [r for r in rows if r["market"]]
            total = {side: sum(r["value"] or 0 for r in market if r["side"] == side) for side in ("BUY", "SELL")}
            cols = [col("date", "TRADED", "date"), col("name", "WHO", width=34), col("role", "ROLE", width=20), col("side", "BOUGHT / SOLD"), col("qty", "SHARES", "int"),
                    col("price", "PRICE", "price"), col("value", "VALUE (RS CR)", "crore"), col("how", "HOW", width=20), col("after", "OWNS NOW", "pct"), col("filed", "REPORTED", "date")]
            return payload(symbol, f"{name}: shares traded by insiders", [
                head("BOUGHT IN THE MARKET, 1 YEAR", crore(total["BUY"]), total["BUY"]), head("SOLD IN THE MARKET, 1 YEAR", crore(total["SELL"]), total["SELL"])], [
                section("market", "BOUGHT OR SOLD IN THE MARKET", cols, market), section("all", "EVERYTHING REPORTED", cols, rows)],
                [("Insiders are directors, promoters and employees who must report their trades. Free shares given to staff (ESOP), gifts and transfers are only in the second list: "
                 "they say little about what the insider thinks of the price.")], "nse_site"), "nse_site"

        return await self._gated(f"own:{name}", "page", build)

    async def calendar(self) -> list[dict]:
        return await self._page("events", "page", "event-calendar", parse.events)

    async def events(self, q: str | None = None) -> dict:
        async def build() -> tuple[list, str]:
            return await self.calendar(), "nse_site"

        env = await self._gated("ern", "page", build)
        want = (q or "").strip().upper().removesuffix(".NS")
        rows = [r for r in env["data"] if not want or want in f"{r['symbol']} {r['name']}".upper()]
        results = [r for r in rows if "result" in str(r["what"]).lower()]
        cols = [col("date", "DATE", "date"), col("symbol", "STOCK"), col("name", "COMPANY", width=36), col("what", "ABOUT", width=34), col("detail", "DETAILS", width=90)]
        data = payload(None, "Company meetings in India" + (f" matching {want}" if want else ""), [head("RESULTS COMING", str(len(results))), head("ALL MEETINGS", str(len(rows)))], [
            section("results", "RESULTS", cols, results), section("all", "ALL BOARD MEETINGS", cols, rows)],
            ["Dates on which boards meet, as companies told NSE. A company usually announces its date one to four weeks ahead. Enter opens the company."], "nse_site")
        return {**env, "data": data}

    # --- DES: warnings ----------------------------------------------------------------------------------------------------------------------
    async def risk(self, symbol: str) -> dict:
        """{flags: [{level, text}], checked: [...], missing: [...]}. `missing` names every check that could not be made: no flag and no check are
        not the same thing, and the page says which one it is."""
        name = nse_symbol(symbol)

        async def build() -> tuple[dict, str]:
            async def ban() -> list[dict]:
                day, names = parse.ban_list(await self._call("nse_files", lambda p: p.file("content/fo/fo_secban.csv")))
                return [{"level": "warn", "text": f"F&O BAN: no new futures or options positions allowed ({day})"}] if name in names else []

            async def pledged() -> list[dict]:
                p = await self._page(f"pledge:{name}", "slow", "corporate-pledgedata", parse.pledge, index="equities", symbol=name)
                share = (p or {}).get("of_promoters")
                if not share:
                    return []
                return [{"level": "warn" if share >= 0.05 else "info", "text": f"PLEDGED SHARES: promoters used {share * 100:.1f}% of their own shares as security for loans ({p['date']})"}]

            async def watched() -> list[dict]:
                asm, gsm = await asyncio.gather(self._page("asm", "chainlists", "reportASM", lambda b: b, json="true"), self._page("gsm", "chainlists", "reportGSM", lambda b: b, json="true"))
                return [{"level": "warn", "text": f"{t}: price moves or trading looked unusual to the exchange"} for t in parse.watch_lists(asm, gsm).get(name, [])]

            checks = {"F&O BAN": ban, "PLEDGED SHARES": pledged, "NSE WATCH LISTS": watched}
            got = await asyncio.gather(*(c() for c in checks.values()), return_exceptions=True)
            flags, checked, missing = [], [], []
            for label, g in zip(checks, got, strict=True):
                if isinstance(g, (DataError, AllFailed, ProviderError)):
                    missing.append({"check": label, "why": str(g)[:120]})
                elif isinstance(g, BaseException):
                    raise g
                else:
                    checked.append(label)
                    flags += g
            return {"symbol": symbol, "flags": flags, "checked": checked, "missing": missing}, "nse_site"

        return await self._cached(f"risk:{name}:{int(self.nse.pages_on)}", "page", build)

    # --- SECT, WEI FUT, and the Indian economy board ------------------------------------------------------------------------------------------
    async def sectors(self, market: str) -> dict:
        if market not in ("IN", "US"):
            raise DataError("bad_request", "MARKET: IN OR US")

        async def build() -> tuple[dict, str]:
            rows = await self._call("sectors", lambda p: p.sectors(market))
            best, worst = rows[0], rows[-1]
            return payload(None, f"{'Indian' if market == 'IN' else 'US'} sectors: what is rising and falling", [
                head("BEST TODAY", f"{best['sector']} {pct(best['1D'])}"), head("WORST TODAY", f"{worst['sector']} {pct(worst['1D'])}")], [
                section("sectors", "RETURNS", [col("sector", "SECTOR", width=26), *(col(p, {"1D": "TODAY", "YTD": "THIS YEAR"}.get(p, p), "pct") for p in PERIODS),
                                               col("count", "COMPANIES", "int"), col("cap", "TOTAL VALUE (RS)" if market == "IN" else "TOTAL VALUE ($)", "money")], rows)],
                [(f"The 500 largest {'NSE' if market == 'IN' else 'US'} companies, each counted by its size at the start of the period. Dividends are not included. Prices are up to 15 minutes old. "
                 f"Type SECT {'US' if market == 'IN' else 'IN'} for the other market.")], "tradingview"), "tradingview"

        return await self._cached(f"sect:{market}", "sectors", build)

    async def _board(self, name: str) -> dict:
        async def build() -> tuple[list, str]:
            return await self._call("boards", lambda p: p.board(name)), "tradingview"

        return await self._cached(f"board:{name}", "boards", build)

    async def econ(self) -> dict:
        return await self._board("econ_in")

    async def futures(self) -> dict:
        env = await self._board("futures")
        rows = [{**r, "chg_pct": None if r["change_pct"] is None else r["change_pct"] / 100} for r in env["data"]]
        cols = [col("name", "MARKET", width=46), col("last", "PRICE", "price"), col("change", "CHANGE", "price"), col("chg_pct", "CHANGE %", "pct"), col("group", "GROUP", width=12), col("id", "CONTRACT", width=18)]
        shares, bonds = [r for r in rows if r["group"] != "BONDS"], [r for r in rows if r["group"] == "BONDS"]
        up = sum(1 for r in shares if (r["chg_pct"] or 0) > 0)
        return {**env, "data": payload(None, "Futures: where markets may open next", [head("RISING", f"{up} of {len(shares)} share markets")], [
            section("shares", "SHARE MARKETS", cols, shares), section("bonds", "GOVERNMENT BONDS", cols, bonds, "A bond's price falls when interest rates rise.")],
            ["Futures trade for more hours than the shares themselves, so they hint at the next opening. They are not a forecast. Prices are 10 to 15 minutes old."], "tradingview")}
