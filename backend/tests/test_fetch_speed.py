"""The 2026-12-22 speed pass: our own pacing is not an outage, one Yahoo login for every adapter, no waiting on cached data, warm start."""

import asyncio
from types import SimpleNamespace

import httpx
import pytest

from openterm import warm
from openterm.config import Settings
from openterm.errors import DataError
from openterm.providers import build
from openterm.providers.base import Provider, ProviderError, Throttled
from openterm.providers.yahoo import YahooProvider
from openterm.router import TRIP_AFTER, Health, Router


def test_our_own_pacing_never_marks_a_source_down():
    h = Health()
    for _ in range(TRIP_AFTER * 3):
        h.fail(Throttled("next slot in 0.5s"))
    assert not h.down and h.errors == 0
    h.fail(ProviderError("rate_limited", "429 from upstream"))  # a real 429 still opens the breaker at once
    assert h.down


async def test_a_workspace_of_charts_queues_instead_of_failing():
    """30 charts at once used to end in PROVIDER DOWN from the ninth on, with a healthy Yahoo."""

    class P(Provider):
        name, capabilities, rate, max_wait = "p", frozenset({"history"}), (200.0, 5), 2.0

        async def history(self, symbol, range_, interval):
            return (await self.get_json(f"https://x.test/{symbol}"))["ok"]

    http = httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(200, json={"ok": True})))
    router = Router({"p": P(http)}, {"history": ["p"]})
    got = await asyncio.gather(*(router.call("history", lambda p, i=i: p.history(f"S{i}", "1y", "1d"), f"S{i}") for i in range(30)))
    assert all(ok for ok, _ in got) and router.health["p"].errors == 0


async def test_every_yahoo_adapter_shares_one_login():
    calls = []

    def answer(req: httpx.Request) -> httpx.Response:
        calls.append(req.url.path)
        return httpx.Response(200, text="crumb1")

    ps = [p for p in build(Settings(), httpx.AsyncClient(transport=httpx.MockTransport(answer))).values() if isinstance(p, YahooProvider)]
    assert len(ps) >= 5
    assert set(await asyncio.gather(*(p._get_crumb() for p in ps))) == {"crumb1"}
    assert calls.count("/v1/test/getcrumb") == 1
    await asyncio.gather(*(p._get_crumb(refresh=True) for p in ps))  # all saw a 401 right after: the new crumb is reused
    assert calls.count("/v1/test/getcrumb") == 1


async def test_a_dropped_kept_open_connection_is_retried_once_but_a_refusal_is_not():
    seen = []

    def flaky(req):
        seen.append(1)
        if len(seen) == 1:
            raise httpx.RemoteProtocolError("Server disconnected without sending a response.")
        return httpx.Response(200, json={"n": len(seen)})

    p = Provider(httpx.AsyncClient(transport=httpx.MockTransport(flaky)))
    assert (await p.get_json("https://x.test/"))["n"] == 2

    refused = []

    def reset(req):
        refused.append(1)
        raise httpx.RemoteProtocolError("<StreamReset stream_id:1, error_code:2, remote_reset:True>")

    p = Provider(httpx.AsyncClient(transport=httpx.MockTransport(reset)))
    with pytest.raises(ProviderError):
        await p.get_json("https://x.test/")
    assert len(refused) == 1


async def test_warm_start_survives_a_source_that_is_down():
    asked = []

    class Src:
        async def warm(self):
            raise ProviderError("unavailable", "down")

    class Svc:
        router = SimpleNamespace(providers={"yahoo": Src(), "sec": Src()})

        def __getattr__(self, name):
            async def board():
                asked.append(name)
                raise DataError("unavailable", "PROVIDER DOWN")

            return board

    await warm.run(Svc(), delay_s=0)
    assert asked == ["news", "movers", "rates", "macro", "eco", "crypto", "screener"]
