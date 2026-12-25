"""Phase 29 fundamentals service: `GET /api/fund/{fn}` -> the research table payload (research/table.py).

  GF     `<SYM> GF [METRIC] [Q] [VS=MSFT,GOOGL]`  a metric over time from SEC filings (+ daily price for multiples)
  EM     `<SYM> EM`                              earnings matrix: quarters x fiscal years, SEC EPS/revenue + surprises
  DDIS   `<SYM> DDIS`                            debt maturity ladder from the latest 10-K that tags it
  SCORE  `<SYM> SCORE`                           Altman Z / Z'', Piotroski F, Beneish M, Ohlson O, Merton DD
  FRM    `FRM <TAG> [CY2024] [ASOF=date]`        one XBRL concept for every filer (frames API), point in time
  EQSBT  `EQS BT <RULES> UNIV=LIST:A,B [FROM=2021] [VS=SPY]`  monthly screen backtest on frames data
  IBQ    `IBQ [YEAR] [INDUSTRY]`                 sector / industry roll-ups (medians, dispersion)
  REVS   `<SYM> REVS`                            estimate revision score (inputs shown)
  CUST   `<SYM> CUST`                            customer concentration from SEC company facts (often: not in SEC data)
  EQSFUND (no command; the live EQS screener)    SEC formula fields per symbol, with period end and FILED date (EDGAR xbrl.idx)

All maths is in fund/{metrics,scores,frames,estimates}.py (pure, unit-tested). This file only fetches and lays out tables.
"""

from __future__ import annotations

import asyncio
import math
import time
from datetime import UTC, date, datetime
from itertools import pairwise
from statistics import median
from typing import TYPE_CHECKING, Any

from .. import freshness
from ..barfetch import fetch_bars
from ..errors import DataError
from ..options import market as mk
from ..providers import yahoo_statements
from ..providers.base import ProviderError
from ..redact import redact
from ..research.table import col, head, payload, section
from ..service import envelope
from ..symbols import resolve
from . import custconc, custdim, xbrlidx
from . import estimates as es
from . import frames as fr
from . import metrics as mt
from . import scores as sc
from . import sic as sicmod

if TYPE_CHECKING:
    from ..service import DataService

SCORE_LABEL = "FORMULA SCORE, NOT A RATING"
SURVIVORSHIP = "SURVIVORSHIP BIAS: DELISTED COMPANIES MISSING (NO FREE DELISTED PRICES)"
BT_LABEL = "HISTORICAL SIMULATION, NOT A FORECAST"
MAX_PEERS = 4
MAX_UNIVERSE = 60
# SEC frames are asked for side by side, at most this many at once. The SEC adapter's own limiter is 8 requests a second with a burst
# of 8 and gives up after 3 s of queueing, so a screen's 70 frames cannot all be launched together; 4 in flight never queue that long.
FRAMES_PARALLEL = 4
FRAME_TTL = 86400.0  # a calendar year's frame changes only when late filers file
SIC_TTL = 30 * 86400.0  # the SEC rarely changes a filer's SIC code; the whole map is about 450 cached answers
SIC_WORKERS = 4  # concurrent company-browser pages (the provider's own bucket keeps the total under the SEC's 10 requests a second)
EQSFUND_FIELDS = ("MARGIN", "OPMARGIN", "ROE", "GROWTH", "DE")  # order = the columns of the `rows` lists
EQSFUND_MIN_FILERS = 3000  # a calendar year with fewer revenue filers than this is "not filed yet" (about 5,000 file a year)


def _env(data: dict) -> dict:
    return envelope({"data": data, "source": data.get("source")}, time.time(), stale=False)


def _year_x(day: str | float) -> float:
    """Date -> fractional year (2024.5) for the numeric chart axis."""
    d = datetime.fromtimestamp(day, UTC).date() if isinstance(day, (int, float)) else date.fromisoformat(day)
    return round(d.year + (d.timetuple().tm_yday - 1) / 365.25, 4)


def _pct(v: float | None) -> str | None:
    return f"{v * 100:.1f}%" if v is not None else None


def _num(v: float | None, d: int = 2) -> str | None:
    return f"{v:,.{d}f}" if v is not None else None


