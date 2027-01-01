"""Indian quotes and candles through Zerodha's command-line program (kite/cli.py), READ-ONLY. Second in line after Kite Connect, and the same
code answers: only the way to fetch differs. While it is switched on, a Kite Connect that is not logged in steps aside (KiteProvider.supports),
so the reader sees one reason, not two. Not signed in: no process starts, Yahoo answers and the screen says why.
"""

from __future__ import annotations

from ..errors import DataError
from ..kite.cli import CliClient, CliInstruments, CliSession
from ..kite.symbols import to_kite
from .base import ProviderError
from .kite import KiteProvider, _kind


class KiteCliProvider(KiteProvider):
    name = "kite_cli"
    label = "Zerodha Kite CLI (read-only, your own Kite sign-in)"
    markets = "NSE, BSE, NFO, BFO, MCX and CDS quotes, candles with open interest, option chains (needs Zerodha's kite program, signed in)"
    terms = "Your own Kite account, through Zerodha's own program. For your use on this computer: do not publish the data. Read-only: no orders."
    key_name = ""

    def __init__(self, http, source: str | None = None, fixture: bool = False):
        super().__init__(http, source, fixture)
        self.source = self.name

    def attach(self, session: CliSession, db=None) -> None:
        self.session = session
        self.client = CliClient(session)
        self.instruments = CliInstruments(self.client)

    @property
    def enabled(self) -> bool:
        return self.session is not None and self.session.enabled

    def apply_settings(self, settings: dict | None) -> None:
        """SETTINGS KITECLI. Recordings never start a program."""
        if self.session is not None:
            self.session.switch(bool((settings or {}).get("kiteCli")) and not self.fixture)

    def supports(self, capability: str, symbol: str | None = None) -> bool:
        return self.enabled and capability in self.capabilities and (symbol is None or to_kite(symbol) is not None)

    def _check_login(self) -> None:
        if self.session is None:
            raise ProviderError("login_expired", "KITE CLI NOT ATTACHED")
        try:
            self.session.auth()
        except DataError as e:
            raise ProviderError("login_expired", str(e)) from e

    async def probe(self) -> None:
        self._check_login()
        try:
            await self.client._quote_batch(["NSE:NIFTY 50"])
        except DataError as e:
            raise ProviderError(_kind(e), str(e)) from e


async def kite_for(router):
    """The Kite source for option chains and futures: Kite Connect while it is logged in, else the command-line program if it is switched on,
    else Kite Connect (whose own message then says what is missing)."""
    kite, cli = router.providers["kite"], router.providers["kite_cli"]
    if not cli.enabled or (kite.session is not None and kite.session.logged_in):
        return kite
    await cli.client.check()
    return cli
