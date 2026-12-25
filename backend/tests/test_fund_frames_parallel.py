"""SEC frames (one XBRL concept for every filer in one period) are fetched side by side, with a cap.

One after another, a cold fundamentals screen waited for the sum of every request. The fake SEC below records how many
requests are in flight at once, which is what decides the wait.
"""

import asyncio

from openterm.fund import frames as fr
from openterm.fund import service as fs


class _Sec:
    def __init__(self):
        self.in_flight = 0
        self.peak = 0
        self.calls: list[tuple[str, str]] = []

    async def frame(self, tag: str, unit: str, period: str) -> dict:
        self.calls.append((tag, period))
        self.in_flight += 1
        self.peak = max(self.peak, self.in_flight)
        await asyncio.sleep(0.01)
        self.in_flight -= 1
        return {"data": [{"cik": 1, "val": 1.0, "end": "2025-12-31", "accn": tag}]}


class _Svc:
    async def swr(self, key, ttl, fetch):  # no cache: every frame is a cold one
        return await fetch()


class _Fund(fs.Fund):
    def __init__(self, sec: _Sec):
        super().__init__(_Svc())  # type: ignore[arg-type]
        self._fake = sec

    @property
    def sec(self):  # type: ignore[override]
        return self._fake


async def test_frames_are_fetched_side_by_side_up_to_the_cap():
    sec = _Sec()
    fund = _Fund(sec)
    pairs = [(k, y) for k in fr.CONCEPTS for y in range(2016, 2027)]

    maps = await fund.concept_years(pairs)

    assert sec.peak == fs.FRAMES_PARALLEL == 4
    assert len(sec.calls) == sum(len(fr.CONCEPTS[k]) for k, _ in pairs)  # same requests as before, none extra
    # the answers are in the order asked, and for revenue the first tag still wins for a filer
    assert [m[1]["accn"] for m in maps] == [fr.CONCEPTS[k][0][0] for k, _ in pairs]


async def test_two_screens_at_once_share_the_cap():
    sec = _Sec()
    fund = _Fund(sec)
    pairs = [(k, 2025) for k in fr.CONCEPTS]

    await asyncio.gather(fund.concept_years(pairs), fund.concept_years(pairs))

    assert sec.peak == 4


class _Screen(_Fund):
    async def filed_dates(self, year: int) -> tuple[dict[str, str], list[str]]:
        return {}, []


async def test_the_fundamentals_screen_itself_does_not_wait_for_one_frame_at_a_time():
    sec = _Sec()

    async def tickers_by_cik():
        return {1: ["AAPL"]}

    async def screener():
        return {"data": {"columns": ["symbol"], "rows": [["AAPL"]]}}

    sec.tickers_by_cik = tickers_by_cik  # type: ignore[attr-defined]
    fund = _Screen(sec)
    fund.svc.screener = screener  # type: ignore[attr-defined]

    await fund.fn_eqsfund(year="2025")

    assert len(sec.calls) == 8  # 6 frames for the year, 2 for the year before
    assert sec.peak == 4  # it was 1
