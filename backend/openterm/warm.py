"""Fetches the slow first things in the background right after start, so the first command does not wait for them.

Three parts, in this order:
  1. The Yahoo login (cookie + crumb) and SEC's ticker list. Every company screen needs one of them, and each costs 0.5-1 s once.
  2. The boards that look the same for everybody (news, movers, macro, rates, calendar, crypto, the company list), ONE at a time.

Each board goes through the ordinary service method, so it is cached, labelled and rate-limited exactly like a user's own request, and a
board whose cached answer is still fresh costs no request at all. A failure is only logged here: the panel asks again and shows it.
Switch it off with `cache: warm_start: false` in config.yaml (for a metered connection).
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable

from .errors import DataError
from .providers.base import ProviderError
from .router import AllFailed
from .service import DataService

log = logging.getLogger("openterm.warm")
START_DELAY_S = 1.0  # let the browser's own first requests go first


async def _quiet(name: str, fetch: Callable[[], Awaitable[object]]) -> None:
    try:
        await fetch()
    except (ProviderError, AllFailed, DataError) as e:
        log.info("warm start: %s not ready: %s", name, e)


async def run(service: DataService, delay_s: float = START_DELAY_S) -> None:
    await asyncio.sleep(delay_s)
    providers = service.router.providers
    await asyncio.gather(
        _quiet("yahoo login", providers["yahoo"].warm),
        _quiet("sec tickers", providers["sec"].warm),
    )
    boards: list[tuple[str, Callable[[], Awaitable[object]]]] = [
        ("news", service.news), ("movers", service.movers), ("rates", service.rates), ("macro", service.macro),
        ("eco", service.eco), ("crypto", service.crypto), ("screener", service.screener),
    ]
    for name, fetch in boards:  # one after another on purpose: a burst would compete with what the user is opening
        await _quiet(name, fetch)
