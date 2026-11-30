"""The `bt.run` job, run inside a job worker: data file -> frames -> signals -> engine -> a JSON-ready run.

The server already fetched the bars (router, cache, fixtures) and wrote them to a content-addressed data file; the
job params carry its path and hash. Nothing here touches the network.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from pathlib import Path

import msgpack

HEADLINE = "HISTORICAL SIMULATION, NOT A FORECAST"


def _num(v):
    if isinstance(v, bool) or v is None:
        return v
    if isinstance(v, int | float):
        f = float(v)
        return None if not math.isfinite(f) else (int(v) if isinstance(v, int) else f)
    try:  # numpy scalars
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def scalar_metrics(m: dict) -> dict:
    out = {}
    for k, v in m.items():
        if isinstance(v, str):
            out[k] = v
        elif not isinstance(v, dict | list | tuple):
            n = _num(v)
            if n is not None or v is None or (isinstance(v, float) and not math.isfinite(v)):
                out[k] = n
    return out


def drop_undefined_sortino(m: dict, equity, cash: float) -> dict:
    """Sortino divides by the RMS of losing bars. With no losing bar Vibe's `calc_metrics` divides by 1e-10 instead and
    reports ~1e8 (kept as is: the cross-check fixtures hold that number), which `BT OPT FIT=SORTINO` then ranks first. Here
    the metrics of a run leave the worker: a run with no losing bar has NO Sortino (None), not a huge one (audit H-23)."""
    from .metrics import period_returns

    r = period_returns(equity, cash).fillna(0.0)  # the same bar returns calc_metrics uses, first bar measured from cash
    if "sortino" in m and not bool((r < 0).any()):
        m["sortino"] = None
    return m


def tail_risk(equity) -> dict:
    """Historical one-bar VaR 95 and ES 95 of the equity curve's bar returns (spec decision H), as returns:
    VaR = the 5th percentile (linear interpolation), ES = the mean of the returns at or below it. None under 20 bars."""
    r = equity.pct_change(fill_method=None).dropna()
    if len(r) < 20:
        return {"var_95": None, "es_95": None}
    var = float(r.quantile(0.05))
    return {"var_95": _num(var), "es_95": _num(float(r[r <= var].mean()))}


def _epoch(ts) -> int:
    return int(ts.value // 1_000_000_000)


def option_signals(code: str, st: dict) -> list[dict]:
    """The OSA structure as trade instructions: open on `open_date`, close every leg on `close_date` when one is given."""
    legs = [{"type": str(g["type"]).lower(), "strike": float(g["strike"]), "expiry": str(g["expiry"]), "qty": g["qty"]}
            for g in st["legs"]]
    out = [{"date": str(st["open_date"]), "action": "open", "underlying": code, "legs": legs}]
    if st.get("close_date"):
        out.append({"date": str(st["close_date"]), "action": "close", "underlying": code,
                    "legs": [{k: g[k] for k in ("type", "strike", "expiry")} for g in legs]})
    return out


def _run_options(params: dict, data_map: dict, adjusted: bool, progress: Callable[[float, str], None]) -> dict:
    from .engines.options_portfolio import run_options_backtest

    (code,) = data_map
    progress(0.35, "SIMULATING")
    res = run_options_backtest(dict(params["config"]), data_map, option_signals(code, params["structure"]),
                               bars_per_year=params.get("bars_per_year"))
    progress(0.9, "WRITING RESULT")
    cash = float(params["config"].get("initial_cash", 100_000))
    eq = res.equity_series
    close = data_map[code]["close"].reindex(eq.index)
    bench_eq = cash * (1 + close.pct_change(fill_method=None).fillna(0.0)).cumprod()
    trades = [{
        "symbol": f"{t['code']} {str(t['option_type'])[:1].upper()}{t['strike']:g} {t['expiry']}",
        "direction": 1 if t["qty"] > 0 else -1, "entry_time": t["entry_date"], "exit_time": t["timestamp"],
        "entry_price": None, "exit_price": _num(t["price"]), "size": _num(abs(t["qty"])), "pnl": _num(t["pnl"]),
        "pnl_pct": None, "commission": None, "holding_bars": None, "exit_reason": t["side"],
    } for t in res.trades]
    labels = dict(params["labels"])
    labels["model"] = res.label
    labels["prices"] = "ADJ" if adjusted else "RAW"
    return {
        "run_id": params["run_id"],
        "metrics": {**scalar_metrics(res.metrics), **tail_risk(eq)},
        "equity": [[_epoch(ts), round(float(v), 4)] for ts, v in eq.items()],
        "benchmark": [[_epoch(ts), round(float(v), 4)] for ts, v in bench_eq.items()],
        "trades": trades,
        "labels": labels,
    }


def intraday_days(bars_by_symbol: dict | None) -> dict:
    """FILL=INTRABAR (Phase 26): intraday bars -> {symbol: {local day: [(high, low), ...] in time order}}, the shape
    `stops.decide` reads. The day is taken in the exchange's own zone, like `frames.from_bars` does for daily bars."""
    import numpy as np
    import pandas as pd

    out: dict = {}
    for sym, b in (bars_by_symbol or {}).items():
        if not b or not b.get("t"):
            continue
        t = pd.to_datetime(np.asarray(b["t"], dtype="int64"), unit="s", utc=True)
        if b.get("tz"):
            t = t.tz_convert(b["tz"])
        days = t.tz_localize(None).floor("D")
        per: dict = {}
        for d, h, low in zip(days, b["h"], b["l"], strict=True):
            if h is not None and low is not None:
                per.setdefault(d, []).append((float(h), float(low)))
        out[sym] = per
    return out


