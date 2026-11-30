"""Running a script on the SERVER (Phase 25 part 2): the small rules BT, SCAN and server-side alerts share.

Pure standard library (no pandas, no FastAPI), so both the server process and the job workers can import it.
Several functions here are Python copies of the browser's rules, so a script behaves the same in both places:

  inputs_from_raw      frontend/src/script/inputArgs.ts  inputsFromRaw   (positional `NAME(14,70)` inputs)
  request_range        frontend/src/script/liveBar.ts    requestRange    (which history a `request(...)` needs)
  messages_to_fire     frontend/src/script/liveBar.ts    messagesToFire  (what an alert fires on the newest bar)
  find_condition       frontend/src/script/liveBar.ts    findCondition
  run_error_text       frontend/src/script/liveBar.ts    runErrorText
  compile_error_text   frontend/src/script/liveBar.ts    compileErrorText
"""

from __future__ import annotations

import math
import re

from .names import TIMEFRAMES

_TRUE = {"true", "1", "on", "yes"}
_FALSE = {"false", "0", "off", "no"}
_NUM_RE = re.compile(r"^\s*[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?\s*$", re.IGNORECASE)

# Timeframes a server-side run can fetch from the history API, mapped to its interval word.
SERVER_INTERVALS = {"1D": "1d", "1W": "1wk", "1M": "1mo"}

# How a script name and its positional inputs are written: `RSI_BANDS` or `RSI_BANDS(14,70)`.
SCRIPT_ARG_RE = re.compile(r"^([A-Za-z0-9][A-Za-z0-9_.-]{0,31})(?:\((.*)\))?$")


def inputs_from_raw(defs: list[dict], raw: list[str]) -> tuple[dict, list[str]]:
    """Raw positional text (in the order of the script's input.* calls) -> (typed values by input title, problems).
    An empty slot keeps the script's default. A bad value is reported, never guessed (same rules as inputArgs.ts)."""
    values: dict = {}
    errors: list[str] = []
    if len(raw) > len(defs):
        errors.append(f"TOO MANY INPUTS: THE SCRIPT HAS {len(defs)}, YOU GAVE {len(raw)}")
    for i, d in enumerate(defs):
        if i >= len(raw) or raw[i] == "":
            continue
        text = raw[i]
        title = d["title"]
        if d["kind"] in ("int", "float"):
            # like JavaScript's Number(text): a plain decimal (spaces around it allowed); anything else is not a number
            if not _NUM_RE.match(text) or not math.isfinite(float(text)):
                errors.append(f"{title.upper()} NEEDS A NUMBER")
            else:
                values[title] = float(text)
        elif d["kind"] == "bool":
            t = text.lower()
            if t in _TRUE:
                values[title] = True
            elif t in _FALSE:
                values[title] = False
            else:
                errors.append(f"{title.upper()} NEEDS TRUE OR FALSE")
        else:
            values[title] = text
    return values, errors


def parse_script_arg(text: str) -> tuple[str, list[str]] | None:
    """`NAME` or `NAME(14,70)` -> (upper-case name, raw positional inputs), or None when it is not that shape."""
    m = SCRIPT_ARG_RE.match(text.strip())
    if not m:
        return None
    inner = m.group(2)
    raw = [] if inner is None or inner.strip() == "" else [p.strip() for p in inner.split(",")]
    return m.group(1).upper(), raw


def request_range(timeframe: str) -> tuple[str, str] | None:
    """(history range, interval) for one `request(...)` timeframe in a server-side ALERT, or None when it cannot be fetched."""
    return {"1D": ("1Y", "1d"), "1W": ("5Y", "1wk"), "1M": ("10Y", "1mo")}.get(timeframe)


def server_interval(timeframe: str) -> str | None:
    """The history interval for a request timeframe on the server (daily, weekly or monthly only), else None."""
    return SERVER_INTERVALS.get(TIMEFRAMES.get(timeframe, timeframe))


def find_condition(conds: list[dict], want: str) -> str | None:
    """The condition whose title equals `want` ignoring case and outer spaces (the user types it), or None."""
    w = want.strip().lower()
    for c in conds:
        if c["title"].strip().lower() == w:
            return c["title"]
    return None


def no_condition_text(want: str, script: str, conds: list[dict]) -> str:
    have = ", ".join(c["title"] for c in conds) if conds else "NONE"
    return f'NO CONDITION "{want}" IN {script} (HAS: {have})'


def messages_to_fire(result: dict, cond: str | None, bar: int) -> list[str]:
    """The messages an alert fires for bar `bar` of a finished run.
    cond None = the script's own `alert(...)` calls on that bar. A title = that alertcondition when it is 1 on that bar
    (its message, else its title)."""
    if bar < 0:
        return []
    if cond is None:
        return [a["message"] for a in result["alerts"] if a["bar"] == bar]
    for c in result["conditions"]:
        if c["title"] == cond:
            return [c["message"] or c["title"]] if bar < len(c["values"]) and c["values"][bar] == 1 else []
    return []


def run_error_text(e: dict) -> str:
    """A run error as one line: `SCRIPT ERROR AT BAR 12: DIVISION BY ZERO (LINE 4)`."""
    at = "" if e.get("bar") is None else f" AT BAR {e['bar']}"
    return f"SCRIPT ERROR{at}: {e['msg']} (LINE {e.get('line', 0)})"


def compile_error_text(script: str, e: dict) -> str:
    """The first compile error as one line: `SCRIPT NAME DOES NOT COMPILE: LINE 3:5 EXPECTED )`."""
    return f"SCRIPT {script} DOES NOT COMPILE: LINE {e['line']}:{e['col']} {e['msg']}"


def newest_values(result: dict, limit: int = 6) -> dict:
    """The newest value of the script's first `limit` titled plots (what SCAN shows next to a match)."""
    out: dict = {}
    for p in result["plots"]:
        if p["kind"] != "plot" or not p.get("title") or p["title"] in out:
            continue
        vals = p.get("values") or []
        out[p["title"]] = vals[-1] if vals else None
        if len(out) >= limit:
            break
    return out
