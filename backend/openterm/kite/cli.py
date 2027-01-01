"""Market data through Zerodha's own command-line program, `kite` (github.com/zerodha/kite-cli), READ-ONLY.

Why: Kite Connect (client.py) needs the user's own developer app. This program signs in with the user's ordinary Kite login instead, prints
the same data, and keeps the login to itself: OpenTerm never sees a password, a code or a token, and never opens the program's config file
(it only looks at the file's date, to notice a new sign-in).

The program can also trade, so the guard here is an allow-list. `READS` names every command OpenTerm may run, each one only reads prices or
the list of instruments, and `KiteCli.run` refuses anything else. The user switches this source on (SETTINGS KITECLI ON); it is off at first.
"""

from __future__ import annotations

import asyncio
import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

import orjson

from ..errors import DataError
from ..redact import redact
from .client import KiteClient
from .instruments import TTL_S, Dump, Instruments, build

#: The only commands OpenTerm ever runs. A new one needs a reason and a line in test_kite_cli.py.
READS = frozenset({("market", "quote"), ("market", "instruments"), ("historical", "candles"), ("config", "path")})
TIMEOUT_S = 25.0
CHECK_KEY = "NSE:NIFTY 50"  # the quote that proves a sign-in works

OFF_MESSAGE = "KITE CLI IS OFF: turn it on with SETTINGS KITECLI ON"
MISSING_MESSAGE = "KITE CLI NOT FOUND: install it from github.com/zerodha/kite-cli"
SIGNED_OUT_MESSAGE = "KITE CLI NOT SIGNED IN: run kite auth login in a terminal"
EXPIRED_MESSAGE = "KITE CLI LOGIN EXPIRED: run kite auth login in a terminal"


def find_program() -> str | None:
    """The full path of `kite`. Only absolute folders count: on Windows the usual lookup tries the current folder first, and a file named
    kite.exe lying there must never run. The installer's own folder is tried last, for a terminal opened before the install."""
    name = "kite.exe" if sys.platform == "win32" else "kite"
    for folder in (*os.environ.get("PATH", "").split(os.pathsep), str(Path.home() / ".local" / "bin")):
        path = Path(folder.strip('"')) / name
        if path.is_absolute() and path.is_file() and os.access(path, os.X_OK):
            return str(path)
    return None


def child_env() -> dict[str, str]:
    """The program's environment: no OpenTerm key goes in. KITE_API_KEY and KITE_ACCESS_TOKEN matter most, because the program would use
    them in place of the user's sign-in."""
    from ..mcpclient.client import child_env as safe_env

    return safe_env({"KITE_CONFIG": os.environ["KITE_CONFIG"]} if os.environ.get("KITE_CONFIG") else {})


def open_sign_in(program: str) -> None:
    """Opens a terminal window that runs `kite auth login`, where the user types their ID, password and code into Zerodha's own program.
    OpenTerm is not connected to that window: it reads nothing from it and sends nothing to it."""
    command = [program, "auth", "login"]
    if sys.platform == "win32":
        # `/k` keeps the window open after the login, so the answer can be read. `/s` with the outer quotes makes cmd take the rest as it
        # stands, whatever characters the folder names have.
        subprocess.Popen(f'cmd.exe /s /k ""{program}" auth login"', env=child_env(), creationflags=subprocess.CREATE_NEW_CONSOLE)
    elif sys.platform == "darwin":
        script = shlex.join(command)
        subprocess.Popen(["osascript", "-e", f"tell application \"Terminal\" to do script {json.dumps(script)}", "-e", 'tell application "Terminal" to activate'])
    elif (terminal := shutil.which("x-terminal-emulator")) is not None:
        subprocess.Popen([terminal, "-e", *command], env=child_env() | {k: v for k in ("DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS") if (v := os.environ.get(k))})
    else:
        raise DataError("unavailable", "NO TERMINAL PROGRAM FOUND: open one and run kite auth login")


