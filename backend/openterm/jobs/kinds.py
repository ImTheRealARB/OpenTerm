"""Job kinds. A kind is a top-level function `fn(params, progress) -> dict` run inside a worker process.

`progress(fraction, message)` reports 0..1 and raises JobCancelled once the job was asked to stop. Heavy libraries are
imported inside `fn`, never at module level (the server imports this module to validate params).
"""

import os
import time
from collections.abc import Callable
from dataclasses import dataclass, field


class JobCancelled(Exception):
    pass


class BadParams(ValueError):
    pass


@dataclass(frozen=True)
class Kind:
    name: str
    version: str
    label: str
    fn: Callable[[dict, Callable[[float, str], None]], dict]
    validate: Callable[[dict], dict]
    time_limit_s: float = 300.0
    fingerprint: Callable[[dict], str] = field(default=lambda _params: "")
    internal: bool = False
    hash_view: Callable[[dict], dict] = field(default=lambda params: params)
    """The part of params that identifies the work (bt.run leaves out its display labels, e.g. data age)."""
    """Submitted only by the server (e.g. bt.run via /api/bt/run), never through POST /api/jobs."""


def _int(params: dict, key: str, lo: int, hi: int, default: int | None = None) -> int | None:
    v = params.get(key, default)
    if v is None:
        return None
    if isinstance(v, bool) or not isinstance(v, int) or not lo <= v <= hi:
        raise BadParams(f"{key.upper()} MUST BE AN INTEGER {lo}-{hi}")
    return v


# --- sleep: test / demo job (labelled TEST JOB) -----------------------------------------------------------------

SLEEP_KEYS = {"steps", "step_ms", "fail_at", "crash_at", "ignore_cancel", "tag"}


def validate_sleep(params: dict) -> dict:
    if not isinstance(params, dict):
        raise BadParams("PARAMS MUST BE AN OBJECT")
    extra = set(params) - SLEEP_KEYS
    if extra:
        raise BadParams(f"UNKNOWN PARAMS {', '.join(sorted(extra)).upper()}")
    out = {"steps": _int(params, "steps", 1, 10_000, 20), "step_ms": _int(params, "step_ms", 0, 600_000, 100)}
    for k in ("fail_at", "crash_at"):
        if (v := _int(params, k, 0, 10_000)) is not None:
            out[k] = v
    if "ignore_cancel" in params:
        if not isinstance(params["ignore_cancel"], bool):
            raise BadParams("IGNORE_CANCEL MUST BE TRUE OR FALSE")
        out["ignore_cancel"] = params["ignore_cancel"]
    if "tag" in params:
        if not isinstance(params["tag"], str) or len(params["tag"]) > 64:
            raise BadParams("TAG MUST BE A SHORT STRING")
        out["tag"] = params["tag"]
    return out


def sleep_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    steps, step_s = params["steps"], params["step_ms"] / 1000
    for i in range(steps):
        if params.get("crash_at") == i:
            os._exit(3)  # simulates a worker dying mid-job (tests)
        if params.get("fail_at") == i:
            raise RuntimeError(f"fail_at step {i}")
        time.sleep(step_s)
        if not params.get("ignore_cancel"):  # ignore_cancel: a job that never checks in (hard-cancel test)
            progress((i + 1) / steps, f"step {i + 1}/{steps}")
    return {"steps": steps, "step_ms": params["step_ms"]}


# --- bt.run: one backtest (Phase 12). Params are built by /api/bt/run; the data file hash is the fingerprint. ----

BT_KEYS = {"data_path", "data_sha", "rule", "code", "short", "engine", "config", "bars_per_year", "adjusted",
           "time_limit_s", "memory_limit_mb", "labels", "meta", "run_id", "structure", "stops",
           "script"}  # script: Phase 25 part 2, a strategy script (see bt/job.py script_signals)


