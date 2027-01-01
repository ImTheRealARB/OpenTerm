"""Indian prices through Zerodha's `kite` program (kite/cli.py). No test starts the real program.

The answers fed in are the recorded Kite Connect ones without their envelope, because the program's guide says it prints Kite's `data` unchanged.
The error shape {"ok": false, "error": {"type", "message"}} and the instrument rows were seen from the real program, 0.3.1, on 2027-01-01."""

from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

import orjson
import pytest

from openterm.errors import DataError
from openterm.kite import cli as kc
from openterm.kite.instruments import parse
from openterm.providers.base import ProviderError
from openterm.providers.kite import KiteProvider
from openterm.providers.kite_cli import KiteCliProvider, kite_for
from openterm.streaming.kite_cli import QUIET_ROUNDS, KiteCliPoller

FIX = Path(__file__).parent / "fixtures"
SIGNED_OUT = {"ok": False, "error": {"message": "not logged in; run `kite auth login`", "type": "MissingSession"}}


def fx(name: str):
    return json.loads((FIX / f"{name}.json").read_text("utf-8"))


QUOTES = fx("kite_quote_reliance_nifty_sensex_real")["body"]["data"]
CANDLES = fx("kite_historical_reliance_day_real")["body"]["data"]
REAL_CSV = fx("kite_instruments_real_subset")["text"]


def cli_rows() -> list[dict]:
    """The recorded rows the way the program writes them: no exchange_token and no last_price."""
    return [{k: v for k, v in r.items() if k != "exchange_token"} for r in parse(REAL_CSV, 0.0).by_key.values()]


@pytest.fixture
def source(monkeypatch, tmp_path):
    """A switched-on source whose program is this function: `source.say[...]` holds the answers, `source.ran` the commands."""
    p = KiteCliProvider(None)
    p.attach(kc.CliSession(find=lambda: "C:/kite.exe"))
    p.apply_settings({"kiteCli": True})
    config = tmp_path / "config.json"
    p.config, p.ran = config, []
    p.say = {"quote": QUOTES, "candles": CANDLES}

    def spawn(command):
        args = command[2:]
        p.ran.append(args)
        if args[:2] == ["config", "path"]:
            return 0, orjson.dumps({"path": str(config)})
        if args[1] == "instruments":
            Path(args[2].removeprefix("--out=")).write_text(json.dumps(cli_rows(), indent=2), "utf-8")
            return 0, b'{"records": 9}'
        body = p.say[args[1]]
        return (1 if isinstance(body, dict) and body.get("ok") is False else 0), orjson.dumps(body)

    monkeypatch.setattr(kc.KiteCli, "_spawn", staticmethod(spawn))
    return p


# --- the guard: it can read, and nothing else ------------------------------------------------------------------------------------------
def test_the_commands_it_may_run_are_exactly_these_reads():
    assert kc.READS == {("market", "quote"), ("market", "instruments"), ("historical", "candles"), ("config", "path")}


@pytest.mark.parametrize("args", [("orders", "place"), ("orders", "list"), ("gtt", "place"), ("request", "post"), ("request", "get"), ("auth", "logout"),
                                  ("auth", "login"), ("portfolio", "convert"), ("alerts", "create"), ("tui",), (), ("market", "quote", "--confirm"),
                                  ("market", "quote", "--confirm=true")])
async def test_anything_else_is_refused_before_a_process_starts(source, args):
    with pytest.raises(ValueError, match="not a read command"):
        await source.client.cli.run(*args)
    assert source.ran == []


async def test_a_symbol_can_never_be_read_as_an_option(source):
    await source.client.quote(["--help"])
    assert source.ran[-1] == ["market", "quote", "--", "--help"]


def test_the_program_gets_none_of_openterms_keys(monkeypatch):
    for k in ("KITE_API_KEY", "KITE_ACCESS_TOKEN", "KITE_API_SECRET", "OPENROUTER_API_KEY"):
        monkeypatch.setenv(k, "secret-value")
    env = kc.child_env()
    assert "secret-value" not in env.values() and "PATH" in {k.upper() for k in env}