class CliSession:
    """Whether the program can answer, in the same words the rest of the Kite code asks a login (session.py).

    States: OFF, NOT INSTALLED, UNCHECKED (switched on, nothing asked yet), SIGNED OUT, LOGIN EXPIRED, OK. Only an answer of the program moves it
    off UNCHECKED, and a change of its config file (a new sign-in) moves it back."""

    label = "KITE CLI (ZERODHA)"

    def __init__(self, find=find_program):
        self._find = find
        self.enabled = False
        self.program: str | None = None
        self.config: Path | None = None
        self._answer = "UNCHECKED"
        self._seen: tuple[int, int] | None = None

    def switch(self, on: bool) -> None:
        if on and not self.enabled:
            self.look_again()
        self.enabled = on

    def look_again(self) -> None:
        self.program, self._answer, self._seen = self._find(), "UNCHECKED", None

    def _stamp(self) -> tuple[int, int] | None:
        """Date and size of the config file; its content is a secret and is never read."""
        try:
            st = self.config.stat() if self.config else None
        except OSError:
            return None
        return (st.st_mtime_ns, st.st_size) if st else None

    def answered(self, state: str) -> None:
        self._answer, self._seen = state, self._stamp()

    @property
    def state(self) -> str:
        if not self.enabled:
            return "OFF"
        if self.program is None:
            return "NOT INSTALLED"
        if self._answer != "UNCHECKED" and self._stamp() != self._seen:
            self._answer = "UNCHECKED"
        return self._answer

    @property
    def has_key(self) -> bool:
        return self.enabled

    @property
    def logged_in(self) -> bool:
        return self.state == "OK"

    def message(self) -> str | None:
        return {"OFF": OFF_MESSAGE, "NOT INSTALLED": MISSING_MESSAGE, "SIGNED OUT": SIGNED_OUT_MESSAGE, "LOGIN EXPIRED": EXPIRED_MESSAGE}.get(self.state)

    def auth(self) -> None:
        """Raises what stands in the way. UNCHECKED passes: the next answer settles it."""
        if (why := self.message()) is not None:
            raise DataError("login_expired", why)

    def status(self) -> dict:
        return {"enabled": self.enabled, "installed": self.program is not None, "state": self.state, "message": self.message()}


class KiteCli:
    """Runs one allowed command and returns its JSON. One process per call (about 0.15 s), never a shell, never a prompt."""

    def __init__(self, session: CliSession):
        self.session = session

    async def run(self, *args: str) -> object:
        if args[:2] not in READS or any(a.startswith("--confirm") for a in args):
            raise ValueError(f"not a read command: {' '.join(args[:2])}")
        self.session.auth()
        if self.session.config is None and args[:2] != ("config", "path"):
            where = await self.run("config", "path")
            self.session.config = Path(where["path"]) if isinstance(where, dict) and where.get("path") else None
        code, out = await asyncio.to_thread(self._spawn, [self.session.program, "--json", *args])
        try:
            body = orjson.loads(out)
        except orjson.JSONDecodeError as e:
            raise DataError("unavailable", f"KITE CLI ANSWERED WITHOUT JSON (EXIT {code}): run kite upgrade in a terminal") from e
        if code != 0 or (isinstance(body, dict) and body.get("ok") is False):
            raise self._error(body)
        if args[:2] in (("market", "quote"), ("historical", "candles")):  # the two that need a sign-in
            self.session.answered("OK")
        return body

    @staticmethod
    def _spawn(command: list[str]) -> tuple[int, bytes]:
        hidden = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0  # no console window flashes up
        try:
            p = subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=child_env(),
                               timeout=TIMEOUT_S, creationflags=hidden, check=False)
        except subprocess.TimeoutExpired as e:
            raise DataError("unavailable", "KITE CLI TIMEOUT") from e
        except OSError as e:
            raise DataError("unavailable", f"KITE CLI DID NOT START ({type(e).__name__})") from e
        return p.returncode, p.stdout

    def _error(self, body: object) -> DataError:
        err = body.get("error") if isinstance(body, dict) else None
        err = err if isinstance(err, dict) else {}
        kind, text = str(err.get("type") or ""), str(err.get("message") or "NO REASON GIVEN")
        if kind == "MissingSession":
            self.session.answered("SIGNED OUT")
            return DataError("login_expired", SIGNED_OUT_MESSAGE)
        if kind == "TokenException" or "session expired" in text.lower():
            self.session.answered("LOGIN EXPIRED")
            return DataError("login_expired", EXPIRED_MESSAGE)
        return DataError("not_found" if kind == "InputException" else "unavailable", f"KITE CLI: {redact(text)}")


