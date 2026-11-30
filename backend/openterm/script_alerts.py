"""Server-side script alerts (Phase 25 part 2): `ALRT AAPL SCRIPT=NAME [COND="title"]` with the browser closed.

The alert LIST stays where part 1 keeps it (`script_routes.py`, kv `scriptalerts`). Each alert now has a `side`:
  server   checked here every `CHECK_EVERY_MIN` minutes (and right after it is made), on COMPLETE daily bars
  browser  the part 1 runner in an open tab (`frontend/src/script/liveAlerts.ts`), on live ticks
An alert without a side was made under part 1 and stays `browser`.

How a server check works (the same rules as the browser runner and as indicator alerts):
  1. the server compiles the script (pure Python), fetches 1Y of daily bars (+ any `request(...)` series) and drops today's
     still-forming bar (`smart_alerts.drop_forming`);
  2. a job worker runs the script (`alerts.script`, `script/jobs.py`): the messages that fire on the NEWEST complete bar;
  3. this module's hook decides (`decide`): the FIRST check only records its bar ("already true when made" never fires),
     a later newer bar with a message fires ONCE for that bar, through DELIVERY. Fixture mode and stale bars never fire.
Script alerts keep running after they fire (one fire per bar), unlike indicator alerts, which trigger once.

The server's state per alert is kept apart from the list (kv `scriptalert:<id>`), so a check never rewrites the list.
"""

from __future__ import annotations

import asyncio
import logging
import time
from types import SimpleNamespace

import orjson

from .errors import DataError
from .redact import redact
from .userdata import UserDataError

log = logging.getLogger("openterm.scriptalerts")

CHECK_EVERY_MIN = 15  # the same pace as indicator alerts (smart_alerts.CHECK_EVERY_MIN)
STATE = "scriptalert:"  # kv key prefix of the server's state for one alert
RANGE = "1Y"  # daily history a check runs on, like the browser runner (liveBar.requestRange "1D")


# --- pure -----------------------------------------------------------------------------------------------------------------


def decide(state: dict, result: dict, now: float, fixtures: bool) -> tuple[dict, list[str]]:
    """One check's answer -> (the alert's new server state, the messages to send now; [] = send nothing).

    `result` is the job's answer: {bar_t, date, messages, values} or {error}. The state remembers `base_t` (the newest bar
    at the FIRST check: never fired, the browser's "already true at start" rule) and `fired_t` (the last bar fired), so
    every bar fires at most once however often it is checked."""
    st = {**state, "checked": now}
    if result.get("error"):
        st["note"] = f"NOT CHECKED: {result['error']}"
        return st, []
    bar_t, date, msgs = result["bar_t"], result["date"], result.get("messages") or []
    st.update(bar=date, values=result.get("values") or {})
    if st.get("base_t") is None:
        st["base_t"] = bar_t
        st["note"] = f"WATCHING FROM {date}" + (" (ALREADY TRUE THEN: NOT FIRED)" if msgs else "")
        return st, []
    if bar_t <= st["base_t"] or bar_t == st.get("fired_t"):
        return st, []  # no new complete bar: the note ("WATCHING FROM ..." / "FIRED ON ...") still says what happened
    if not msgs:
        st["note"] = f"CHECKED {date}: NOTHING TO FIRE"
        return st, []
    if fixtures:
        st["note"] = f"FIRES ON {date} BUT FIXTURE MODE: NOT SENT"
        return st, []
    st.update(fired_t=bar_t, fired_at=now, fired_bar=date, note=f"FIRED ON {date}: {'; '.join(msgs)}")
    return st, msgs


# --- storage --------------------------------------------------------------------------------------------------------------


async def states(db) -> dict[int, dict]:
    """{alert id: server state} for every alert the server has checked."""
    async with db.execute("SELECT key, value FROM kv WHERE key LIKE ?", (STATE + "%",)) as cur:
        return {int(k[len(STATE):]): orjson.loads(v) for k, v in await cur.fetchall()}


