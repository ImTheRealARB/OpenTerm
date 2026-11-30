"""Phase 25 part 2: strategy scripts in BT, SCAN with a script, server-side script alerts (fixture mode, no network).

The engine semantics (strategy.entry / close, polyline) are in the conformance JSON; these tests check the WIRING: the
server compiles and refuses before any job, the worker runs the Python port, and the BT labels stay the rule's labels.
"""

from __future__ import annotations

import json
import time
from pathlib import Path

import pytest

# The same strategy as the BT rule "SMA20>SMA50": long while the fast average is above the slow one, flat otherwise
# (na while the averages warm up compares false, like a rule term that is not valid yet).
CROSS = """strategy("Cross", stop_pct=8, fees_bps=5)
fast = ta.sma(close, input.int(20, "Fast"))
slow = ta.sma(close, input.int(50, "Slow"))
if fast > slow
    strategy.entry("L", strategy.long)
else
    strategy.close_all()
"""

INDICATOR = """indicator("Up")
plot(close, "Close")
alertcondition(close > close[1], "Up day", "closed up")
"""


def _wait(client, job_id, timeout=120.0) -> dict:
    end = time.monotonic() + timeout
    job = {"state": "?"}
    while time.monotonic() < end:
        job = client.get(f"/api/jobs/{job_id}").json()
        if job["state"] in ("done", "error", "cancelled"):
            return job
        time.sleep(0.05)
    raise AssertionError(f"job {job_id} still {job['state']}")


def _save(client, name: str, source: str) -> None:
    r = client.put(f"/api/scripts/{name}", json={"source": source})
    assert r.status_code == 200, r.text


def _bt(client, **body) -> dict:
    r = client.post("/api/bt/run", json={"symbols": ["AAPL"], "interval": "1D", "range": "10Y", **body})
    assert r.status_code == 200, r.text
    job = _wait(client, r.json()["id"])
    assert job["state"] == "done", job
    return client.get(f"/api/bt/runs/{r.json()['run_id']}").json()


# --- 1. BT ---------------------------------------------------------------------------------------------------------------


def test_bt_script_matches_the_same_rule_and_keeps_the_labels(client):
    _save(client, "CROSS", CROSS)
    by_script = _bt(client, script="CROSS")
    by_rule = _bt(client, rule="SMA20>SMA50", options={"stop_pct": 8, "fees_bps": 5})
    assert by_script["trades"] and by_script["trades"] == by_rule["trades"]
    assert by_script["metrics"] == by_rule["metrics"]
    labels = by_script["labels"]
    assert labels["headline"] == "HISTORICAL SIMULATION, NOT A FORECAST"
    assert labels["fees_bps"] == 5 and "STOP 8" in labels["stops"]  # the header's defaults reached the engine
    assert labels["prices"] in ("ADJ", "RAW") and labels["sources"][0]["symbol"] == "AAPL"
    assert "SCRIPT CROSS" in labels["script"]
    # review 2026-11-30: a script can short with strategy.short, so its run never says LONG ONLY
    assert labels["short"] is False and labels["short_rule"] == "SHORTS: BY THE SCRIPT (strategy.short)"
    assert by_script["script"] == "CROSS" and by_rule["script"] is None
    assert any(c["script"] == "CROSS" for c in client.get("/api/bt/runs").json()["runs"])


def test_script_short_rule_names_markets_that_do_not_fill_shorts():
    from openterm.api import script_short_rule

    assert "NOT FILLED" in script_short_rule("india") and "NSE/BSE" in script_short_rule("composite")
    assert script_short_rule("crypto") == "SHORTS: BY THE SCRIPT (strategy.short)"


def test_bt_script_inputs_and_options_override_the_header(client):
    _save(client, "CROSS", CROSS)
    a = _bt(client, script="CROSS", script_args=["10", "30"], options={"fees_bps": 0})
    b = _bt(client, rule="SMA10>SMA30", options={"stop_pct": 8})
    assert a["trades"] == b["trades"] and a["labels"]["fees_bps"] == 0


