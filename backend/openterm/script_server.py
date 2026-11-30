"""A saved script, made ready to run in a job (Phase 25 part 2): BT `SCRIPT=`, SCAN `SCRIPT=` and server-side script alerts.

The server process only COMPILES the script here (the Python port is pure standard library, no pandas), so a bad script,
a bad input or an unknown condition is refused before any job starts, with the same wording the browser uses. The run
itself happens in a job worker (`script/jobs.py`, or `bt/job.py` for BT).
"""

from __future__ import annotations

import asyncio

from . import errkinds as K
from .errors import DataError
from .script import Program, ScriptCompileError, compile_script
from .script.host import (
    compile_error_text,
    find_condition,
    inputs_from_raw,
    no_condition_text,
    request_range,
    server_interval,
)
from .script.names import TIMEFRAMES
from .symbols import resolve
from .userdata import UserDataError, layout_name


async def load_source(db, name: str) -> tuple[str, str]:
    """(stored name, script text) of a saved script, or UserDataError NOT_FOUND."""
    key = layout_name(name, "SCRIPT")
    async with db.execute("SELECT source FROM scripts WHERE name=?", (key,)) as cur:
        row = await cur.fetchone()
    if row is None:
        raise UserDataError(K.NOT_FOUND, f"NO SCRIPT {key}: SAVE IT IN SCRIPT FIRST")
    return key, row[0]


def compile_saved(name: str, source: str) -> Program:
    try:
        return compile_script(source)
    except ScriptCompileError as e:
        raise UserDataError(K.BAD_REQUEST, compile_error_text(name, e.errors[0])) from None


def prepare(name: str, source: str, raw_args: list | None, timeframe: str, cond: str | None = None) -> tuple[Program, dict]:
    """Compile the script and type its positional inputs -> (program, the `script` dict a job takes).
    `cond` (a condition title the user typed) is matched like the browser does (case and outer spaces ignored)."""
    if raw_args is not None and (not isinstance(raw_args, list) or not all(isinstance(x, str) for x in raw_args)):
        raise UserDataError(K.BAD_REQUEST, "SCRIPT INPUTS MUST BE A LIST OF TEXTS")
    program = compile_saved(name, source)
    values, problems = inputs_from_raw(program.meta["inputs"], raw_args or [])
    if problems:
        raise UserDataError(K.BAD_REQUEST, f"SCRIPT {name}: {'; '.join(problems)}")
    title = None
    if cond is not None:
        title = find_condition(program.meta["conditions"], cond)
        if title is None:
            raise UserDataError(K.BAD_REQUEST, no_condition_text(cond, name, program.meta["conditions"]))
    return program, {"name": name, "source": source, "inputs": values, "timeframe": timeframe, "cond": title}


def server_requests(program: Program, chart_interval: str) -> list[tuple[str, str, str, str]]:
    """The other-symbol series the script's `request(...)` calls need, as (engine key "SYM|TF", symbol, timeframe, history
    interval). The script's own symbol at a longer timeframe needs no fetch (the engine builds it from the bars). The server
    fetches daily, weekly or monthly bars only: an intraday request is refused, never replaced by another timeframe."""
    out = []
    for q in program.meta["requests"]:
        if q["symbol"] == "":
            continue
        tf = TIMEFRAMES.get(q["timeframe"] or chart_interval, q["timeframe"] or chart_interval)  # "D" -> "1D"
        interval = server_interval(tf)
        if interval is None:
            raise UserDataError(K.BAD_REQUEST, f"REQUEST {q['symbol']} {tf}: THE SERVER RUNS SCRIPTS ON DAILY, WEEKLY "
                                               "OR MONTHLY BARS ONLY")
        out.append((f"{q['symbol']}|{q['timeframe']}", resolve(q["symbol"].upper()), tf, interval))
    return out


async def fetch_requests(service, program: Program, range_: str, chart_interval: str,
                         per_timeframe: bool = False) -> tuple[dict, list[dict]]:
    """Fetch `server_requests` -> ({"SYM|TF": bars}, envelopes for the labels). BT asks for its own range; alerts and SCAN
    (`per_timeframe`) ask for the browser runner's range per timeframe (`host.request_range`: 1D 1Y, 1W 5Y, 1M 10Y)."""
    wanted = [(key, sym, request_range(tf)[0] if per_timeframe else range_, iv)
              for key, sym, tf, iv in server_requests(program, chart_interval)]
    got = await asyncio.gather(*(service.history(sym, rng, iv) for _, sym, rng, iv in wanted), return_exceptions=True)
    out, envs = {}, []
    for (key, sym, _, _), r in zip(wanted, got, strict=True):
        if isinstance(r, DataError):
            raise DataError(r.kind, f"REQUEST {sym}: {r}") from None
        if isinstance(r, BaseException):
            raise r
        out[key] = r["data"]
        envs.append({"symbol": sym, "name": r.get("source"), "as_of": r.get("as_of"), "age_s": r.get("age_s"),
                     "stale": r.get("stale", False)})
    return out, envs