def validate_bt(params: dict) -> dict:
    if not isinstance(params, dict) or set(params) - BT_KEYS or not {"data_path", "data_sha", "engine", "config",
                                                                     "run_id"} <= set(params):
        raise BadParams("BT.RUN PARAMS ARE BUILT BY /api/bt/run")
    if params["engine"] == "options":
        if params.get("rule") or params.get("code") or params.get("script") or not params.get("structure"):
            raise BadParams("BT.RUN OPTIONS NEEDS A STRUCTURE AND NO RULE, CODE OR SCRIPT")
    elif sum(bool(params.get(k)) for k in ("rule", "code", "script")) != 1:
        raise BadParams("BT.RUN NEEDS EXACTLY ONE OF RULE, CODE OR SCRIPT")
    return params


def bt_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..bt.job import run  # pandas loads here, in the worker

    return run(params, progress)


# --- bt.mc / bt.wf: validation of a stored run (Phase 12 step 6). Params are built by /api/bt/runs/{id}/mc|wf. ----

VAL_COMMON = {"run_id", "initial_cash", "bars_per_year", "equity", "trades", "labels"}
VAL_KEYS = {
    "bt.mc": VAL_COMMON | {"n_simulations", "n_bootstrap", "confidence", "seed"},
    "bt.wf": VAL_COMMON | {"n_windows"},
}


def validate_bt_val(kind: str):
    def validate(params: dict) -> dict:
        if not isinstance(params, dict) or set(params) != VAL_KEYS[kind]:
            raise BadParams(f"{kind.upper()} PARAMS ARE BUILT BY /api/bt/runs/{{id}}/{kind[3:]}")
        return params

    return validate


def bt_mc_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..bt.validate_job import monte_carlo  # pandas loads here, in the worker

    return monte_carlo(params, progress)


def bt_wf_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..bt.validate_job import walk_forward

    return walk_forward(params, progress)


KINDS: dict[str, Kind] = {
    "sleep": Kind("sleep", "1", "TEST JOB", sleep_job, validate_sleep),
    "bt.run": Kind("bt.run", "1", "BACKTEST", bt_job, validate_bt, time_limit_s=60.0,
                   fingerprint=lambda p: p["data_sha"], internal=True,
                   hash_view=lambda p: {k: v for k, v in p.items() if k != "labels"}),
    "bt.mc": Kind("bt.mc", "1", "MONTE CARLO", bt_mc_job, validate_bt_val("bt.mc"), time_limit_s=60.0, internal=True,
                  hash_view=lambda p: {k: v for k, v in p.items() if k != "labels"}),
    "bt.wf": Kind("bt.wf", "1", "WALK-FORWARD", bt_wf_job, validate_bt_val("bt.wf"), time_limit_s=60.0, internal=True,
                  hash_view=lambda p: {k: v for k, v in p.items() if k != "labels"}),
}


# --- Phase 26: bt.opt (the optimiser, built by POST /api/bt/opt) and bt.fwdsig (a forward test's signals, built by
# /api/bt/fwd). Both read a data file the server wrote, like bt.run. ------------------------------------------------------

OPT_KEYS = {"opt_id", "data_path", "data_sha", "short", "engine", "config", "bars_per_year", "adjusted", "memory_limit_mb",
            "labels", "meta", "stops", "template", "kind", "method", "fit", "seed", "n", "pop", "gen", "wf", "anchored", "budget"}


def validate_opt(params: dict) -> dict:
    need = {"opt_id", "data_path", "data_sha", "engine", "config", "template", "kind", "method", "fit", "seed", "budget", "meta"}
    if not isinstance(params, dict) or set(params) - OPT_KEYS or not need <= set(params):
        raise BadParams("BT.OPT PARAMS ARE BUILT BY /api/bt/opt")
    return params


def bt_opt_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..bt.opt_job import run  # pandas loads here, in the worker

    return run(params, progress)


def validate_fwdsig(params: dict) -> dict:
    from ..bt.fwd import (
        validate,  # pure module; imported lazily because it imports BadParams from here
    )

    return validate(params)