@pytest.mark.parametrize(("body", "saved", "want"), [
    ({"script": "NOPE"}, None, "NO SCRIPT NOPE"),
    ({"script": "UP"}, INDICATOR, "IS AN INDICATOR"),
    ({"script": "BAD"}, 'strategy("b")\nx = \n', "SCRIPT BAD DOES NOT COMPILE"),
    ({"script": "CROSS", "script_args": ["ten"]}, CROSS, "FAST NEEDS A NUMBER"),
    ({"script": "CROSS", "options": {"short": True}}, CROSS, "SHORT DOES NOT APPLY TO A SCRIPT"),
    ({"script": "CROSS", "rule": "SMA20>SMA50"}, CROSS, "EXACTLY ONE OF RULE, CODE, STRATEGY OR SCRIPT"),
])
def test_bt_script_is_refused_before_any_job(client, body, saved, want):
    if saved:
        _save(client, body["script"], saved)
    r = client.post("/api/bt/run", json={"symbols": ["AAPL"], "interval": "1D", "range": "10Y", **body})
    assert r.status_code in (400, 404), r.text
    assert want in r.json()["error"]


def test_a_script_run_cannot_be_forward_tested_by_accident():
    from openterm.bt.job import signals_for

    with pytest.raises(ValueError, match="THIS RUN USES A SCRIPT"):
        signals_for(None, None, {}, False)


def test_bt_script_run_error_fails_the_job_with_the_script_text(client):
    _save(client, "BOOM", 'strategy("b")\nx = array.get(array.new(0), 3)\nstrategy.entry("L", strategy.long)\n')
    r = client.post("/api/bt/run", json={"symbols": ["AAPL"], "interval": "1D", "range": "10Y", "script": "BOOM"})
    assert r.status_code == 200, r.text
    job = _wait(client, r.json()["id"])
    assert job["state"] == "error" and "SCRIPT ERROR AT BAR 0" in job["error"]


# --- 2. server-side script alerts ----------------------------------------------------------------------------------------


def _res(bar_t, msgs, date="2026-11-27"):
    return {"bar_t": bar_t, "date": date, "messages": msgs, "values": {"Close": 1.0}}


def test_decide_never_fires_the_first_bar_and_fires_each_new_bar_once():
    from openterm.script_alerts import decide

    st, out = decide({}, _res(100, ["up"]), now=1, test_data=None)
    assert out == [] and st["base_t"] == 100 and "ALREADY TRUE THEN" in st["note"]
    st, out = decide(st, _res(100, ["up"]), now=2, test_data=None)  # the same bar again: nothing
    assert out == []
    st, out = decide(st, _res(200, []), now=3, test_data=None)  # a new bar without the condition
    assert out == [] and "NOTHING TO FIRE" in st["note"]
    st, out = decide(st, _res(300, ["up"], "2026-11-29"), now=4, test_data=None)
    assert out == ["up"] and st["fired_t"] == 300 and st["fired_bar"] == "2026-11-29"
    st, out = decide(st, _res(300, ["up"]), now=5, test_data=None)  # checked again on the same bar: never twice
    assert out == [] and st["note"].startswith("FIRED ON 2026-11-29")


def test_decide_never_sends_in_fixture_mode_and_shows_a_script_error():
    from openterm.script_alerts import decide

    st, _ = decide({}, _res(100, []), now=1, test_data="FIXTURE MODE")
    st, out = decide(st, _res(200, ["up"]), now=2, test_data="FIXTURE MODE")
    assert out == [] and "FIXTURE MODE" in st["note"] and "fired_t" not in st
    st, out = decide(st, {"error": "SCRIPT ERROR AT BAR 3: X (LINE 2)"}, now=3, test_data=None)
    assert out == [] and st["note"] == "NOT CHECKED: SCRIPT ERROR AT BAR 3: X (LINE 2)" and st["base_t"] == 100


def test_decide_replaces_a_one_off_failure_note_on_the_next_good_check_and_synthetic_never_sends():
    # Review S2 (2026-11-30): a NOT CHECKED note stayed until a new daily bar arrived.
    from openterm.script_alerts import decide, test_data_of

    st, _ = decide({}, _res(100, []), now=1, test_data=None)
    watching = st["note"]
    st, _ = decide(st, {"error": "PROVIDER DOWN"}, now=2, test_data=None)
    assert st["note"] == "NOT CHECKED: PROVIDER DOWN"
    st, out = decide(st, _res(100, []), now=3, test_data=None)  # same bar, good check
    assert out == [] and st["note"] == watching and st["checked"] == 3
    assert test_data_of(False, "SYN0042") == "SYNTHETIC DATA" and test_data_of(False, "AAPL") is None
    assert test_data_of(True, "AAPL") == "FIXTURE MODE"
    st, out = decide(st, _res(200, ["up"]), now=4, test_data=test_data_of(False, "SYN0042"))
    assert out == [] and "SYNTHETIC DATA: NOT SENT" in st["note"]