def test_a_program_in_the_current_folder_is_never_picked(monkeypatch, tmp_path):
    name = "kite.exe" if sys.platform == "win32" else "kite"
    (tmp_path / name).write_bytes(b"x")
    (tmp_path / name).chmod(0o755)
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(Path, "home", lambda: tmp_path / "nobody")
    monkeypatch.setenv("PATH", ".")
    assert kc.find_program() is None
    monkeypatch.setenv("PATH", str(tmp_path))
    assert kc.find_program() == str(tmp_path / name)


# --- off, missing, signed out -----------------------------------------------------------------------------------------------------------
def test_it_is_off_until_switched_on_and_recordings_never_start_it():
    p = KiteCliProvider(None)
    p.attach(kc.CliSession(find=lambda: "kite"))
    assert not p.supports("quotes") and p.session.state == "OFF"
    p.apply_settings({"kiteCli": True})
    assert p.supports("quotes") and p.supports("history", "TCS.NS") and not p.supports("history", "AAPL")
    fixed = KiteCliProvider(None, fixture=True)
    fixed.attach(kc.CliSession(find=lambda: "kite"))
    fixed.apply_settings({"kiteCli": True})
    assert not fixed.enabled


async def test_a_missing_program_says_where_to_get_it():
    p = KiteCliProvider(None)
    p.attach(kc.CliSession(find=lambda: None))
    p.apply_settings({"kiteCli": True})
    with pytest.raises(ProviderError, match="install it") as e:
        await p.quotes(["TCS.NS"])
    assert e.value.kind == "login_expired" and p.why_down() == kc.MISSING_MESSAGE


async def test_signed_out_is_asked_once_then_said_without_a_process_until_a_new_sign_in(source):
    source.say["quote"] = SIGNED_OUT
    with pytest.raises(ProviderError) as e:
        await source.quotes(["RELIANCE.NS"])
    assert e.value.kind == "login_expired" and source.why_down() == kc.SIGNED_OUT_MESSAGE
    n = len(source.ran)
    with pytest.raises(ProviderError):
        await source.quotes(["RELIANCE.NS"])
    assert len(source.ran) == n
    source.say["quote"] = QUOTES
    source.config.write_text("a new sign-in")  # the program rewrites its config file
    assert source.session.state == "UNCHECKED"
    assert (await source.quotes(["RELIANCE.NS"]))[0].source == "kite_cli" and source.session.state == "OK"


async def test_an_ended_login_is_told_apart_from_no_login(source):
    source.say["quote"] = {"ok": False, "error": {"type": "Session", "message": "session expired; run `kite auth login`"}}
    with pytest.raises(ProviderError, match="LOGIN EXPIRED"):
        await source.quotes(["RELIANCE.NS"])


async def test_an_answer_that_is_not_json_is_an_error(source, monkeypatch):
    monkeypatch.setattr(kc.KiteCli, "_spawn", staticmethod(lambda _c: (2, b"error: unexpected argument")))
    with pytest.raises(DataError, match="WITHOUT JSON"):
        await source.client.cli.run("config", "path")


# --- prices ------------------------------------------------------------------------------------------------------------------------------
async def test_quotes_and_candles_are_the_ones_kite_connect_gives(source):
    q = (await source.quotes(["RELIANCE.NS"]))[0]
    raw = QUOTES["NSE:RELIANCE"]
    assert (q.price, q.prev_close, q.currency, q.exchange) == (raw["last_price"], raw["ohlc"]["close"], "INR", "NSE")
    bars = await source.history("RELIANCE.NS", "1mo", "1d")
    assert bars.c == [c[4] for c in CANDLES["candles"]] and bars.source == "kite_cli"
    args = source.ran[-1]
    assert args[:2] == ["historical", "candles"] and "--instrument-token=738561" in args and "--interval=day" in args


async def test_candles_in_another_shape_are_refused(source):
    source.say["candles"] = {"data": []}
    with pytest.raises(ProviderError, match="UNKNOWN SHAPE"):
        await source.history("RELIANCE.NS", "1mo", "1d")