def bt_fwdsig_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..bt.fwd import signals_job

    return signals_job(params, progress)


KINDS["bt.opt"] = Kind("bt.opt", "1", "BT OPTIMISE", bt_opt_job, validate_opt, time_limit_s=3600.0,
                       fingerprint=lambda p: p["data_sha"], internal=True,
                       hash_view=lambda p: {k: v for k, v in p.items() if k != "labels"})
def validate_scan(params: dict) -> dict:
    from ..scanner.job import validate  # pure module; lazy because it imports BadParams from here

    return validate(params)


def scan_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..scanner.job import run  # pandas loads here, in the worker

    return run(params, progress)


# Phase 27: SCAN (built by POST /api/scan). The labels carry the data source note only: not part of the identity.
KINDS["scan.run"] = Kind("scan.run", "1", "SCAN", scan_job, validate_scan, time_limit_s=300.0, fingerprint=lambda p: p["data_sha"],
                         internal=True, hash_view=lambda p: {k: v for k, v in p.items() if k != "labels"})
def validate_cols(params: dict) -> dict:
    from ..scanner.job import validate_cols as v

    return v(params)


def cols_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..scanner.job import cols_run  # pandas loads here, in the worker

    return cols_run(params, progress)


# Indicator columns in WL / Q (`COLS=`, built by POST /api/scan/cols).
KINDS["scan.cols"] = Kind("scan.cols", "1", "INDICATOR COLUMNS", cols_job, validate_cols, time_limit_s=120.0,
                          fingerprint=lambda p: p["data_sha"], internal=True,
                          hash_view=lambda p: {k: v for k, v in p.items() if k != "labels"})
# Indicator alerts (Phase 27, smart_alerts.py): the scanner's evaluator on one symbol; its own kind so its on-done hook
# (fire the alert) is separate from SCAN's.
KINDS["alerts.ind"] = Kind("alerts.ind", "1", "INDICATOR ALERT", scan_job, validate_scan, time_limit_s=60.0,
                           fingerprint=lambda p: p["data_sha"], internal=True)


def validate_script_alert(params: dict) -> dict:
    from ..script.jobs import validate_alert

    return validate_alert(params)


def script_alert_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..script.jobs import alert  # the pure script engine (no pandas)

    return alert(params, progress)


# Script alerts checked by the server (Phase 25 part 2, script_alerts.py): the alert's script on one symbol's daily bars.
KINDS["alerts.script"] = Kind("alerts.script", "1", "SCRIPT ALERT", script_alert_job, validate_script_alert,
                              time_limit_s=60.0, fingerprint=lambda p: p["data_sha"], internal=True)
KINDS["bt.fwdsig"] = Kind("bt.fwdsig", "1", "FORWARD TEST", bt_fwdsig_job, validate_fwdsig, time_limit_s=60.0, internal=True,
                          fingerprint=lambda p: p["data_sha"])


# --- Phase 15: risk.run / opt.run / attr.run. Params are built by POST /api/quant/{fn} (spec decision B): the server fetches the bars and writes
# a content-addressed data file; the job reads it (numpy / scipy load in the worker only). ----------------------------------------------------

QUANT_KEYS = {
    "risk.run": {"name", "base", "positions", "range", "bench", "conf", "hor", "mixed_ccy"},
    "opt.run": {"name", "base", "positions", "method", "cap", "lookback", "rf", "tc", "range", "mixed_ccy"},
    "attr.run": {"name", "base", "positions", "bench", "range", "sector_of", "sector_problem", "bench_weights", "vals", "mixed_ccy"},
    "fact.run": {"name", "base", "symbol", "positions", "range", "mixed_ccy", "non_us", "factor_label"},
    "ql.run": {"calc", "symbols", "range", "h", "hor", "conf", "buckets", "date", "bench", "win", "est", "sr", "n", "t", "skew", "kurt",
               "trial_sr_std"},
    "alpha.scan": {"universe", "symbols", "range", "family", "h", "failed", "synthetic"},
    "corr.regime": {"symbols", "win", "edge", "range"},
}
QUANT_FN = {"alpha.scan": "alpha", "corr.regime": "regime"}
NEEDS_POSITIONS = {"risk.run", "opt.run", "attr.run"}
QUANT_COMMON = {"data_path", "data_sha", "labels", "not_runnable"}


