"""Three sources that had stopped answering on 2027-01-01, and the reason each one comes back. No network."""
import asyncio

import httpx
import pytest

from openterm.providers.base import Provider, ProviderError
from openterm.providers.etf import SYMBOL_FILE_FTP, NasdaqTraderProvider
from openterm.providers.macro import TreasuryProvider

CSV = 'Date,"1 Mo","2 Yr","10 Yr"\n12/31/2026,4.00,3.90,4.10\n12/30/2026,4.01,3.91,4.11\n'


def run(handler, use):
    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            return await use(http)

    return asyncio.run(go())


def test_a_redirect_inside_the_same_host_is_followed_once():
    def handler(req):
        return httpx.Response(302, headers={"Location": "/v22/edition-2026"}) if "latest" in req.url.path else httpx.Response(200, json={"ok": 1})

    assert run(handler, lambda h: Provider(h).get_json("https://a.test/v22/latest")) == {"ok": 1}


@pytest.mark.parametrize("to", ["https://b.test/x", "http://a.test/x"])
def test_a_redirect_to_another_host_or_to_plain_http_is_never_followed(to):
    asked = []

    def handler(req):
        asked.append(str(req.url))
        return httpx.Response(302, headers={"Location": to}, text="moved")

    with pytest.raises(ProviderError):
        run(handler, lambda h: Provider(h).get_json("https://a.test/latest"))
    assert asked == ["https://a.test/latest"]


def test_treasury_is_not_down_in_the_first_days_of_january():
    """The new year's file is a 404 until its first trading day: last year's is enough to say the source works."""
    from openterm.providers.macro import ny_today

    year = str(ny_today().year)
    run(lambda r: httpx.Response(404) if f"/{year}/" in r.url.path else httpx.Response(200, text=CSV), lambda h: TreasuryProvider(h).probe())


def test_the_etf_list_is_read_from_the_public_ftp_server(monkeypatch):
    asked = []

    class File:
        def __enter__(self): return self
        def __exit__(self, *a): return None
        def read(self):
            return (b"Nasdaq Traded|Symbol|Security Name|Listing Exchange|Market Category|ETF|Round Lot Size|Test Issue|Financial Status|CQS Symbol|NASDAQ Symbol|NextShares\r\n"
                    b"Y|SPY|SPDR S&P 500 ETF Trust|P| |Y|100|N||SPY|SPY|N\r\nFile Creation Time: 1231202621:33|||||||||||\r\n")

    def fake(url, timeout):
        asked.append(url)
        return File()

    monkeypatch.setattr("urllib.request.urlopen", fake)
    out = run(lambda r: httpx.Response(500), lambda h: NasdaqTraderProvider(h).etf_universe())
    assert asked == [SYMBOL_FILE_FTP]
    assert len(out["etfs"]) == 1


def test_an_ftp_server_that_does_not_answer_is_a_source_that_is_down(monkeypatch):
    def fake(url, timeout):
        raise TimeoutError

    monkeypatch.setattr("urllib.request.urlopen", fake)
    with pytest.raises(ProviderError):
        run(lambda r: httpx.Response(500), lambda h: NasdaqTraderProvider(h).probe())
