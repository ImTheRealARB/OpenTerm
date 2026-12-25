"""Record the Indian fixtures: NSE screener list, company accounts, and a daily chart whose newest bar has no close.

Run from backend/:  uv run python ../scripts/record_india.py [screener] [accounts] [chart]     (no word = screener + accounts)

`chart` is left out by default: Yahoo only sends `close: null` for some hours after the NSE close, so a careless re-run
would replace the recording with an ordinary one. The script refuses to save a chart that does not show the gap.
"""

import json
import sys
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from openterm.providers.http import BASE, UA
from openterm.providers.tradingview import INDIA_SCAN, URL_IN
from openterm.providers.yahoo_statements import URL, query

OUT = ROOT / "backend" / "tests" / "fixtures"
HEADERS = {"User-Agent": UA, "Accept": "application/json"}
# RELIANCE = plain INR; INFY = reports in USD; HCLTECH = USD in older years, INR in newer ones; HDFCBANK = a bank.
ACCOUNTS = ("RELIANCE.NS", "INFY.NS", "HCLTECH.NS", "HDFCBANK.NS", "TCS.NS")


def save(name: str, rec: dict) -> None:
    (OUT / f"{name}.json").write_bytes((json.dumps(rec, ensure_ascii=False, indent=1) + "\n").encode("utf-8"))
    print("saved", name)


def screener() -> None:
    r = httpx.post(URL_IN, json=INDIA_SCAN, headers=HEADERS, timeout=30)
    r.raise_for_status()
    body = r.json()
    rows = body["data"]
    # The 250 largest, every 30th of the rest, and every ticker with an unusual spelling (M&M, BAJAJ_AUTO, EMBASSY.RR ...).
    top = set(sorted(range(len(rows)), key=lambda i: rows[i]["d"][6] or 0, reverse=True)[:250])
    rest = [i for i in range(len(rows)) if i not in top]
    odd = {i for i, x in enumerate(rows) if not x["d"][0].isalnum()}
    keep = top | set(rest[::30]) | odd
    save("tv_india_screener_trimmed", {"request": INDIA_SCAN, "status": 200, "body": {**body, "data": [x for i, x in enumerate(rows) if i in keep]}})


def accounts() -> None:
    for s in ACCOUNTS:
        r = httpx.get(URL.format(symbol=s), params=query(time.time()), headers=HEADERS, timeout=30)
        r.raise_for_status()
        if not any(x.get(x["meta"]["type"][0]) for x in r.json()["timeseries"]["result"]):
            sys.exit(f"{s}: Yahoo answered without a single figure: not saved")
        save("yahoo_fa_" + s.lower().replace(".", "_"), {"status": 200, "body": r.json()})


def chart() -> None:
    r = httpx.get(f"{BASE}/v8/finance/chart/RELIANCE.NS", params={"range": "1mo", "interval": "1d", "includePrePost": "false"}, headers=HEADERS, timeout=30)
    r.raise_for_status()
    body = r.json()
    if body["chart"]["result"][0]["indicators"]["quote"][0]["close"][-1] is not None:
        sys.exit("the newest bar has a close right now: not saved")
    save("yahoo_chart_reliance_1mo_1d_noclose", {"status": 200, "body": body})


if __name__ == "__main__":
    for job in sys.argv[1:] or ["screener", "accounts"]:
        {"screener": screener, "accounts": accounts, "chart": chart}[job]()