def validate_quant(kind: str):
    def validate(params: dict) -> dict:
        if not isinstance(params, dict) or set(params) - QUANT_KEYS[kind] - QUANT_COMMON:
            raise BadParams(f"{kind.upper()} PARAMS ARE BUILT BY /api/quant/{QUANT_FN.get(kind, kind.split('.')[0])}")
        needs = {"data_path", "data_sha"} | ({"positions"} if kind in NEEDS_POSITIONS else set())
        if kind == "ql.run" and params.get("calc") == "DSR":
            needs = set()  # the deflated Sharpe is closed form: no bars
        if not params.get("not_runnable") and not needs <= set(params):
            raise BadParams(f"{kind.upper()} NEEDS {', '.join(sorted(needs))}")
        return params

    return validate


def risk_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..quantjobs.risk import run  # numpy / scipy load here, in the worker

    return run(params, progress)


def opt_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..quantjobs.opt import run

    return run(params, progress)


def attr_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..quantjobs.attr import run

    return run(params, progress)


def fact_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..quantjobs.fact import run

    return run(params, progress)


def ql_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..quantjobs.ql import run

    return run(params, progress)


def alpha_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..quantjobs.alpha import run

    return run(params, progress)


def regime_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..quantjobs.regime import run

    return run(params, progress)


def _quant_kind(name: str, label: str, fn, time_limit_s: float = 300.0) -> Kind:
    return Kind(name, "1", label, fn, validate_quant(name), time_limit_s=time_limit_s, internal=True, fingerprint=lambda p: p.get("data_sha", ""),
                hash_view=lambda p: {k: v for k, v in p.items() if k != "labels"})


KINDS["risk.run"] = _quant_kind("risk.run", "RISK", risk_job)
KINDS["opt.run"] = _quant_kind("opt.run", "PORT OPT", opt_job)
KINDS["attr.run"] = _quant_kind("attr.run", "PORT ATTR", attr_job)
KINDS["fact.run"] = _quant_kind("fact.run", "FACT", fact_job)
KINDS["ql.run"] = _quant_kind("ql.run", "QL", ql_job)
KINDS["alpha.scan"] = _quant_kind("alpha.scan", "ALPHA", alpha_job, time_limit_s=240.0)
KINDS["corr.regime"] = _quant_kind("corr.regime", "CORR REGIME", regime_job)


# --- JRNL Shadow Account (journal.shadow). Params are built by POST /api/journal/shadow: the server fetched the bars and wrote the data file. ----

SHADOW_KEYS = {"data_path", "data_sha", "trips", "rule", "engine", "currency", "config", "bars_per_year", "skipped", "labels"}


def validate_shadow(params: dict) -> dict:
    if not isinstance(params, dict) or set(params) != SHADOW_KEYS:
        raise BadParams("JOURNAL.SHADOW PARAMS ARE BUILT BY /api/journal/shadow")
    if not params["trips"]:
        raise BadParams("JOURNAL.SHADOW NEEDS AT LEAST ONE ROUND TRIP")
    return params


def journal_shadow_job(params: dict, progress: Callable[[float, str], None]) -> dict:
    from ..journal.shadow import run  # pandas loads here, in the worker

    return run(params, progress)


KINDS["journal.shadow"] = Kind("journal.shadow", "1", "SHADOW ACCOUNT", journal_shadow_job, validate_shadow, time_limit_s=120.0, internal=True,
                               fingerprint=lambda p: p.get("data_sha", ""), hash_view=lambda p: {k: v for k, v in p.items() if k != "labels"})
