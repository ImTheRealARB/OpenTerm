"""Live Indian prices through Zerodha's command-line program (kite/cli.py): one call every two seconds for all the symbols on screen.

Same idea as iex.py: while a symbol is answered here the hub drops Yahoo's late ticks for it, so the two never alternate. Nothing runs while
the source is off, signed out, or Kite Connect's own ticker serves the symbols. When no price has moved for a minute (the market is shut) it
asks only every half minute, because each call starts a program.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections.abc import Callable

from ..kite.symbols import to_kite
from ..providers.base import ProviderError
from .tick import Tick

log = logging.getLogger("openterm.kite_cli")

FAST_S, SLOW_S = 2.0, 30.0
QUIET_ROUNDS = 30  # unchanged answers before slowing down: a minute at the fast pace
COVER_S = SLOW_S + 15.0  # a symbol answered this recently is ours; longer than the slow pace, so Yahoo does not slip in between two calls


class KiteCliPoller:
    def __init__(self, emit: Callable[[Tick], None], provider, ticker=None):
        self.emit = emit
        self.provider = provider  # providers.kite_cli.KiteCliProvider
        self.ticker = ticker  # Kite Connect's WebSocket, which is better when it is up
        self.symbols: set[str] = set()
        self.status = "OFF"
        self.quiet = 0
        self._task: asyncio.Task | None = None
        self._wake = asyncio.Event()
        self._last: dict[str, tuple] = {}
        self._seen: dict[str, float] = {}

    def start(self) -> None:
        self._task = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task

    async def set_symbols(self, symbols: set[str]) -> None:
        new = {s for s in symbols if to_kite(s) is not None}
        if new - self.symbols:
            self.quiet = 0
            self._wake.set()  # a symbol that just came on screen does not wait out the slow pace
        self.symbols = new
        self._seen = {s: t for s, t in self._seen.items() if s in new}
        self._last = {s: v for s, v in self._last.items() if s in new}

    def covers(self, symbol: str) -> bool:
        t = self._seen.get(symbol)
        return t is not None and time.monotonic() - t < COVER_S and self.provider.session.logged_in

    async def _run(self) -> None:
        while True:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self._wake.wait(), SLOW_S if self.quiet >= QUIET_ROUNDS else FAST_S)
            self._wake.clear()
            try:
                await self.poll()
            except Exception as e:  # noqa: BLE001 - keep polling; the failure shows on SOURCES
                self.status = "DOWN"
                log.warning("kite cli poll crashed: %s", e)

    async def poll(self) -> None:
        if not self.provider.enabled:
            self.status = "OFF"
            return
        batch = sorted(s for s in self.symbols if self.ticker is None or not self.ticker.covers(s))
        if not batch:
            self.status = "IDLE"
            return
        if (why := self.provider.why_down()) is not None:
            self.status = why.partition(":")[0]
            return
        try:
            quotes = await self.provider.quotes(batch)
        except ProviderError as e:
            self.status = "DOWN"
            self.quiet = QUIET_ROUNDS  # ask slowly until it answers again
            log.info("kite cli poll failed: %s %s", e.kind, e)
            return
        self.status = "OK"
        moved = False
        for q in quotes:
            self._seen[q.symbol] = time.monotonic()
            now = (q.price, q.volume, q.market_time)
            if self._last.get(q.symbol) == now:
                continue  # the same print again is not a tick
            self._last[q.symbol] = now
            moved = True
            self.emit(Tick(symbol=q.symbol, price=q.price, change=q.change, change_pct=q.change_pct, volume=q.volume, high=q.high, low=q.low,
                           time_ms=int((q.market_time or time.time()) * 1000), source="c"))
        self.quiet = 0 if moved else self.quiet + 1
