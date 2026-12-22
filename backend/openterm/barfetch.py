"""Fetching daily bars for MANY symbols without tripping the data source's rate limit (untangle B8).

The quant routes (RISK, OPT, ATTR, FACT, ALPHA, ...) ask for the bars of a whole portfolio or universe at once. Yahoo, the source
most of those symbols come from, is paced by its own token bucket (`YahooProvider.rate`): a call with no slot waits in line. This
module only limits how many calls stand in that line at once, so none waits past the bucket's `max_wait` and fails.

There used to be a second pacing here: symbol number i slept (i - 5) * 0.26 s BEFORE asking. It also slept when the bars were already
in the cache, so a 50-symbol correlation took 12 s of waiting for answers that were in memory (2026-12-22).

Why this lives outside `quant_routes.py`: it is about the data source, not about quant maths, and any other multi-symbol route
(a future screener or correlation board) needs the same pacing.
"""

from __future__ import annotations

import asyncio

from .errors import DataError
from .providers.yahoo import YahooProvider

WIDTH = int(YahooProvider.rate[0])  # at most this many requests in flight at once: one second's worth, so the longest wait is ~1 s
RETRIES = 4  # tries per symbol; only an "unavailable" answer (a rate-limited call) is tried again
RETRY_PAUSE_S = 0.6  # pause before asking again after a rate-limited ("unavailable") answer


async def fetch_bars(service, symbols: list[str], range_: str, tolerate: bool = False) -> tuple[dict, dict]:
    """(envelopes by symbol, DataErrors by symbol). Without `tolerate` the first failure is raised, named.

    `service` is the `DataService` (anything with `async history(symbol, range, interval)`). Bars are daily (`1d`).
    """
    gate = asyncio.Semaphore(WIDTH)

    async def one(sym: str) -> dict:
        async with gate:
            for attempt in range(RETRIES):
                try:
                    return await service.history(sym, range_, "1d")
                except DataError as e:
                    if e.kind != "unavailable" or attempt == RETRIES - 1:
                        raise
                    await asyncio.sleep(RETRY_PAUSE_S)
            raise AssertionError("unreachable")  # the loop either returns or raises

    res = await asyncio.gather(*(one(s) for s in symbols), return_exceptions=True)
    ok: dict = {}
    bad: dict = {}
    for sym, r in zip(symbols, res, strict=True):
        if isinstance(r, DataError):
            bad[sym] = r
        elif isinstance(r, BaseException):
            raise r
        else:
            ok[sym] = r
    if bad and not tolerate:
        sym, e = next(iter(bad.items()))
        raise DataError(e.kind, f"{sym}: {e}", getattr(e, "detail", None))
    return ok, bad
