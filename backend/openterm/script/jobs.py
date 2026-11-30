"""Running a script inside a JOB WORKER (Phase 25 part 2): SCAN with `SCRIPT=` and server-side script alerts.

Pure standard library like the rest of this package (no pandas), so it is cheap to import in a worker. BT uses
`run_on_cols` from `bt/job.py`, where the bars are the backtester's (adjusted) frames.

Every caller passes the same `script` dict, built by the server (`script_server.prepare`):
    {"name": "RSI_X", "source": "<script text>", "inputs": {title: value}, "timeframe": "1D", "cond": "title" | None}
`cond` is used only by alerts and SCAN (None = the script's own `alert(...)` calls).
"""

from __future__ import annotations

import datetime as dt
from collections.abc import Callable
from pathlib import Path
from zoneinfo import ZoneInfo

from . import ScriptCompileError, compile_script
from .host import compile_error_text, messages_to_fire, newest_values, run_error_text


class ScriptJobError(ValueError):
    """A script that cannot run here; the text is shown to the user as it is."""


def run_on_cols(script: dict, cols: dict, requests: dict | None) -> dict:
    """Compile and run the script over one symbol's columns. A compile or run error raises ScriptJobError with the
    same one-line text the browser shows: a half-run script never produces a partial answer."""
    try:
        program = compile_script(script["source"])
    except ScriptCompileError as e:
        raise ScriptJobError(compile_error_text(script["name"], e.errors[0])) from None
    result = program.run(cols, script.get("inputs") or {}, requests or {}, script.get("timeframe") or "1D")
    if result.get("error"):
        raise ScriptJobError(run_error_text(result["error"]))
    return result


def cols_of(bars: dict) -> dict:
    """The router's columnar bars -> the engine's columns (o h l c v t). Missing volume (an index) stays na, never 0."""
    return {"o": bars["o"], "h": bars["h"], "l": bars["l"], "c": bars["c"], "v": bars.get("v"), "t": bars["t"]}


def bar_date(bars: dict, i: int) -> str:
    """The exchange-local date of bar i (`YYYY-MM-DD`), like `frames.from_bars` dates a daily bar."""
    zone = ZoneInfo(bars.get("tz") or "UTC")
    return dt.datetime.fromtimestamp(bars["t"][i], zone).date().isoformat()


def check_newest(script: dict, bars: dict, requests: dict | None) -> dict:
    """What an alert or a scan sees on the NEWEST bar: the messages that fire there, the newest plot values, the bar."""
    result = run_on_cols(script, cols_of(bars), requests)
    last = len(bars["c"]) - 1
    return {"messages": messages_to_fire(result, script.get("cond"), last), "values": newest_values(result),
            "bar_t": bars["t"][last], "date": bar_date(bars, last), "close": bars["c"][last]}


def _load(params: dict) -> dict:
    import msgpack

    return msgpack.unpackb(Path(params["data_path"]).read_bytes(), raw=False)


def scan(params: dict, progress: Callable[[float, str], None]) -> dict:
    """`scan.run` with a script: one row per symbol, matched = the condition (or an alert(...) call) on its newest bar.
    A symbol the script fails on is `valid: false` with the script's error text (never a silent miss)."""
    payload = _load(params)
    script = params["script"]
    requests = payload.get("requests") or {}
    rows, terms = [], []
    bars = payload["bars"]
    for k, (sym, b) in enumerate(bars.items()):
        if len(b.get("c") or []) < 2:
            rows.append({"symbol": sym, "matched": False, "valid": False, "date": None, "close": None, "values": {},
                         "note": "NO BARS"})
            continue
        try:
            got = check_newest(script, b, requests)
        except ScriptJobError as e:
            rows.append({"symbol": sym, "matched": False, "valid": False, "date": None, "close": None, "values": {},
                         "note": str(e)})
            continue
        for t in got["values"]:
            if t not in terms:
                terms.append(t)
        rows.append({"symbol": sym, "matched": bool(got["messages"]), "valid": True, "date": got["date"],
                     "close": got["close"], "values": got["values"], "note": "; ".join(got["messages"])})
        if k % 25 == 0:
            progress(0.1 + 0.85 * k / max(1, len(bars)), f"{k} OF {len(bars)}")
    failed = params.get("failed") or {}
    rows += [{"symbol": s, "matched": False, "valid": False, "date": None, "close": None, "values": {}, "note": f"NO DATA: {e}"}
             for s, e in failed.items()]
    rows.sort(key=lambda r: (not r["matched"], not r["valid"], r["symbol"]))
    return {"rule": params["rule"], "terms": terms, "rows": rows, "matched": sum(r["matched"] for r in rows),
            "checked": sum(r["valid"] for r in rows), "failed": len(failed), "labels": params.get("labels") or {}}


ALERT_KEYS = {"data_path", "data_sha", "script", "symbol", "alert_id"}


def validate_alert(params: dict) -> dict:
    from ..jobs.kinds import BadParams

    if not isinstance(params, dict) or set(params) != ALERT_KEYS:
        raise BadParams("ALERTS.SCRIPT PARAMS ARE BUILT BY THE SERVER'S SCRIPT ALERT CHECK")
    return params


def alert(params: dict, progress: Callable[[float, str], None]) -> dict:
    """`alerts.script`: run the alert's script on the symbol's complete daily bars. A script error is an ANSWER here
    (`error`), so the server can show it next to the alert instead of a failed job."""
    payload = _load(params)
    bars = payload["bars"][params["symbol"]]
    if len(bars.get("c") or []) < 2:
        return {"error": "NO COMPLETE DAILY BARS"}
    try:
        return check_newest(params["script"], bars, payload.get("requests") or {})
    except ScriptJobError as e:
        return {"error": str(e)}