def test_the_instrument_list_gives_the_same_rows_as_kite_connects():
    """The program leaves out exchange_token; the one worked out from the instrument token must be the recorded one."""
    want, got = parse(REAL_CSV, 1.0), kc.parse_json(json.dumps(cli_rows(), indent=2), 1.0)
    assert got.by_key == want.by_key and got.derivs == want.derivs and got.find("BSE:500325") == want.find("BSE:500325") is not None


async def test_the_instrument_file_is_removed(source, monkeypatch, tmp_path):
    monkeypatch.setattr(kc.tempfile, "tempdir", str(tmp_path / "t"))
    (tmp_path / "t").mkdir()
    await source.instruments.get()
    assert list((tmp_path / "t").iterdir()) == []


# --- beside Kite Connect ------------------------------------------------------------------------------------------------------------------
class Login:
    def __init__(self, state):
        self.state, self.logged_in, self.has_key = state, state == "OK", True


async def test_kite_connect_steps_aside_only_while_it_is_logged_out_and_the_program_is_on(source):
    kite = KiteProvider(None)
    kite.stand_in = source
    router = type("R", (), {"providers": {"kite": kite, "kite_cli": source}})()
    kite.session = Login("KITE LOGIN EXPIRED")
    assert not kite.supports("quotes", "TCS.NS") and await kite_for(router) is source
    kite.session = Login("OK")
    assert kite.supports("quotes", "TCS.NS") and await kite_for(router) is kite
    source.apply_settings({})
    kite.session = Login("KITE LOGIN EXPIRED")
    assert kite.supports("quotes", "TCS.NS") and await kite_for(router) is kite


# --- live prices --------------------------------------------------------------------------------------------------------------------------
async def test_the_poller_sends_each_print_once_covers_the_symbol_and_slows_down(source):
    ticks = []
    p = KiteCliPoller(ticks.append, source)
    await p.set_symbols({"RELIANCE.NS", "AAPL"})
    await p.poll()
    await p.poll()
    assert [(t.symbol, t.source) for t in ticks] == [("RELIANCE.NS", "c")] and p.covers("RELIANCE.NS") and not p.covers("AAPL")
    for _ in range(QUIET_ROUNDS):
        await p.poll()
    assert p.quiet >= QUIET_ROUNDS
    await p.set_symbols({"RELIANCE.NS", "^NSEI"})
    assert p.quiet == 0
    source.apply_settings({})
    n = len(source.ran)
    await p.poll()
    assert p.status == "OFF" and len(source.ran) == n and not p.covers("RELIANCE.NS")


# --- routes -------------------------------------------------------------------------------------------------------------------------------
def test_routes_say_the_state_and_never_open_a_window_while_it_is_off(client, monkeypatch):
    from openterm import kite_routes

    opened = []
    monkeypatch.setattr(kite_routes, "open_sign_in", opened.append)
    assert client.get("/api/kite/cli").json()["state"] == "OFF"
    assert client.post("/api/kite/cli/login").status_code == 400 and opened == []
    cli = client.app.state.service.router.providers["kite_cli"]
    cli.session = kc.CliSession(find=lambda: "C:/kite.exe")
    cli.session.switch(True)
    assert client.post("/api/kite/cli/login").status_code == 200 and opened == ["C:/kite.exe"]
    assert client.put("/api/settings", json={"settings": {"kiteCli": "yes"}}).status_code == 400


def test_a_real_process_runs_hidden_and_returns_its_output():
    assert kc.KiteCli._spawn([sys.executable, "-c", "print('{}')"]) == (0, b"{}\r\n" if sys.platform == "win32" else b"{}\n")


async def test_reading_the_list_leaves_the_server_free():
    """118,000 rows take a second or so; the event loop must keep running meanwhile."""
    text = json.dumps(cli_rows() * 3000)
    gaps, last = [], asyncio.get_running_loop().time()
    job = asyncio.create_task(asyncio.to_thread(kc.parse_json, text, 1.0))
    while not job.done():
        await asyncio.sleep(0.005)
        now = asyncio.get_running_loop().time()
        gaps.append(now - last)
        last = now
    assert len(gaps) > 5 and sorted(gaps)[len(gaps) // 2] < 0.1