def _server_row(client, aid):
    end = time.monotonic() + 60
    while time.monotonic() < end:
        row = next(x for x in client.get("/api/scripts/alerts").json()["alerts"] if x["id"] == aid)
        if (row.get("server") or {}).get("note"):
            return row["server"]
        time.sleep(0.1)
    raise AssertionError("no server check")


def test_a_repeat_check_on_the_same_bars_is_applied_from_the_job_cache(client):
    # Review S2: the runner answers a repeat check from its cache and the job hook does not run again, so check_one applies it.
    from openterm import script_alerts

    _save(client, "UP", INDICATOR)
    a = client.post("/api/scripts/alerts", json={"symbol": "AAPL", "script": "UP", "cond": "up DAY"}).json()
    first = _server_row(client, a["id"])
    assert first["note"].startswith("WATCHING FROM") and first["source"] and first["as_of"]  # review S3: source and age kept
    db = client.app.state.userdata.db

    async def one_off_failure():
        st = (await script_alerts.states(db))[a["id"]]
        await script_alerts._save_state(db, a["id"], {**st, "note": "NOT CHECKED: PROVIDER DOWN", "checked": 1.0})

    client.portal.call(one_off_failure)
    alert = {k: a[k] for k in ("id", "symbol", "script", "cond", "side")}
    job = client.portal.call(script_alerts.check_one, client.app, alert)
    assert job.get("cached") is True and "bar_t" in job["result"]  # the stored result keeps the script's answer
    st = client.portal.call(script_alerts.states, db)[a["id"]]
    assert st["note"] == first["note"] and st["checked"] > 1.0


def test_new_script_alert_runs_on_the_server_and_its_first_check_is_listed(client):
    _save(client, "UP", INDICATOR)
    r = client.post("/api/scripts/alerts", json={"symbol": "AAPL", "script": "UP", "cond": "up DAY"})
    assert r.status_code == 200, r.text
    a = r.json()
    assert a["side"] == "server" and "side_note" not in a
    end = time.monotonic() + 60
    row = {}
    while time.monotonic() < end:
        listed = client.get("/api/scripts/alerts").json()
        row = next(x for x in listed["alerts"] if x["id"] == a["id"])
        if (row.get("server") or {}).get("note"):
            break
        time.sleep(0.1)
    server = row["server"]
    assert listed["every_min"] == 15
    # the first check ran the script in a worker on the recorded daily bars and only recorded its bar (never fires)
    assert server["note"].startswith("WATCHING FROM") and server["bar"] and "Close" in server["values"], server
    assert client.delete(f"/api/scripts/alerts/{a['id']}").status_code == 200
    import asyncio

    from openterm import script_alerts

    assert a["id"] not in asyncio.run(_states(client, script_alerts))


async def _states(client, script_alerts):
    return await script_alerts.states(client.app.state.userdata.db)


def test_script_alert_side_rules(client):
    _save(client, "UP", INDICATOR)
    _save(client, "LIBBY", 'indicator("l")\nplot(lib.sma(close, 3), "s")\n')
    lib = client.post("/api/scripts/alerts", json={"symbol": "AAPL", "script": "LIBBY"}).json()
    assert lib["side"] == "browser" and "RUNS ONLY IN THE BROWSER" in lib["side_note"]
    forced = client.post("/api/scripts/alerts", json={"symbol": "MSFT", "script": "LIBBY", "side": "server"})
    assert forced.status_code == 400 and "ON=BROWSER" in forced.json()["error"]
    tab = client.post("/api/scripts/alerts", json={"symbol": "MSFT", "script": "UP", "side": "browser"}).json()
    assert tab["side"] == "browser" and "server" not in tab
    bad = client.post("/api/scripts/alerts", json={"symbol": "IBM", "script": "UP", "cond": "nope"})
    assert bad.status_code == 400 and 'NO CONDITION "nope" IN UP (HAS: Up day)' in bad.json()["error"]
    weird = client.post("/api/scripts/alerts", json={"symbol": "IBM", "script": "UP", "side": "cloud"})
    assert weird.status_code == 400