def load_data(params: dict) -> tuple[dict, dict, bool]:
    """The job's data file -> (payload, data_map of bar frames, adjusted?). Shared by bt.run, bt.opt and bt.fwdsig."""
    from . import frames

    payload = msgpack.unpackb(Path(params["data_path"]).read_bytes(), raw=False)
    raw = {s: frames.from_bars(b) for s, b in payload["bars"].items()}
    adjusted = bool(params.get("adjusted", True)) and all(
        "adj_close" in f.columns and f["adj_close"].notna().any() for f in raw.values())
    data_map = {s: frames.adjusted(f) if adjusted else f for s, f in raw.items()}
    empty = [s for s, f in data_map.items() if len(f) < 2]
    if empty:
        raise ValueError(f"NOT ENOUGH BARS FOR {', '.join(empty)}")
    return payload, data_map, adjusted


def stops_config(params: dict, payload: dict) -> dict | None:
    """`backtest(stops=...)` from the job params (STOP= / TARGET= / FILL=INTRABAR), or None when the run has no exits."""
    st = params.get("stops")
    if not st:
        return None
    return {"stop": st.get("stop"), "target": st.get("target"),
            "intraday": intraday_days(payload.get("intraday")) if st.get("intrabar") else None}


def _frame_cols(f) -> dict:
    """A bar frame -> the script engine's columns. `t` is the frame's (exchange-local) day as epoch seconds, the same for the
    traded symbol and every requested series, so `request(...)` lines bars up by day."""
    import pandas as pd

    t = ((f.index - pd.Timestamp(0)) // pd.Timedelta(seconds=1)).tolist()  # unit-safe (the index may not be in ns)
    return {"o": f["open"].tolist(), "h": f["high"].tolist(), "l": f["low"].tolist(), "c": f["close"].tolist(),
            "v": f["volume"].tolist(), "t": t}


def script_signals(script: dict, data_map: dict, request_bars: dict | None, adjusted: bool) -> dict:
    """Phase 25 part 2: {symbol: target position Series} from a strategy script, run on the SAME (adjusted or raw) bars the
    engine fills on. The script's position for bar i (+1 / -1 / 0, set while bar i runs) acts at bar i+1's open, exactly
    like a rule's signal. A run error stops the whole run with the script's own error text: never a partial signal."""
    import pandas as pd

    from ..script.jobs import ScriptJobError, run_on_cols
    from . import frames

    requests = {}
    for key, b in (request_bars or {}).items():  # requested series get the same price treatment as the traded bars
        f = frames.from_bars(b)
        has_adj = "adj_close" in f.columns and f["adj_close"].notna().any()
        requests[key] = _frame_cols(frames.adjusted(f) if adjusted and has_adj else f)
    out = {}
    for sym, f in data_map.items():
        try:
            result = run_on_cols(script, _frame_cols(f), requests)
        except ScriptJobError as e:
            raise ValueError(f"{sym}: {e}") from None
        pos = [0.0 if p is None else float(p) for p in result["strategy"]["position"]]
        out[sym] = pd.Series(pos, index=f.index, dtype=float)
    return out


def signals_for(rule: str | None, code: str | None, data_map: dict, short: bool) -> dict:
    """{symbol: signal Series} from a rule or from Python strategy code (run in the sandbox). Raises with a readable
    message when the strategy returns nothing usable."""
    import pandas as pd

    from . import rules, sandbox

    if not rule and not code:  # a script run (Phase 25 part 2) has neither: only bt.run knows how to run its script
        raise ValueError("THIS RUN USES A SCRIPT: RUN IT AGAIN WITH BT ... SCRIPT=NAME (FORWARD TESTS AND OPT TAKE RULES OR CODE)")
    if rule:
        return rules.signals(rules.parse(rule), data_map, short=short)
    engine_obj = sandbox.load(code)
    signal_map = engine_obj.generate({s: f.copy() for s, f in data_map.items()})
    if not isinstance(signal_map, dict):
        raise ValueError(f"generate() MUST RETURN A DICT OF SERIES, GOT {type(signal_map).__name__}")  # noqa: TRY004 - same type as before the move
    signal_map = {s: v for s, v in signal_map.items() if s in data_map and isinstance(v, pd.Series)}
    if not signal_map:
        raise ValueError("NO SIGNALS: generate() returned no Series for the loaded symbols")
    return signal_map


def run(params: dict, progress: Callable[[float, str], None]) -> dict:
    from . import frames, limits, stops
    from .engine import backtest

    progress(0.05, "LOADING DATA")
    payload, data_map, adjusted = load_data(params)

    if params["engine"] == "options":
        return _run_options(params, data_map, adjusted, progress)

    progress(0.15, "SIGNALS")
    with limits.memory_cap(int(params.get("memory_limit_mb", 1024))):
        if params.get("script"):
            signal_map = script_signals(params["script"], data_map, payload.get("requests"), adjusted)
        else:
            signal_map = signals_for(params.get("rule"), params.get("code"), data_map, bool(params.get("short")))

        progress(0.35, "SIMULATING")
        bench_ret, bench_meta = None, None
        if payload.get("bench"):
            b = frames.from_bars(payload["bench"])
            b = frames.adjusted(b) if adjusted else b
            close = b["close"]
            bench_ret = close.pct_change(fill_method=None).fillna(0.0)
            lo = min(f.index.min() for f in data_map.values())
            hi = max(f.index.max() for f in data_map.values())
            window = close.loc[(close.index >= lo) & (close.index <= hi)]
            if len(window) >= 2:
                bench_meta = {"benchmark_ticker": payload.get("bench_symbol"),
                              "benchmark_return": float(window.iloc[-1] / window.iloc[0] - 1)}
        stops_cfg = stops_config(params, payload)
        res = backtest(data_map, signal_map, params["config"], engine=params["engine"],
                       bars_per_year=params.get("bars_per_year"), bench_ret=bench_ret, benchmark_metadata=bench_meta,
                       stops=stops_cfg)

    progress(0.9, "WRITING RESULT")
    cash = float(params["config"].get("initial_cash", 100_000))
    bench_eq = cash * (1 + res.benchmark).cumprod()
    trades = [{
        "symbol": t.symbol, "direction": int(t.direction), "entry_time": t.entry_time.strftime("%Y-%m-%d"),
        "exit_time": t.exit_time.strftime("%Y-%m-%d"), "entry_price": _num(t.entry_price),
        "exit_price": _num(t.exit_price), "size": _num(t.size), "pnl": _num(t.pnl), "pnl_pct": _num(t.pnl_pct),
        "commission": _num(t.commission), "holding_bars": _num(t.holding_bars), "exit_reason": t.exit_reason,
    } for t in res.trades]
    labels = dict(params["labels"])
    labels["prices"] = "ADJ" if adjusted else "RAW"
    if res.extra.get("stops") is not None:
        st = params["stops"]
        labels["stops"] = stops.label(st.get("stop"), st.get("target"), bool(st.get("intrabar")), res.extra["stops"],
                                      payload.get("intraday_note", ""))
    if params.get("adjusted", True) and not adjusted:
        labels["data_note"] = (labels.get("data_note", "") + " RAW CLOSES: NO ADJUSTED CLOSES FROM THE SOURCE").strip()
    return {
        "run_id": params["run_id"],
        "metrics": {**drop_undefined_sortino(scalar_metrics(res.metrics), res.equity, cash), **tail_risk(res.equity)},
        "equity": [[_epoch(ts), round(float(v), 4)] for ts, v in res.equity.items()],
        "benchmark": [[_epoch(ts), round(float(v), 4)] for ts, v in bench_eq.items()],
        "trades": trades,
        "labels": labels,
    }