class CliClient(KiteClient):
    """KiteClient's quotes and candles (same batches, same windows, same rate limits), fetched by the program instead of over HTTP."""

    def __init__(self, session: CliSession, cli: KiteCli | None = None):
        super().__init__(session, None)
        self.cli = cli or KiteCli(session)

    async def _quote_batch(self, keys: list[str]) -> dict:
        await self.take(False)
        return await self.cli.run("market", "quote", "--", *keys) or {}  # after `--` a key can never be read as an option

    async def _candle_batch(self, token: int, interval: str, start: datetime, end: datetime) -> list[list]:
        await self.take(True)
        data = await self.cli.run("historical", "candles", f"--instrument-token={int(token)}", f"--interval={interval}",
                                  f"--from={start:%Y-%m-%d %H:%M:%S}", f"--to={end:%Y-%m-%d %H:%M:%S}", "--oi")
        if not isinstance(data, dict) or not isinstance(data.get("candles"), list):
            raise DataError("unavailable", "KITE CLI SENT CANDLES IN AN UNKNOWN SHAPE")
        return data["candles"]

    async def check(self) -> None:
        """One small quote, to learn whether the sign-in works. Only asked while that is unknown."""
        if self.session.state == "UNCHECKED":
            await self._quote_batch([CHECK_KEY])


def parse_json(text: str, fetched_at: float) -> Dump:
    """The program's instrument list (a JSON array of about 118,000 objects). Read one object at a time: a single call on 39 MB would hold
    Python's lock, and with it the whole server, for its full length. The list leaves out `exchange_token`, which is the instrument token
    without its last byte (the exchange): RELIANCE on BSE is 128083204, and 128083204 // 256 is its scrip code 500325."""

    def rows():
        decode, at, end = json.JSONDecoder().raw_decode, text.index("[") + 1, len(text)
        while True:
            while at < end and text[at] in " \r\n\t,":
                at += 1
            if at >= end or text[at] == "]":
                return
            row, at = decode(text, at)
            yield {**row, "exchange_token": int(row["instrument_token"]) // 256}

    return build(rows(), fetched_at)


class CliInstruments(Instruments):
    """The instrument list. The program keeps its own copy for a day, so nothing is stored in OpenTerm's database."""

    def __init__(self, client: CliClient):
        super().__init__(client, None)

    async def get(self, force: bool = False) -> Dump:
        async with self._lock:
            if force or self._dump is None or time.time() - self._dump.fetched_at >= TTL_S:
                self._dump = await self._fetch()
            return self._dump

    async def _fetch(self) -> Dump:
        handle, name = tempfile.mkstemp(prefix="openterm-kite-", suffix=".json")
        os.close(handle)
        path = Path(name)
        try:
            await self.client.cli.run("market", "instruments", f"--out={path}")
            text = await asyncio.to_thread(path.read_text, "utf-8")
            dump = await asyncio.to_thread(parse_json, text, time.time())
        except (KeyError, ValueError) as e:
            raise DataError("unavailable", "KITE CLI SENT AN INSTRUMENT LIST IN AN UNKNOWN SHAPE") from e
        finally:
            path.unlink(missing_ok=True)
        if not dump.by_key:
            raise DataError("unavailable", "KITE CLI SENT AN EMPTY INSTRUMENT LIST")
        return dump