class Fund:
    def __init__(self, svc: DataService):
        self.svc = svc
        # IBQ BY=SIC: the CIK -> SIC map is built once in the background (about 450 codes, a few minutes; every answer is cached 30 days).
        self._sic_task: asyncio.Task | None = None
        self._sic_map: dict[int, int] | None = None
        self._sic_titles: dict[int, str] = {}
        self._sic_done = 0
        self._sic_total = 0
        self._sic_errors: dict[int, str] = {}
        self._sic_trunc: list[int] = []
        self._frame_gate = asyncio.Semaphore(FRAMES_PARALLEL)  # shared by every screen, so two open at once stay within the limit

    async def run(self, fn: str, **params: Any) -> dict:
        method = getattr(self, f"fn_{fn.lower()}", None)
        if method is None:
            raise DataError("not_found", f"NO FUNDAMENTALS FUNCTION {fn.upper()}")
        # `_env` builds a fresh envelope, but the answer was computed from cached filings, prices and curves: fold in how old they
        # are (oldest as_of, stale if any input was) instead of claiming "fresh, age 0" (audit C-07).
        with freshness.collect() as notes:
            result = await method(**params)
        return freshness.stamp(result, notes)

    # --- shared fetches --------------------------------------------------------------------------
    @property
    def sec(self):
        p = self.svc.router.providers.get("sec")
        if p is None:
            raise DataError("unavailable", "SEC PROVIDER NOT CONFIGURED")
        return p

    async def facts(self, symbol: str) -> dict:
        """The FA company facts (cached with FA), in the currency of the share price: {A, Q, extra, name, cik, source}."""
        return await self.svc.priced_accounts(symbol)

    async def rows(self, symbol: str, mode: str = "A") -> tuple[dict, list[dict], list[str]]:
        """(facts, per-period rows oldest first on today's share basis, notes naming any split inferred)."""
        d = await self.facts(symbol)
        rows, splits = mt.split_adjust(mt.rows_of(d[mode], (d.get("extra") or {}).get(mode)))
        return d, rows, [*(d.get("price_notes") or []), *splits]

    async def bars(self, symbol: str, range_: str = "10Y") -> tuple[list[float], list[float], str]:
        env = await self.svc.history(symbol, range_, "1d")
        data = env["data"]
        return list(data["t"]), list(data["c"]), env.get("source") or data.get("source") or "?"

    async def frame(self, tag: str, unit: str, period: str) -> dict[int, dict]:
        async def fetch() -> dict:
            try:
                # The gate sits inside `fetch`, so it also covers the background refreshes of day-old frames, and cached answers skip it.
                async with self._frame_gate:
                    body = await self.sec.frame(tag, unit, period)
            except ProviderError as e:
                if e.kind in ("not_found",) or str(e).startswith("404"):
                    return {"data": {"rows": {}}, "fallback_from": []}  # SEC has no frame yet (a future year)
                raise DataError("unavailable" if e.kind != "bad_request" else "bad_request", str(e)) from e
            return {"data": {"rows": {str(k): v for k, v in fr.parse_frame(body).items()}}, "fallback_from": []}

        env = await self.svc.swr(f"frame:{tag}:{unit}:{period}", FRAME_TTL, fetch)
        return {int(k): v for k, v in env["data"]["rows"].items()}

    async def concept_year(self, concept: str, year: int) -> dict[int, dict]:
        """One screen concept for every filer in one calendar year (first tag found per filer wins)."""
        # gather keeps the tag order, which matters: merge_concept takes the first tag found for each filer.
        maps = await asyncio.gather(*(self.frame(tag, unit, fr.frame_period(year, inst)) for tag, unit, inst in fr.CONCEPTS[concept]))
        return fr.merge_concept(list(maps))

    async def concept_years(self, pairs: list[tuple[str, int]]) -> list[dict[int, dict]]:
        """`concept_year` for many (concept, year) pairs, asked side by side (the frame gate limits how many reach SEC at once).
        The answers come back in the order of `pairs`."""
        return list(await asyncio.gather(*(self.concept_year(k, y) for k, y in pairs)))

    async def filed_dates(self, year: int) -> tuple[dict[str, str], list[str]]:
        """({accession: date filed}, notes) from the EDGAR xbrl.idx quarters that can hold calendar-year `year` filings.

        Each quarter is cached on its own (a month once closed, a day while open). A quarter that fails is NAMED in the
        notes and its filings simply stay undated (FILED blank), so one SEC hiccup never blanks the whole screen.
        """
        today = date.today()

        async def one(y: int, q: int) -> dict[str, str] | str:
            """One quarter's {accn: date}, or the failure text."""
            async def fetch() -> dict:
                try:
                    text = await self.sec.xbrl_index(y, q)
                    # ~56k lines: parsed in a thread so the server keeps answering ticks and requests meanwhile
                    return {"data": {"dates": await asyncio.to_thread(xbrlidx.parse, text)}, "fallback_from": []}
                except (ProviderError, ValueError) as e:
                    raise DataError("unavailable", f"{y} Q{q}: {e}") from e

            # The key says whether the quarter was still open when cached: once it closes the key changes, so an index cached
            # mid-quarter (missing the filings of its last weeks) is never served as the closed quarter's month-long copy.
            ttl = xbrlidx.ttl(y, q, today)
            state = "open" if ttl == xbrlidx.OPEN_TTL else "closed"
            try:
                env = await self.svc.swr(f"xbrlidx:{y}Q{q}:{state}", ttl, fetch)
            except DataError as e:
                return redact(str(e))
            return env["data"]["dates"]

        # The quarters are independent downloads (~5 MB each): fetched side by side, not one after another.
        got = await asyncio.gather(*(one(y, q) for y, q in xbrlidx.quarters(year, today)))
        dates: dict[str, str] = {}
        failed: list[str] = []
        for g in got:
            if isinstance(g, str):
                failed.append(g)
            else:
                dates.update(g)
        notes = [f"ERR · SEC EDGAR XBRL.IDX: FILING DATES UNAVAILABLE FOR {'; '.join(failed)}"] if failed else []
        return dates, notes

    # --- GF -----------------------------------------------------------------------------------------
    async def fn_gf(self, symbol: str | None = None, metric: str | None = None, period: str | None = None,
                    vs: str | None = None, **_: Any) -> dict:
        if not symbol:
            raise DataError("bad_request", "USAGE: <SYM> GF [METRIC] [Q] [VS=MSFT,GOOGL]")
        code = (metric or "REVENUE").upper()
        if code not in mt.METRICS:
            raise DataError("bad_request", f"UNKNOWN METRIC {code}: {' '.join(mt.METRICS)}")
        mode = "Q" if (period or "A").upper() == "Q" else "A"
        syms = [resolve(symbol)] + [resolve(s) for s in (vs or "").split(",") if s.strip()][:MAX_PEERS]
        results = await asyncio.gather(*(self._gf_one(s, code, mode) for s in syms), return_exceptions=True)
        main = results[0]
        if isinstance(main, BaseException):
            raise main
        series, notes = [], []
        for s, r in zip(syms, results, strict=True):
            if isinstance(r, BaseException):
                notes.append(f"{s}: {r}")  # a peer that failed is named, never dropped silently
                continue
            series.append({"name": s, "points": [[_year_x(t), v] for t, v in r["points"]]})
        label = mt.FUNDAMENTAL[code][0] if code in mt.FUNDAMENTAL else mt.VALUATION[code][0]
        vals = [v for _, v in main["points"] if v is not None]
        unit = mt.FUNDAMENTAL[code][1] if code in mt.FUNDAMENTAL else "x"
        fmt = _pct if unit == "pct" else (lambda v: _num(v, 1)) if unit == "x" else (lambda v: _num(v / 1e9, 2) + "B" if v is not None else None) if unit == "money" else _num
        rows = [{"period": p, "value": v} for p, v in main["table"]]
        kind = "pct" if unit == "pct" else "money" if unit == "money" else "num"
        headline = [head("METRIC", label), head("LATEST", fmt(vals[-1]) if vals else None),
                    head("MEDIAN", fmt(median(vals)) if vals else None), head("MIN", fmt(min(vals)) if vals else None),
                    head("MAX", fmt(max(vals)) if vals else None), head("BASIS", main["basis"])]
        out = payload(syms[0], f"GF {syms[0]} · {label}", headline,
                      [section("values", "BY PERIOD" if code in mt.FUNDAMENTAL else "MONTH END",
                               [col("period", "PERIOD", "text", 14), col("value", label[:24], kind)], rows[::-1])],
                      [(f"SOURCE: {'COMPANY ACCOUNTS VIA YAHOO' if yahoo_statements.covers(syms[0]) else 'SEC XBRL COMPANY FACTS (10-K / 10-Q)'}"
                       f"{' + DAILY CLOSES' if code in mt.VALUATION else ''}"),
                       *(["MULTIPLES USE THE NEWEST PERIOD FILED ON OR BEFORE EACH DAY (NO LOOK-AHEAD); SHARES = DILUTED WEIGHTED AVERAGE"]
                         if code in mt.VALUATION else []), *main["splits"], *notes],
                      main["source"],
                      charts=[{"id": "gf", "title": f"{label} · {'QUARTERLY' if mode == 'Q' else 'ANNUAL'}", "xlabel": "YEAR",
                               "ylabel": label, "series": series}])
        return _env(out)

    async def _gf_one(self, sym: str, code: str, mode: str) -> dict:
        d, rows, splits = await self.rows(sym, mode)
        source = d.get("source")
        if code in mt.FUNDAMENTAL:
            pts = mt.fundamental_series(rows, code)
            table = [(r["label"], v) for r, (_, v) in zip(rows, pts, strict=True)]
            return {"points": pts, "table": table, "source": source, "basis": "QUARTERLY" if mode == "Q" else "ANNUAL", "splits": splits}
        t, c, psrc = await self.bars(sym, "10Y")
        base = mt.ttm(rows) if mode == "Q" else rows
        pts = mt.valuation_series(base, code, t, c)
        # Month-end table rows keep the table short; the chart has every day.
        month: dict[str, float | None] = {}
        for ts, v in pts:
            month[datetime.fromtimestamp(ts, UTC).strftime("%Y-%m")] = v
        return {"points": pts, "table": list(month.items()), "source": f"{source} + {psrc}",
                "basis": "DAILY, TTM FROM QUARTERS" if mode == "Q" else "DAILY, LAST FISCAL YEAR", "splits": splits}

    # --- EM -----------------------------------------------------------------------------------------
    async def fn_em(self, symbol: str | None = None, **_: Any) -> dict:
        if not symbol:
            raise DataError("bad_request", "USAGE: <SYM> EM")
        sym = resolve(symbol)
        india = yahoo_statements.covers(sym)
        d, q_rows, splits = await self.rows(sym, "Q")
        surprises, est_note = [], None
        try:
            eeo = (await self.svc.research.fn_eeo(sym))["data"]
            surprises = next((s["rows"] for s in eeo["sections"] if s["id"] == "surprises"), [])
        except DataError as e:
            est_note = f"ESTIMATES NOT AVAILABLE: {e}"
        m = es.matrix(q_rows, surprises)
        years = m["years"][-8:]
        qs = ("Q1", "Q2", "Q3", "Q4")

        def grid(field: str) -> list[dict]:
            return [{"fy": f"FY{y}", **{q: (m["cells"].get((q, y)) or {}).get(field) for q in qs}} for y in reversed(years)]

        def cols(kind: str) -> list[dict]:
            return [col("fy", "FISCAL YEAR", "text", 12), *(col(q, q, kind) for q in qs)]

        sur_years = [y for y in years if any((m["cells"].get((q, y)) or {}).get("surprise") is not None for q in qs)]
        heat = {"id": "em", "title": "EPS SURPRISE (YAHOO ACTUAL VS ESTIMATE)", "xlabel": "FISCAL QUARTER", "ylabel": "FISCAL YEAR",
                "x": [1, 2, 3, 4], "y": [f"FY{y}" for y in sur_years],
                "z": [[(m["cells"].get((q, y)) or {}).get("surprise") for q in qs] for y in sur_years], "unit": "pct"} if sur_years else None
        out = payload(sym, f"EM {sym} · EARNINGS MATRIX", [head("COMPANY", d.get("name")), head("FISCAL YEARS", str(len(years)))],
                      [section("eps", "EPS (COMPANY ACCOUNTS)" if india else "EPS DILUTED (SEC, GAAP)", cols("num"), grid("eps")),
                       section("revenue", "REVENUE" if india else "REVENUE (SEC)", cols("money"), grid("revenue")),
                       section("est", "EPS ESTIMATE (YAHOO CONSENSUS)", cols("num"), grid("est")),
                       section("surprise", "SURPRISE (YAHOO ACTUAL VS ESTIMATE)", cols("pct"), grid("surprise"))],
                      [("THE ESTIMATE AND ITS ACTUAL ARE YAHOO'S, SO THE SURPRISE COMPARES YAHOO TO YAHOO" if india else
                        "SEC EPS IS GAAP DILUTED; THE ESTIMATE AND ITS ACTUAL ARE YAHOO'S (USUALLY ADJUSTED EPS), SO THE SURPRISE "
                       "COMPARES YAHOO TO YAHOO"), *([] if india else ["Q4 = FISCAL YEAR MINUS THE THREE 10-Q QUARTERS WHEN THE 10-K GIVES NO QUARTER"]),
                       "YAHOO KEEPS ONLY THE LAST FOUR QUARTERS OF ESTIMATES", *splits, *([est_note] if est_note else [])],
                      d.get("source"), heat=heat)
        return _env(out)

    # --- DDIS ---------------------------------------------------------------------------------------
    async def fn_ddis(self, symbol: str | None = None, **_: Any) -> dict:
        if not symbol:
            raise DataError("bad_request", "USAGE: <SYM> DDIS")
        sym = resolve(symbol)
        d, rows, _splits = await self.rows(sym, "A")
        tagged = [r for r in rows if any(r.get(k) is not None for k in ("mat_y1", "mat_y2", "mat_y3", "mat_y4", "mat_y5", "mat_after"))]
        if not tagged:
            raise DataError("not_found", f"NO DEBT MATURITY TABLE TAGGED IN {sym}'S 10-K FILINGS (LongTermDebtMaturitiesRepaymentsOfPrincipal...)")
        r = tagged[-1]
        lad = mt.ladder(r)
        total = sum(x["amount"] for x in lad if x["amount"] is not None)
        debt = (r.get("long_term_debt") or 0.0) + (r.get("current_debt") or 0.0)
        url = None
        if r.get("accn") and d.get("cik"):
            url = f"https://www.sec.gov/Archives/edgar/data/{int(d['cik'])}/{r['accn'].replace('-', '')}/"
        for x in lad:
            x["url"] = url
        start = date.fromisoformat(r["end"]).year
        out = payload(sym, f"DDIS {sym} · DEBT MATURITY LADDER", [
            head("BALANCE SHEET DATE", r["end"]), head("FILING", f"{r.get('form') or '10-K'} FILED {r.get('filed') or '?'}"),
            head("ACCESSION", r.get("accn")), head("LADDER TOTAL", _num(total / 1e9, 2) + "B"),
            head("DEBT ON BALANCE SHEET", _num(debt / 1e9, 2) + "B" if debt else None),
        ], [section("ladder", f"PRINCIPAL DUE (FISCAL YEARS AFTER {start})",
                    [col("bucket", "WHEN", "text", 16), col("amount", "PRINCIPAL", "money"), col("share", "SHARE", "pct"),
                     col("tag", "XBRL TAG", "text", 40)], lad)],
            ["PRINCIPAL AT FACE VALUE FROM THE 10-K DEBT NOTE; THE BALANCE SHEET CARRIES DEBT NET OF DISCOUNTS, SO THE TOTALS DIFFER",
             "ENTER OPENS THE FILING", "COMMERCIAL PAPER AND LEASES ARE USUALLY NOT IN THE LADDER"], d.get("source"))
        return _env(out)

    # --- SCORE --------------------------------------------------------------------------------------
    async def fn_score(self, symbol: str | None = None, **_: Any) -> dict:
        if not symbol:
            raise DataError("bad_request", "USAGE: <SYM> SCORE")
        sym = resolve(symbol)
        d, rows, splits = await self.rows(sym, "A")
        if len(rows) < 2:
            raise DataError("not_found", f"{sym}: NEEDS TWO ANNUAL REPORTS")
        cur, prev = rows[-1], rows[-2]
        india = yahoo_statements.covers(sym)
        if india and cur.get("operating_income") is None and cur.get("current_assets") is None:
            raise DataError("not_found", f"{sym} LOOKS LIKE A BANK OR INSURER: THESE SCORES DO NOT FIT ONE",
                            "a bank has no operating income or current assets to put in the formulas, and borrowing is its business")
        notes = list(splits)
        mcap = sigma = r = None
        usd = 1.0
        price_src = None
        try:
            _t, c, price_src = await self.bars(sym, "1Y")
            sh, sh_name = (cur.get("shares_out"), "SHARES OUTSTANDING") if cur.get("shares_out") else (cur.get("shares_diluted"), "DILUTED SHARES (AVG)")
            if c and sh:
                mcap = c[-1] * sh
                notes.append(f"MARKET CAP = LAST CLOSE {c[-1]:,.2f} x {sh_name} {sh:,.0f} FROM THE {cur['label']} FILING")
            lr = [math.log(b / a) for a, b in pairwise(c) if a and b and a > 0 and b > 0]
            if len(lr) > 60:
                mu = sum(lr) / len(lr)
                sigma = math.sqrt(sum((x - mu) ** 2 for x in lr) / (len(lr) - 1)) * math.sqrt(252)
        except DataError as e:
            notes.append(f"PRICE NOT AVAILABLE ({e}): ALTMAN Z AND MERTON NEED IT")
        try:
            if india:
                board = {x["group"]: x["last"] for x in (await self.svc.india.econ())["data"]}
                y2, usd = board["y2"], 1 / board["fx"] if board["fx"] else None
                r = math.log(1 + y2 / 100) if y2 is not None else None
                notes.append(f"RISK-FREE = 2Y INDIAN GOVERNMENT BOND, {y2}%" if y2 is not None else "NO INDIAN BOND YIELD: MERTON NEEDS THE RISK-FREE RATE")
            else:
                curve = (await self.svc.rates())["data"]
                r, _par = mk.treasury_rate(curve, 1.0)
                notes.append(f"RISK-FREE = 1Y US TREASURY FROM THE CURVE OF {curve.get('date')}")
        except DataError as e:
            usd = None if india else usd
            notes.append(f"RATES NOT AVAILABLE ({e}): MERTON NEEDS THE RISK-FREE RATE")
        scores = [
            ("ALTMAN Z (MANUFACTURERS)", sc.altman_z(cur, mcap)),
            ("ALTMAN Z'' (NON-MANUFACTURERS)", sc.altman_z2(cur)),
            ("PIOTROSKI F (0-9)", sc.piotroski_f(cur, prev)),
            ("BENEISH M", sc.beneish_m(cur, prev)),
            ("OHLSON O", sc.ohlson_o(cur, prev, usd)),
            ("MERTON DISTANCE TO DEFAULT", sc.merton_dd(mcap, sigma, cur.get("current_liabilities"), cur.get("long_term_debt"), r)),
        ]
        summary = [{"name": n, "score": s["score"], "zone": s["zone"] or ("NOT COMPUTABLE: " + ", ".join(s["missing"]).upper())}
                   for n, s in scores]
        sections = [section("summary", f"SCORES · {cur['label']} VS {prev['label']}",
                            [col("name", "SCORE", "text", 30), col("score", "VALUE", "num"), col("zone", "READS AS", "text", 40)], summary)]
        for i, (n, s) in enumerate(scores):
            if s["inputs"]:
                sections.append(section(f"score{i}", n,
                                        [col("input", "INPUT", "text", 36), col("value", "VALUE", "num4")],
                                        [{"input": a, "value": b} for a, b in s["inputs"]], note=f"FORMULA: {s['formula']}"))
        filing = f"ACCOUNTS FOR THE YEAR TO {cur['end']}" if india else f"{cur.get('form') or '10-K'} FILED {cur.get('filed') or '?'} (ACCESSION {cur.get('accn') or '?'})"
        out = payload(sym, f"SCORE {sym} · {SCORE_LABEL}", [head("COMPANY", d.get("name")), head("FILING", filing),
                                                            head("LABEL", SCORE_LABEL)],
                      sections, [SCORE_LABEL, ("EBIT = OPERATING INCOME; Z IS BUILT FOR MANUFACTURERS, Z'' FOR OTHERS; "
                                 "SCORES ARE NOT MEANINGFUL FOR BANKS AND INSURERS"), *notes],
                      f"{d.get('source')}{' + ' + price_src if price_src else ''}")
        return _env(out)

    # --- FRM: one concept for every filer, point in time ------------------------------------------------
    async def fn_frm(self, tag: str | None = None, period: str | None = None, unit: str | None = None,
                     asof: str | None = None, **_: Any) -> dict:
        if not tag:
            raise DataError("bad_request", "USAGE: FRM <US-GAAP TAG> [CY2024|CY2024Q4|CY2024Q4I] [UNIT=USD] [ASOF=YYYY-MM-DD]")
        unit = (unit or "USD").upper().replace("SHARES", "shares")
        per = (period or f"CY{date.today().year - 1}").upper()
        rows_by_cik = await self.frame(tag, unit, per)
        if not rows_by_cik:
            raise DataError("not_found", f"SEC HAS NO FRAME {tag} {per} (NOT FILED YET, OR NOT A US-GAAP TAG)")
        annual = "Q" not in per or per.endswith("I") and per[6:8] == "Q4"
        cutoff = date.fromisoformat(asof) if asof else None
        tick = await self.sec.tickers_by_cik()
        rows, hidden = [], 0
        for cik, r in rows_by_cik.items():
            known = fr.known_date(r["end"], annual)
            if cutoff and known > cutoff:
                hidden += 1
                continue
            rows.append({"ticker": ",".join(tick.get(cik, [])[:2]) or None, "name": r["name"], "value": r["val"], "end": r["end"],
                         "known": known.isoformat(), "accn": r["accn"]})
        rows.sort(key=lambda x: -x["value"])
        out = payload(None, f"FRM {tag} · {per}", [
            head("FILERS", f"{len(rows):,}"), head("HIDDEN BY ASOF", f"{hidden:,}" if cutoff else None),
            head("ASOF", asof), head("UNIT", unit)],
            [section("frame", f"{tag} · {per}", [col("ticker", "TICKER", "text", 10), col("name", "FILER", "text", 34),
                                                 col("value", "VALUE", "money" if unit == "USD" else "num"), col("end", "PERIOD END", "date"),
                                                 col("known", "KNOWN BY", "date"), col("accn", "ACCESSION", "text", 22)], rows[:500])],
            [fr.KNOWN_RULE, "TOP 500 BY VALUE; SEC FITS EACH FILER'S FISCAL PERIOD TO THE CALENDAR PERIOD"], "SEC XBRL FRAMES")
        return _env(out)

    # --- EQS BT: monthly screen backtest ------------------------------------------------------------------
    async def fn_eqsbt(self, rules: str | None = None, univ: str | None = None, start: str | None = None,
                       vs: str | None = None, **_: Any) -> dict:
        try:
            parsed = fr.parse_rules((rules or "").split())
        except ValueError as e:
            raise DataError("bad_request", str(e)) from e
        syms = [resolve(s) for s in (univ or "").removeprefix("LIST:").split(",") if s.strip()]
        if not syms:
            raise DataError("bad_request", "UNIV=LIST:AAPL,MSFT,... IS REQUIRED: NO FREE WHOLE-MARKET PRICE HISTORY")
        if len(syms) > MAX_UNIVERSE:
            raise DataError("bad_request", f"UNIVERSE CAPPED AT {MAX_UNIVERSE} NAMES (YAHOO PACING)")
        y0 = int(start or date.today().year - 5)
        bench = resolve(vs or "SPY")
        envs, errs = await fetch_bars(self.svc, [*syms, bench], "10Y", tolerate=True)
        if not any(s in envs for s in syms):
            raise DataError("not_found", "NO PRICE HISTORY FOR ANY NAME: " + "; ".join(f"{s} {e}" for s, e in errs.items()))
        ciks = {}
        for s in syms:
            try:
                ciks[s] = await self.sec.cik(s)
            except ProviderError:
                pass
        years = list(range(y0 - 2, date.today().year + 1))
        need_mom = any(f == "MOM12" for f, _, _ in parsed)
        pairs = [(k, y) for k in fr.CONCEPTS for y in years]
        maps = dict(zip(pairs, await self.concept_years(pairs), strict=True))
        concepts = {k: {y: maps[k, y] for y in years} for k in fr.CONCEPTS}

        # Monthly calendar from the first name with bars.
        ref = next(envs[s]["data"] for s in syms if s in envs)
        t_all = list(ref["t"])
        ends = [i for i in fr.month_ends(t_all) if datetime.fromtimestamp(t_all[i], UTC).year >= y0]
        # Adjusted closes (splits and dividends) where the source sends them: a raw close turns a split into a fake -50% month.
        # The names that only have raw closes are listed in the notes, so the label below never claims more than was used.
        raw_only = [s for s in envs if not any(v is not None for v in envs[s]["data"].get("adj") or [])]
        closes = {s: dict(zip(envs[s]["data"]["t"], envs[s]["data"]["c"] if s in raw_only else envs[s]["data"]["adj"], strict=False))
                  for s in envs}

        def px(s: str, ts: float) -> float | None:
            return closes.get(s, {}).get(ts)

        rets, bench_rets, held_counts, months = [], [], [], []
        no_exit = 0  # picks that passed the screen but have no entry or exit price (delisted, gap in the data): counted, never hidden
        for a, b in pairwise(ends):
            ta, tb = t_all[a], t_all[b]
            asof = datetime.fromtimestamp(ta, UTC).date()
            picks = []
            for s in syms:
                if s not in envs or s not in ciks:
                    continue
                vals = self._known_fields(concepts, ciks[s], asof, years)
                if need_mom:
                    # 252 bars back must exist: in the first year the old code clamped to the first bar and called a 3-month return
                    # "12-month momentum". No full year of prices = no MOM12 = the rule fails (a missing value never passes).
                    p0, p1 = (px(s, t_all[a - 252]) if a >= 252 else None), px(s, ta)
                    vals["MOM12"] = p1 / p0 - 1 if p0 and p1 else None
                if fr.passes(vals, parsed):
                    pa, pb = px(s, ta), px(s, tb)
                    if pa and pb:
                        picks.append(pb / pa - 1)
                    else:
                        no_exit += 1
            rets.append(sum(picks) / len(picks) if picks else 0.0)  # no match = cash at 0% that month
            held_counts.append(len(picks))
            ba, bb = px(bench, ta), px(bench, tb)
            bench_rets.append(bb / ba - 1 if ba and bb else None)
            months.append(datetime.fromtimestamp(tb, UTC).strftime("%Y-%m"))
        st = fr.stats(rets)
        bvals = [x for x in bench_rets if x is not None]
        bst = fr.stats(bvals) if len(bvals) == len(bench_rets) else None

        def curve(rs):
            eq, pts = 1.0, []
            for m, r in zip(months, rs, strict=True):
                if r is None:
                    continue
                eq *= 1 + r
                pts.append([_year_x(m + "-28"), eq])
            return pts

        series = [{"name": "SCREEN", "points": curve(rets)}]
        if bst:
            series.append({"name": bench, "points": curve(bench_rets), "dash": True})
        stat_rows = [{"what": n, "screen": st.get(k), "bench": (bst or {}).get(k)} for n, k in
                     (("TOTAL RETURN", "total"), ("CAGR", "cagr"), ("VOLATILITY (ANNUAL)", "vol"), ("MAX DRAWDOWN", "maxdd"),
                      ("MONTHS UP", "hit"))]
        monthly = [{"month": m, "held": h, "ret": r, "bench": br} for m, h, r, br in zip(months, held_counts, rets, bench_rets, strict=True)]
        notes = [SURVIVORSHIP, BT_LABEL, fr.KNOWN_RULE, ("EQUAL WEIGHT, REBALANCED MONTHLY AT THE CLOSE; NO FEES OR SLIPPAGE; "
                 "A MONTH WITH NO MATCH IS HELD IN CASH AT 0%"),
                 "CLOSES ARE ADJUSTED FOR SPLITS AND DIVIDENDS WHERE THE PRICE SOURCE SENDS THEM"]
        if raw_only:
            notes.append("RAW CLOSES (NO ADJUSTED SERIES FROM THE SOURCE, SPLITS AND DIVIDENDS NOT REMOVED): " + ", ".join(raw_only))
        if need_mom:
            notes.append("MOM12 NEEDS 252 TRADING DAYS OF PRICES: EARLIER MONTHS HAVE NO MOM12 AND FAIL ITS RULE")
        if no_exit:
            notes.append(f"{no_exit} PICK(S) HAD NO ENTRY OR NO EXIT PRICE (DELISTED OR A GAP IN THE DATA) AND ARE LEFT OUT OF THE MONTH'S RETURN: "
                         "THE RESULT FAVOURS NAMES THAT SURVIVED")
        missing = [s for s in syms if s not in envs] + [s for s in syms if s in envs and s not in ciks]
        if missing:
            notes.append("LEFT OUT (NO PRICES OR NOT AN SEC FILER): " + ", ".join(missing))
        if bench in errs:
            notes.append(f"BENCHMARK {bench} NOT AVAILABLE: {errs[bench]}")
        out = payload(None, f"EQS BT · {' '.join(rules.split()) if rules else ''}", [
            head("LABEL", SURVIVORSHIP), head("UNIVERSE", f"{len(syms)} NAMES"), head("FROM", str(y0)),
            head("AVG NAMES HELD", _num(sum(held_counts) / len(held_counts), 1) if held_counts else None),
            head("CAGR", _pct(st["cagr"])), head(f"{bench} CAGR", _pct(bst["cagr"]) if bst else None)],
            [section("stats", "RESULT", [col("what", "", "text", 20), col("screen", "SCREEN", "pct"), col("bench", bench, "pct")], stat_rows),
             section("monthly", "MONTH BY MONTH", [col("month", "MONTH", "text", 10), col("held", "HELD", "int"),
                                                   col("ret", "SCREEN", "pct"), col("bench", bench, "pct")], monthly[::-1])],
            notes, "SEC XBRL FRAMES + " + ", ".join(sorted({envs[s].get("source") or "?" for s in envs})),
            status=BT_LABEL,
            charts=[{"id": "eqsbt", "title": f"GROWTH OF 1 · {BT_LABEL}", "xlabel": "YEAR", "ylabel": "GROWTH OF 1", "series": series}])
        return _env(out)

    @staticmethod
    def _known_fields(concepts: dict[str, dict[int, dict[int, dict]]], cik: int, asof: date, years: list[int]) -> dict:
        """Screen fields from the newest calendar year whose numbers were KNOWN on `asof` (fr.known_date)."""
        for y in sorted(years, reverse=True):
            rev = concepts["revenue"].get(y, {}).get(cik) or concepts["net_income"].get(y, {}).get(cik)
            if rev is None or fr.known_date(rev["end"]) > asof:
                continue
            cur = {k: (concepts[k].get(y, {}).get(cik) or {}).get("val") for k in fr.CONCEPTS}
            prev = {k: (concepts[k].get(y - 1, {}).get(cik) or {}).get("val") for k in fr.CONCEPTS}
            return fr.fields_for(cur, prev)
        return {}

    # --- SIC map (IBQ BY=SIC / DIV) -----------------------------------------------------------------
    @property
    def sec_filings(self):
        p = self.svc.router.providers.get("sec_filings")
        if p is None:
            raise DataError("unavailable", "SEC FILINGS PROVIDER NOT CONFIGURED")
        return p

    async def _build_sic_map(self) -> None:
        """Fill `_sic_map` from the SEC: the code list, then every code's company page (4 at a time). A code that fails is counted and named."""
        try:
            async def fetch_table() -> dict:
                t = await self.sec_filings.sic_table()
                return {"data": {"codes": {str(k): v for k, v in t.items()}}, "fallback_from": []}

            table = {int(k): v for k, v in (await self.svc.swr("sictable", SIC_TTL, fetch_table))["data"]["codes"].items()}
            self._sic_titles = {k: v["title"] for k, v in table.items()}
            codes = sorted(table)
            self._sic_total, self._sic_done = len(codes), 0
            out: dict[int, int] = {}
            queue = list(codes)

            async def worker() -> None:
                while queue:
                    code = queue.pop(0)

                    async def fetch(c=code) -> dict:
                        r = await self.sec_filings.sic_members(c)
                        return {"data": {"ciks": r["ciks"], "truncated": r["truncated"]}, "fallback_from": []}

                    try:
                        env = await self.svc.swr(f"sicm:{code}", SIC_TTL, fetch)
                        for cik in env["data"]["ciks"]:
                            out[int(cik)] = code
                        if env["data"]["truncated"]:
                            self._sic_trunc.append(code)
                    except Exception as e:  # noqa: BLE001 - one bad code must not stop the other 450; it is counted and named on screen
                        self._sic_errors[code] = str(e)[:120]
                    self._sic_done += 1

            await asyncio.gather(*(worker() for _ in range(SIC_WORKERS)))
            self._sic_map = out
        except Exception as e:  # noqa: BLE001 - the list page itself failed: IBQ says so on its next call instead of hanging on "building"
            self._sic_errors[0] = str(e)[:160]
            self._sic_task = None

    def _sic_status(self) -> str:
        return f"BUILDING THE SIC MAP FROM THE SEC: {self._sic_done} OF {self._sic_total or '?'} CODES (FIRST RUN ONLY, A FEW MINUTES; THEN CACHED 30 DAYS). PRESS F5 TO CHECK"

    # --- IBQ: industry roll-ups -----------------------------------------------------------------------
    async def fn_ibq(self, year: str | None = None, by: str | None = None, **_: Any) -> dict:
        y = int(year or date.today().year - 1)
        b = (by or "").upper()
        group_by = "industry" if b.startswith("IND") else "sic" if b == "SIC" else "division" if b.startswith("DIV") else "sector"
        scr = (await self.svc.screener())["data"]
        if group_by in ("sic", "division") and self._sic_map is None:
            if 0 in self._sic_errors:
                raise DataError("unavailable", "SEC SIC LIST: " + self._sic_errors.pop(0))
            if self._sic_task is None or self._sic_task.done():
                self._sic_task = asyncio.create_task(self._build_sic_map())
            return _env(payload(None, f"IBQ � {group_by.upper()} ROLL-UPS � CY{y}", [head("STATUS", "BUILDING")], [], [self._sic_status()], "SEC EDGAR"))
        names = scr["industries"] if group_by == "industry" else scr["sectors"] if group_by == "sector" else []
        gi = scr["columns"].index(group_by) if group_by in ("industry", "sector") else -1
        mi, si = scr["columns"].index("mcap"), scr["columns"].index("symbol")
        ciks = await self.sec.tickers_by_cik()
        by_ticker = {t: c for c, ts in ciks.items() for t in ts}
        keys = ("revenue", "net_income", "operating_income")
        *maps, prev_rev = await self.concept_years([*((k, y) for k in keys), ("revenue", y - 1)])
        cur = dict(zip(keys, maps, strict=True))
        groups: dict[str, dict[str, list[float]]] = {}
        matched = 0
        for row in scr["rows"]:
            cik = by_ticker.get(row[si]) or by_ticker.get(str(row[si]).replace("/", "-"))
            if group_by in ("sic", "division"):
                code = (self._sic_map or {}).get(cik) if cik is not None else None
                if code is None:
                    continue
                g = (f"{code:04d} {self._sic_titles.get(code, '')}".strip() if group_by == "sic"
                     else " ".join(sicmod.division(code)))
            else:
                g = names[row[gi]] if row[gi] is not None and row[gi] < len(names) else ""
            if cik is None or not g:
                continue
            rev = (cur["revenue"].get(cik) or {}).get("val")
            if not rev or rev <= 0:
                continue
            matched += 1
            ni = (cur["net_income"].get(cik) or {}).get("val")
            oi = (cur["operating_income"].get(cik) or {}).get("val")
            pr = (prev_rev.get(cik) or {}).get("val")
            mcap = row[mi]
            b = groups.setdefault(g, {"nm": [], "om": [], "gr": [], "ps": [], "pe": [], "n": []})
            b["n"].append(1.0)
            if ni is not None:
                b["nm"].append(ni / rev)
            if oi is not None:
                b["om"].append(oi / rev)
            if pr and pr > 0:
                b["gr"].append(rev / pr - 1)
            if mcap:
                b["ps"].append(mcap / rev)
                if ni and ni > 0:
                    b["pe"].append(mcap / ni)
        rows = [{"group": g, "n": len(b["n"]), "nm": fr.median_or_none(b["nm"]), "nm_iqr": fr.iqr(b["nm"]),
                 "om": fr.median_or_none(b["om"]), "gr": fr.median_or_none(b["gr"]), "gr_iqr": fr.iqr(b["gr"]),
                 "ps": fr.median_or_none(b["ps"]), "pe": fr.median_or_none(b["pe"])} for g, b in groups.items()]
        rows.sort(key=lambda r: -r["n"])
        sic_mode = group_by in ("sic", "division")
        sic_notes = ["SIC CODE = THE INDUSTRY CODE THE SEC GIVES EACH FILER (EDGAR COMPANY BROWSER); " + (
            "DIVISION = THE TEN SIC DIVISIONS A TO J" if group_by == "division" else "4-DIGIT CODES: MANY HAVE ONLY A FEW NAMES")
            ] if sic_mode else ["GROUPS ARE NASDAQ'S SECTOR / INDUSTRY; TRY BY=SIC OR BY=DIV FOR THE SEC'S OWN INDUSTRY CODES"]
        if sic_mode and self._sic_errors:
            sic_notes.append(f"{len(self._sic_errors)} SIC CODES COULD NOT BE READ FROM THE SEC (THEIR COMPANIES ARE MISSING): "
                             + ", ".join(f"{c:04d}" for c in sorted(self._sic_errors)[:12]))
        if sic_mode and self._sic_trunc:
            sic_notes.append("MORE THAN 3,000 COMPANIES UNDER " + ", ".join(f"{c:04d}" for c in sorted(self._sic_trunc)) + ": THE LIST WAS CUT")
        out = payload(None, f"IBQ · {group_by.upper()} ROLL-UPS · CY{y}", [
            head("COMPANIES MATCHED", f"{matched:,}"), head("GROUPS", str(len(rows))), head("YEAR", f"CY{y}"),
            head("GROUPED BY", f"{group_by.upper()} (SEC EDGAR SIC CODE)" if sic_mode else f"{group_by.upper()} (NASDAQ SCREENER)")],
            [section("ibq", f"MEDIANS BY {group_by.upper()}", [
                col("group", group_by.upper(), "text", 30), col("n", "N", "int"), col("nm", "NET MARGIN", "pct"),
                col("nm_iqr", "NM IQR", "pct"), col("om", "OP MARGIN", "pct"), col("gr", "REV GROWTH", "pct"),
                col("gr_iqr", "GROWTH IQR", "pct"), col("ps", "P/S", "num"), col("pe", "P/E", "num")], rows)],
            [("FUNDAMENTALS: SEC XBRL FRAMES FOR THE CALENDAR YEAR; MARKET CAP: TODAY'S SCREENER (SO P/S AND P/E MIX TODAY'S PRICE "
             "WITH THAT YEAR'S NUMBERS)"), "IQR = 75TH MINUS 25TH PERCENTILE (DISPERSION); P/E ONLY OVER PROFITABLE COMPANIES",
             *sic_notes, "GROUPS WITH FEW NAMES ARE NOISY"],
            f"SEC XBRL FRAMES + {scr.get('source')}")
        return _env(out)

    # --- EQS fundamentals columns (live screener) -----------------------------------------------------
    async def fn_eqsfund(self, year: str | None = None, **_: Any) -> dict:
        """Formula fields (MARGIN OPMARGIN ROE GROWTH DE) for every screener name that files with the SEC.

        The live EQS panel joins this to its universe by symbol and lets `ROE>15 MARGIN>10` filter and sort on it. Same
        concepts and formulas as EQS BT (`frames.fields_for`), on the newest calendar year most filers have reported.
        Ratios that are fractions in `fields_for` are served here in PERCENT (so `ROE>15` and `ROE>15%` mean the same).
        """
        y = int(year) if year else date.today().year - 1
        notes: list[str] = []
        concepts = dict(zip(fr.CONCEPTS, await self.concept_years([(k, y) for k in fr.CONCEPTS]), strict=True))
        if not year and len(concepts["revenue"]) < EQSFUND_MIN_FILERS:
            # Early in the year most 10-Ks are not in yet: use the year before and say so.
            y -= 1
            concepts = dict(zip(fr.CONCEPTS, await self.concept_years([(k, y) for k in fr.CONCEPTS]), strict=True))
            notes.append(f"CY{y + 1} IS NOT FILED BY MOST COMPANIES YET: SHOWING CY{y}")
        prev_rev = await self.concept_year("revenue", y - 1)
        scr = (await self.svc.screener())["data"]
        si = scr["columns"].index("symbol")
        by_ticker = {t: c for c, ts in (await self.sec.tickers_by_cik()).items() for t in ts}
        # Point in time: each row also carries its period end and the date its numbers were FILED (EDGAR xbrl.idx), so the
        # screen shows when the figures became public instead of assuming it.
        dates, date_notes = await self.filed_dates(y)
        rows: dict[str, list[float | None]] = {}
        ends: dict[str, str | None] = {}
        filed: dict[str, str | None] = {}
        for row in scr["rows"]:
            sym = row[si]
            cik = by_ticker.get(sym) or by_ticker.get(str(sym).replace("/", "-"))
            if cik is None:
                continue
            hits = {k: m.get(cik) or {} for k, m in concepts.items()}
            cur = {k: h.get("val") for k, h in hits.items()}
            prev = prev_rev.get(cik) or {}
            f = fr.fields_for(cur, {"revenue": prev.get("val")})
            vals = [None if f[k] is None else round(f[k] * (1 if k == "DE" else 100), 4) for k in EQSFUND_FIELDS]
            if any(v is not None for v in vals):
                rows[sym] = vals
                # Period end: the income-statement period (revenue, else net income); balance-sheet instants share its year.
                ends[sym] = hits["revenue"].get("end") or hits["net_income"].get("end")
                filed[sym] = xbrlidx.row_filed([h.get("accn") for h in hits.values()] + [prev.get("accn")], dates)
        undated = sum(1 for v in filed.values() if v is None)
        notes += [f"SEC XBRL FRAMES, CALENDAR YEAR {y}; MARKET DATA IS TODAY'S SCREENER", "US SEC FILERS ONLY: OTHER NAMES NEVER PASS A FUNDAMENTALS FILTER",
                  "MARGIN OPMARGIN ROE GROWTH ARE PERCENT; DE = LIABILITIES / EQUITY (A RATIO); ROE AND DE NEED POSITIVE EQUITY",
                  "FILED = DATE OF THE LATEST FILING THE ROW'S VALUES COME FROM (EDGAR XBRL INDEX); A FIGURE RE-REPORTED IN A LATER 10-K SHOWS THAT LATER DATE"]
        notes += date_notes
        if undated:
            quarters = xbrlidx.quarters(y, date.today())
            span = f"{quarters[0][0]} Q{quarters[0][1]} TO {quarters[-1][0]} Q{quarters[-1][1]}" if quarters else "NO QUARTER"
            notes.append(f"{undated} ROW{' HAS' if undated == 1 else 'S HAVE'} NO FILED DATE: A FILING IS NOT IN THE LOADED INDEXES ({span})")
        return _env({"year": y, "fields": list(EQSFUND_FIELDS), "rows": rows, "end": ends, "filed": filed, "notes": notes,
                     "source": "SEC XBRL FRAMES"})

    # --- CUST: customer concentration from SEC company facts ----------------------------------------
    async def fn_cust(self, symbol: str | None = None, **_: Any) -> dict:
        """What SEC company facts say about one company's customer concentration, and how rare the data is (fund/custconc.py
        explains why: the per-customer facts carry XBRL dimensions that the companyfacts and frames APIs drop)."""
        if not symbol:
            raise DataError("bad_request", "USAGE: <SYM> CUST")
        sym = resolve(symbol)

        async def fetch() -> dict:
            try:
                got = await self.sec.company_facts(sym)
            except ProviderError as e:
                raise DataError("not_found" if e.kind in ("not_found", "unsupported") else "unavailable", f"{sym}: {e}") from e
            # Only the parsed rows are cached (a few KB), not the 4-5 MB companyfacts body.
            return {"data": {"cik": got["cik"], "name": got["name"], "rows": custconc.facts_of(got["body"])}, "fallback_from": []}

        env = await self.svc.swr(f"cust:{sym}", FRAME_TTL, fetch)
        cik, name, rows = env["data"]["cik"], env["data"]["name"], env["data"]["rows"]
        verdict = custconc.verdict(rows)
        totals = [r for r in rows if r["total"]]
        shown = [r for r in rows if not r["total"]]
        if totals:
            # 100% total rows say nothing about concentration: one stands for all of them, labelled, so the reader sees they exist.
            shown.append({**totals[0], "note": f"100% TOTAL ROW: THE TABLE'S PER-CUSTOMER SPLIT IS NOT IN SEC DATA ({len(totals)} SUCH ROWS)"})
        table = [{
            "label": r["label"], "start": r["start"], "end": r["end"], "value": r["value"] if r["kind"] == "pct" else None,
            "amount": r["value"] if r["kind"] == "money" else None, "form": r["form"], "filed": r["filed"], "accn": r["accn"],
            "note": r.get("note") or (f"ALSO IN {r['filings'] - 1} LATER FILING{'S' if r['filings'] > 2 else ''}" if r["filings"] > 1 else None),
            "url": f"https://www.sec.gov/Archives/edgar/data/{cik}/{r['accn'].replace('-', '')}/" if r.get("accn") else None,
        } for r in shown]

        # Context: how many filers tag the main concept without dimensions at all (last calendar year with a frame).
        frame_rows: list[dict] = []
        frame_title = "FILERS THAT TAG IT WITHOUT DIMENSIONS: NO FRAME YET"
        frame_err: str | None = None
        for y in (date.today().year - 1, date.today().year - 2):
            try:
                frame = await self.frame("ConcentrationRiskPercentage1", "pure", f"CY{y}")
            except DataError as e:  # context only: the company's own facts above still show
                frame_err = f"ERR · SEC XBRL FRAMES CY{y}: {redact(str(e))}"
                frame_title = "FILERS THAT TAG IT WITHOUT DIMENSIONS: ERR (SEE NOTES)"
                break
            if frame:
                s = custconc.frame_summary(frame)
                by_cik = await self.sec.tickers_by_cik()
                frame_title = f"FILERS THAT TAG IT WITHOUT DIMENSIONS, CY{y}: {s['filers']} ({s['totals']} ARE 100% TOTAL ROWS)"
                frame_rows = sorted(({"filer": r.get("name"), "ticker": (by_cik.get(c) or [None])[0], "end": r["end"],
                                      "value": r["val"]} for c, r in frame.items()), key=lambda x: x["filer"] or "")
                break

        latest = rows[0]["end"] if rows else None
        plain = {
            custconc.NONE: f"{sym}: SEC COMPANY FACTS HAVE NO CUSTOMER-CONCENTRATION FACT FOR {name or sym}.",
            custconc.TOTALS_ONLY: f"{sym}: SEC COMPANY FACTS HOLD ONLY 100% TOTAL ROWS; WHICH CUSTOMERS MAKE UP THE TOTAL IS NOT IN SEC DATA.",
            custconc.FOUND: f"{sym}: THESE ARE THE CUSTOMER-CONCENTRATION FACTS IN SEC COMPANY FACTS; THE NEWEST PERIOD IS {latest}.",
        }[verdict]
        notes = [plain, custconc.WHY_MISSING, "A VALUE RE-REPORTED IN LATER FILINGS SHOWS ITS FIRST FILING (WHEN IT BECAME PUBLIC)",
                 "ENTER OPENS THE FILING"]

        # Option B: the dimensional facts (which customer, share of what), parsed from the latest 10-K's own XBRL instance.
        # Kept in their own section, labelled PARSED, never merged with the company-facts rows above.
        dim_rows, dim_head, dim_notes = await self._cust_parsed(sym)
        notes = dim_notes + notes + ([frame_err] if frame_err else [])
        # An empty PARSED section says why in its own body (NOT DISCLOSED / ERR), never a bare "NO ROWS" that reads as zero customers.
        dim_empty = None if dim_rows else dim_notes[0]
        source = ("SEC XBRL: 10-K INSTANCE + COMPANY FACTS + FRAMES" if not dim_head.startswith("ERR")
                  else "SEC XBRL: COMPANY FACTS + FRAMES (10-K INSTANCE: ERR)")
        out = payload(sym, f"CUST {sym} · CUSTOMER CONCENTRATION (SEC XBRL)", [
            head("10-K XBRL", dim_head), head("SEC DATA", verdict), head("FACTS", str(len(rows))), head("LATEST PERIOD", latest), head("FILER", name),
        ], [
            section("parsed", "PARSED FROM THE LATEST 10-K'S XBRL (CUSTOMER x BENCHMARK x SCOPE, NEWEST PERIOD FIRST)",
                    [col("customer", "CUSTOMER", "text", 30), col("value", "SHARE", "pct"), col("amount", "AMOUNT", "money"),
                     col("benchmark_kind", "OF", "text", 12), col("scope", "SCOPE", "text", 30),
                     col("benchmark", "BENCHMARK / CONCEPT", "text", 36), col("risk_type", "RISK TYPE", "text", 28), col("start", "FROM", "date"),
                     col("end", "TO", "date"), col("label", "SOURCE", "text", 8), col("form", "FORM", "text", 6), col("filed", "FILED", "date"),
                     col("accn", "ACCESSION", "text", 20), col("note", "NOTE", "text", 36)], dim_rows, note=dim_empty),
            section("facts", "CUSTOMER-CONCENTRATION FACTS (NEWEST PERIOD FIRST)",
                    [col("label", "CONCEPT", "text", 44), col("start", "FROM", "date"), col("end", "TO", "date"), col("value", "SHARE", "pct"),
                     col("amount", "AMOUNT", "money"), col("form", "FORM", "text", 6), col("filed", "FILED", "date"),
                     col("accn", "ACCESSION", "text", 20), col("note", "NOTE", "text", 60)], table),
            section("frame", frame_title, [col("filer", "FILER", "text", 36), col("ticker", "TICKER", "text", 8), col("end", "PERIOD END", "date"),
                                           col("value", "VALUE", "pct")], frame_rows),
        ], notes, source)
        return _env(out)

    async def _cust_parsed(self, sym: str) -> tuple[list[dict], str, list[str]]:
        """(rows, headline, notes) for CUST's PARSED section. A fetch or parse failure says ERR with the source and reason (it
        is not 'not disclosed': we do not know); a 10-K with no customer-dimension fact says NOT DISCLOSED IN XBRL."""
        async def fetch() -> dict:
            try:
                got = await self.sec.latest_10k_instance(sym)
                # A real instance is 2-11 MB: parsed in a thread so the event loop keeps serving ticks and other requests.
                rows = await asyncio.to_thread(custdim.parse_instance, got["raw"])
            except (ProviderError, ValueError) as e:
                raise DataError("unavailable", str(e)) from e
            meta = {k: got[k] for k in ("accn", "filed", "form", "folder")}
            # Only the parsed rows are cached (a few hundred bytes), not the 2-11 MB instance.
            return {"data": {"rows": [{**r, **{k: meta[k] for k in ("accn", "filed", "form")}, "url": meta["folder"]} for r in rows], **meta},
                    "fallback_from": []}

        try:
            # v2: rows gained scope / amount / note (2026-11-30); a new key keeps old cached rows from reaching the new code
            env = await self.svc.swr(f"custdim2:{sym}", FRAME_TTL, fetch)
        except DataError as e:
            msg = (f"{sym}: ERR · SEC EDGAR, LATEST 10-K XBRL INSTANCE: COULD NOT BE READ, SO WHETHER IT TAGS CUSTOMERS IS "
                   f"UNKNOWN ({redact(str(e))})")
            return [], "ERR", [msg]
        d = env["data"]
        v = custdim.verdict(d["rows"])
        where = f"{d['form']} {d['accn']} FILED {d['filed']}"
        if v == custdim.NOT_DISCLOSED:
            return [], v, [f"{sym}: NOT DISCLOSED IN XBRL. THE LATEST {where} TAGS NO CUSTOMER SHARE OR CUSTOMER AMOUNT; THE TEXT MAY STILL SAY ONE (READ IT IN FIL)."]
        return d["rows"], v, [(f"{sym}: {v}. PARSED = READ BY OPENTERM FROM {where}'S XBRL INSTANCE, NOT AN SEC API FIGURE. "
                               "CUSTOMER NAMES ARE THE FILER'S OWN TAGS (\"CUSTOMER A\").")]

    # --- REVS: estimate revision score ---------------------------------------------------------------
    async def fn_revs(self, symbol: str | None = None, **_: Any) -> dict:
        if not symbol:
            raise DataError("bad_request", "USAGE: <SYM> REVS")
        sym = resolve(symbol)
        eeo = (await self.svc.research.fn_eeo(sym))["data"]
        sec = {s["id"]: s["rows"] for s in eeo["sections"]}
        res = es.revision_score(sec.get("trend", []), sec.get("revisions", []))
        if res["score"] is None:
            raise DataError("not_found", f"{sym}: NO ESTIMATE TREND OR REVISION COUNTS AT THE SOURCE")
        out = payload(sym, f"REVS {sym} · ESTIMATE REVISION SCORE", [
            head("SCORE (-100 TO +100)", _num(res["score"], 0), res["score"]), head("BREADTH", _num(res["breadth"], 2)),
            head("DRIFT", _num(res["drift"], 2))],
            [section("inputs", "INPUTS PER PERIOD", [
                col("period", "PERIOD", "text", 14), col("now", "EPS EST NOW", "num"), col("ch30", "30D CHANGE", "pct"),
                col("ch90", "90D CHANGE", "pct"), col("up30", "UP 30D", "int"), col("down30", "DOWN 30D", "int"),
                col("breadth", "BREADTH", "num")], res["rows"])],
            ["SCORE = 50 x BREADTH + 50 x DRIFT", "BREADTH = MEAN (UP - DOWN) / (UP + DOWN) OVER 30 DAYS",
             "DRIFT = MEAN 30-DAY ESTIMATE CHANGE / 5%, CAPPED TO -1..+1", "INPUTS: YAHOO EPS TREND AND REVISIONS (EEO)",
             "A TRANSPARENT HEURISTIC, NOT A FORECAST"], eeo.get("source"))
        return _env(out)