# --- 3. SCAN with a script -------------------------------------------------------------------------------------------------

ABOVE = """indicator("Above")
len = input.int(20, "Length")
avg = ta.sma(close, len)
plot(avg, "SMA")
alertcondition(close > avg, "Above", "close above its average")
alertcondition(close <= avg, "Not above")
"""


def _task(client, task_id, timeout=120.0) -> dict:
    end = time.monotonic() + timeout
    t = {"state": "?"}
    while time.monotonic() < end:
        t = client.get(f"/api/scan/task/{task_id}").json()
        if t["state"] in ("done", "error"):
            return t
        time.sleep(0.1)
    raise AssertionError(f"scan task {task_id} still {t['state']}")


def test_scan_with_a_script_condition_matches_the_same_rule(client):
    _save(client, "ABOVE", ABOVE)
    universe = "LIST:AAPL,SYN0001,SYN0002"
    by_script = client.post("/api/scan", json={"universe": universe, "script": "above", "script_args": ["20"], "cond": "above"})
    assert by_script.status_code == 200, by_script.text
    s = _task(client, by_script.json()["id"])
    assert s["state"] == "done", s
    by_rule = _task(client, client.post("/api/scan", json={"universe": universe, "rule": "CLOSE>SMA20"}).json()["id"])
    def hits(t):
        return sorted(r["symbol"] for r in t["result"]["rows"] if r["matched"])
    assert hits(s) == hits(by_rule) and s["result"]["checked"] == 3
    assert s["result"]["rule"] == 'SCRIPT=ABOVE(20) COND="Above"' and s["result"]["terms"] == ["SMA"]
    row = next(r for r in s["result"]["rows"] if r["symbol"] == "AAPL")
    assert row["date"] and row["values"]["SMA"] is not None
    assert row["note"] == ("close above its average" if row["matched"] else "")
    assert "A MATCH = CONDITION 'Above'" in s["result"]["labels"]["script"]


@pytest.mark.parametrize(("body", "status", "want"), [
    ({"script": "NOPE"}, 404, "NO SCRIPT NOPE"),
    ({"script": "ABOVE", "cond": "sideways"}, 400, 'NO CONDITION "sideways" IN ABOVE'),
    ({"script": "ABOVE", "script_args": ["x"]}, 400, "LENGTH NEEDS A NUMBER"),
    ({"script": "ABOVE", "rule": "CLOSE>SMA20"}, 400, "EXACTLY ONE OF RULE OR SCRIPT"),
    ({"rule": "CLOSE>SMA20", "cond": "x"}, 400, "GO WITH SCRIPT=NAME"),
])
def test_scan_with_a_script_is_refused_before_fetching(client, body, status, want):
    _save(client, "ABOVE", ABOVE)
    r = client.post("/api/scan", json={"universe": "LIST:AAPL", **body})
    assert r.status_code == status, r.text
    assert want in r.json()["error"]


def test_scan_marks_a_symbol_the_script_fails_on(client):
    _save(client, "PICKY", 'indicator("p")\nx = close > 300 ? array.get(array.new(0), 1) : 0\nplot(x, "x")\n')
    t = _task(client, client.post("/api/scan", json={"universe": "LIST:AAPL,SYN0001", "script": "PICKY"}).json()["id"])
    assert t["state"] == "done", t
    bad = [r for r in t["result"]["rows"] if not r["valid"]]
    assert bad and all(r["note"].startswith("SCRIPT ERROR AT BAR") for r in bad)


# --- review 2026-11-30 S4: the Python host's input parsing is checked against the same cases as the TS original -----------


@pytest.mark.parametrize("case", json.loads((Path(__file__).parent / "fixtures" / "script_inputs_cases.json")
                                            .read_text(encoding="utf-8"))["cases"], ids=lambda c: repr(c["raw"]))
def test_inputs_from_raw_matches_the_shared_cases(case):
    from openterm.script.host import inputs_from_raw

    defs = json.loads((Path(__file__).parent / "fixtures" / "script_inputs_cases.json").read_text(encoding="utf-8"))["defs"]
    assert inputs_from_raw(defs, case["raw"]) == (case["values"], case["errors"])
