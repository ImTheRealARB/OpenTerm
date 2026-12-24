"""NSE market reports: the public files of `nsearchives.nseindia.in` and, only when the user switches it on, the pages of www.nseindia.in.

Two kinds of address, two rules:
- FILES (delivery %, bulk and block deals, F&O positions by type of investor, the F&O ban list, shareholding files) are published for
  download. They need no switch, like the end-of-day files `nse_archive.py` reads.
- PAGES (`/api/...`: FII/DII cash flows, announcements, shareholding index, insider trades, pledges, watch lists, results dates, option
  chain) feed NSE's own website. NSE's terms of use do not allow automated collection, so they are OFF until the user turns them on with
  SETTINGS NSE ON. They are then read one at a time, only when a screen asks, at most one a second, and every answer is cached.

No cookie, login or bot check is involved. If NSE refuses, the screen says so: nothing here retries another way.
Everything is raw text or JSON; `india/parse.py` turns it into tables (pure functions, tested without a network).
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, ClassVar
from urllib.parse import quote

import httpx

from ..india import parse
from ..world.india import IST, nse_symbol
from .base import Provider, ProviderError

FILES = "https://nsearchives.nseindia.in"  # the same files as the older .com address, which NSE still serves too
PAGES = "https://www.nseindia.in/api"  # www.nseindia.com answers every page with "moved permanently" to this address (seen 2026-12-25)
OFF = "NSE WEBSITE DATA IS OFF. TURN IT ON WITH: SETTINGS NSE ON"
FIXTURE_NOW = datetime(2026, 12, 25, 10, 0, tzinfo=IST)  # the recordings were made on this morning (the market was shut: Christmas)
# Index names as Yahoo writes them -> as NSE writes them (option chains exist for these indices only)
INDEX_OPTIONS = {"^NSEI": "NIFTY", "^NSEBANK": "BANKNIFTY", "NIFTY_FIN_SERVICE.NS": "FINNIFTY", "^NSEMDCP50": "MIDCPNIFTY"}


class NseSiteProvider(Provider):
    name = "nse_site"
    label = "NSE market reports (files; web pages only if switched on)"
    capabilities = frozenset({"nse_files", "nse_pages", "option_chain"})
    markets = "NSE: delivery %, bulk and block deals, FII/DII flows, filings, shareholding, insider trades, results dates, option chains"
    terms = "NSE India. Files are public downloads. Website pages are read only after SETTINGS NSE ON: NSE's terms do not allow automated collection."
    rate = (1.0, 2)
    max_wait = 25.0  # several reports may queue behind the one-a-second rule; waiting beats an error
    timeout = 15.0
    headers: ClassVar[dict[str, str]] = {"User-Agent": "Mozilla/5.0 (compatible; OpenTerm)", "Accept": "*/*"}

    def __init__(self, http: httpx.AsyncClient, source: str | None = None, fixture: bool = False):
        super().__init__(http, source, fixture)
        self.pages_on = self.fixture  # recordings may always be replayed; live, main.py and PUT /api/settings set this from SETTINGS NSE

    def now(self) -> datetime:
        return FIXTURE_NOW if self.fixture else datetime.now(IST)

    def supports(self, capability: str, symbol: str | None = None) -> bool:
        if capability == "option_chain":  # placed first in that order, so it must decline everything that is not Indian
            return symbol in INDEX_OPTIONS or (symbol is not None and nse_symbol(symbol) is not None)
        return super().supports(capability, symbol)

    def why_down(self) -> str | None:
        return None if self.pages_on else OFF

    async def file(self, path: str) -> str:
        return (await self.get_bytes(f"{FILES}/{path}")).decode("utf-8", "replace")

    async def delivery_file(self, day: date) -> str:
        return await self.file(f"products/content/sec_bhavdata_full_{day:%d%m%Y}.csv")

    async def participant_file(self, day: date) -> str:
        return await self.file(f"content/nsccl/fao_participant_oi_{day:%d%m%Y}.csv")

    async def shareholding_file(self, url: str) -> str:
        """The index lists each quarter's file on a `.in` host that serves the same bytes as the `.com` one. Only that folder is ever fetched."""
        path = parse.archive_path(url)
        if path is None:
            raise ProviderError("not_found", "NOT AN NSE ARCHIVE FILE")
        return await self.file(path)

    async def announcement_pdf(self, url: str) -> bytes:
        """A PDF that a company filed (its address comes from NSE's announcement list). Only PDFs in that one folder are ever fetched."""
        path = parse.archive_path(url, r"/corporate/[\w.()-]+\.pdf")
        if path is None:
            raise ProviderError("not_found", "NOT A FILED PDF ON NSE")
        return await self.get_bytes(f"{FILES}/{path}")

    async def page(self, path: str, **params: Any) -> Any:
        if not self.pages_on:
            raise ProviderError("unavailable", OFF)
        query = "&".join(f"{k}={quote(str(v))}" for k, v in params.items())
        return await self.get_json(f"{PAGES}/{path}" + (f"?{query}" if query else ""))

    async def option_chain(self, symbol: str, expiry: int | None = None) -> dict:
        index = INDEX_OPTIONS.get(symbol)
        name = index or nse_symbol(symbol)
        info = await self.page("option-chain-contract-info", symbol=name)
        days = parse.expiry_days(info)
        if not days:
            raise ProviderError("not_found", f"{name} HAS NO OPTIONS AT NSE")
        want = days[0] if expiry is None else next((d for d in days if parse.epoch(d) == expiry), None)
        if want is None:
            raise ProviderError("not_found", "EXPIRY NOT LISTED")
        body = await self.page("option-chain-v3", type="Indices" if index else "Equity", symbol=name, expiry=f"{want:%d-%b-%Y}")
        return parse.option_chain(symbol, body, days, want, self.source)

    async def probe(self) -> None:
        await self.file("content/fo/fo_secban.csv")