async def _save_state(db, aid: int, st: dict) -> None:
    await db.execute("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                     (f"{STATE}{aid}", orjson.dumps(st)))
    await db.commit()


async def forget(db, aid: int) -> None:
    """The alert was deleted: its server state goes too (ids are never reused)."""
    await db.execute("DELETE FROM kv WHERE key=?", (f"{STATE}{aid}",))
    await db.commit()


async def _alert(db, aid: int) -> dict | None:
    from .script_routes import read_alerts

    return next((a for a in (await read_alerts(db))["alerts"] if a["id"] == aid), None)


# --- the check --------------------------------------------------------------------------------------------------------------


def _hook(app) -> None:
    jobs = app.state.jobs
    if "alerts.script" in jobs.on_done:
        return

    async def on_done(job: dict, result: dict) -> dict:
        from . import delivery

        aid = job["params"]["alert_id"]
        db = app.state.userdata.db
        a = await _alert(db, aid)
        if a is None or a.get("side") != "server":
            return {"applied": False}  # deleted (or moved to the browser) while the job ran
        st, msgs = decide((await states(db)).get(aid, {}), result, time.time(), app.state.settings.openterm_fixtures)
        await _save_state(db, aid, st)
        if msgs:
            hub = getattr(app.state, "hub", None)
            if hub is not None:
                hub.broadcast(["A", "script", aid])
            subject = f"ALERT {a['symbol']} SCRIPT={a['script']}" + (f' COND="{a["cond"]}"' if a.get("cond") else "")
            body = f"{subject}\n" + "\n".join(msgs) + f"\nDaily bar of {st['fired_bar']}. Checked by the OpenTerm server."
            delivery.spawn(app, "alert", f"SC{aid}", subject, body, {"kind": "script"})
        return {"applied": True, "fired": bool(msgs)}

    jobs.on_done["alerts.script"] = on_done


async def check_one(app, a: dict) -> dict:
    """Compile the script, fetch the complete daily bars and submit the run (the hook applies the answer). Raises
    UserDataError (script, inputs, condition) or DataError (bars) with a reason the caller shows next to the alert."""
    from . import script_server
    from .api import bt_of
    from .smart_alerts import drop_forming

    _hook(app)
    db = app.state.userdata.db
    name, source = await script_server.load_source(db, a["script"])
    program, script = script_server.prepare(name, source, None, "1D", a.get("cond"))
    service = app.state.service
    env = await service.history(a["symbol"], RANGE, "1d")
    reqs, envs = await script_server.fetch_requests(service, program, RANGE, "1D", per_timeframe=True)
    stale = [e["symbol"] for e in [{"symbol": a["symbol"], "stale": env.get("stale")}, *envs] if e.get("stale")]
    if stale:  # never fire (or stay quiet) on bars older than the cache allows, like indicator alerts (audit H-10)
        raise DataError("unavailable", f"{', '.join(stale)} DAILY BARS ARE STALE: NOT CHECKED")
    now = time.time()
    payload = {"bars": {a["symbol"]: drop_forming(env["data"], now)},
               "requests": {k: drop_forming(v, now) for k, v in reqs.items()}}
    sha, path = await asyncio.to_thread(bt_of(SimpleNamespace(app=app)).write_data, payload)
    return await app.state.jobs.submit("alerts.script", {"data_path": str(path), "data_sha": sha, "script": script,
                                                         "symbol": a["symbol"], "alert_id": a["id"]}, internal=True)


async def check_noted(app, a: dict) -> None:
    """check_one, with a failure written next to the alert instead of raised (the scheduler and the create route)."""
    db = app.state.userdata.db
    try:
        await check_one(app, a)
    except (UserDataError, DataError) as e:
        st = (await states(db)).get(a["id"], {})
        await _save_state(db, a["id"], {**st, "checked": time.time(), "note": f"NOT CHECKED: {redact(str(e))}"})
    except Exception:  # one broken alert must not stop the others; the log has the trace
        log.exception("script alert SC%s check failed", a["id"])
        st = (await states(db)).get(a["id"], {})
        await _save_state(db, a["id"], {**st, "checked": time.time(), "note": "CHECK FAILED: SEE THE SERVER LOG"})


async def check_all(app) -> None:
    """The scheduler's job: check every server-side script alert."""
    from .script_routes import read_alerts

    for a in (await read_alerts(app.state.userdata.db))["alerts"]:
        if a.get("side") == "server":
            await check_noted(app, a)
