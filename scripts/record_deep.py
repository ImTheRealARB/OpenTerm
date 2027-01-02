"""Record real answers for FA's deeper views (run by hand, never by a test), from `backend/`: uv run python ../scripts/record_deep.py

ABS Marine is small (it files twice a year, so there are few files) and Apple is the company that SEC has: together they use every source.
The filings are cut down to their numbers and dates. That makes them small, and it leaves out the names of people who signed or who own shares.
"""

import json
import re
import sys
import time
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).parent.parent / "backend"))
from openterm.deep import records, scan
from openterm.deep.service import Deep
from openterm.india import parse

OUT = Path(__file__).parent.parent / "backend" / "tests" / "fixtures"
SITE, FILES = "https://www.nseindia.in/api/", "https://nsearchives.nseindia.in"
http = httpx.Client(headers={"User-Agent": "Mozilla/5.0", "Accept": "*/*"}, timeout=20, follow_redirects=True)


def save(name: str, data: object) -> None:
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (OUT / name).write_text(text, encoding="utf-8", newline="\n")
    print(f"{name:34} {len(text):8}")


def world(name: str, body: dict) -> dict:
    r = http.post("https://scanner.tradingview.com/global/scan", json=body)
    save(f"tv_deep_{name}.json", {"request": body, "status": r.status_code, "body": r.json()})
    return r.json()


def nse(path: str, **params: str | int) -> object:
    time.sleep(1)  # one request a second, as the provider does
    r = http.get(SITE + path, params=params)
    r.raise_for_status()
    return r.json()


_ELEMENT = re.compile(r'<[\w:-]+\s[^>]*?contextRef="[^"]*"[^>]*>(?:-?[\d.,]+(?:E-?\d+)?|\d{4}-\d\d-\d\d)</[\w:-]+>')
_CONTEXT = re.compile(r'<(?:\w+:)?context id="OneD".*?</(?:\w+:)?context>', re.DOTALL)


_OWNER_GROUPS = {"shareholdingpattern", "institutions", *(n for names in records._HOLDERS.values() for n in names)}


def read_by_parser(element: str) -> bool:
    """A result filing: its three blocks of figures. A shareholding filing: the totals of each group of owners, never one owner's own line."""
    ctx = re.search(r'contextRef="([^"]*)"', element)[1]
    held = re.search(r":(ShareholdingAsAPercentageOfTotalNumberOfShares|NumberOfShareholders)\s", element)
    return ctx in ("OneD", "FourD", "OneI") or bool(held) and re.sub(r"(_context)?i$", "", ctx.lower()) in _OWNER_GROUPS


def numbers(xml: str) -> str:
    return "\n".join([*_CONTEXT.findall(xml)[:1], *(e for e in _ELEMENT.findall(xml) if read_by_parser(e))])


for symbol, name in (("ABSMARINE.NS", "ABSMARINE"), ("AAPL", "AAPL")):
    about = scan.read_company(world(name, scan.company_query(symbol)))["about"]
    world(f"{name}_peers", scan.peers_query(about["ticker"].split(":")[0], about["industry"]))

r = http.get("https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/ABSMARINE.NS",
             params={"symbol": "ABSMARINE.NS", "type": records.yahoo_types(), "period1": 493590046, "period2": int(time.time())})
save("yahoo_fa_absmarine_ns.json", {"status": r.status_code, "body": r.json()})

lists = {"new": nse("integrated-filing-results", index="sme", symbol="ABSMARINE", type="Integrated Filing- Financials", size=100),
         "old": nse("corporates-financial-results", index="sme", symbol="ABSMARINE", period="Half-Yearly"),
         "held": nse("corporate-share-holdings-master", index="sme", symbol="ABSMARINE")}
wanted = [u for basis in "CS" for u, _ in Deep._wanted({"results": records.nse_list(lists["old"], lists["new"]), "held": parse.shareholding_index(lists["held"])}, basis)]
files = {}
for url in dict.fromkeys(wanted):
    time.sleep(1)
    path = "/" + parse.archive_path(url)
    r = http.get(FILES + path)
    if r.status_code == 200:
        files[path] = numbers(r.text)
# The lists name the officer who sent each filing in a few columns nobody reads: only the columns the parsers use are kept.
keep = {"toDate", "consolidated", "seqNumber", "xbrl", "creation_Date", "qe_Date", "date", "pr_and_prgrp", "public_val", "employeeTrusts", "submissionDate", "revisedStatus", "symbol", "broadcastDate"}
cut = lambda rows: [{k: v for k, v in r.items() if k in keep} for r in rows]
save("nse_deep_ABSMARINE.json", {"new": {"data": cut(lists["new"]["data"])}, "old": cut(lists["old"]), "held": cut(lists["held"]), "files": files})
