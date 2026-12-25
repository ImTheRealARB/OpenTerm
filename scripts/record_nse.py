"""Record small, real answers from NSE for the tests (run by hand, never by a test): python scripts/record_nse.py

Each answer is cut down to a few companies so the fixture stays small. Nothing is changed except which rows are kept.
One request a second, no cookie and no login: exactly what `providers/nse_site.py` does.
"""

import json
import re
import sys
import time
import urllib.request
from pathlib import Path

OUT = Path(__file__).parent.parent / "backend" / "tests" / "fixtures"
SITE, ARC = "https://www.nseindia.in/api/", "https://nsearchives.nseindia.in/"
KEEP = {"RELIANCE", "INFY", "HDFCBANK", "TCS", "ADANIENT", "BANDHANBNK", "20MICRONS", "TATASTEEL", "ITC", "SBIN"}
DAY, DMY = sys.argv[1] if len(sys.argv) > 1 else "24122026", None
DMY = f"{DAY[:2]}-{DAY[2:4]}-{DAY[4:]}"


# the movers recording needs its companies' delivery figures too (run record_tradingview.py small first)
for f in OUT.glob("tv_india_mover_*.json"):
    KEEP |= {r["d"][0].replace("_", "-") for r in json.loads(f.read_text(encoding="utf-8"))["body"]["data"]}


def get(url: str) -> bytes:
    time.sleep(1)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read()


def save(name: str, data) -> None:
    raw = data if isinstance(data, bytes) else json.dumps(data, indent=1, ensure_ascii=False).encode()
    (OUT / name).write_bytes(raw.replace(b"\r\n", b"\n"))
    print(f"{name:34} {len(raw):8}")


def lines(raw: bytes, col: int, extra: int = 0) -> bytes:
    """The header, the rows of the kept companies, and the first `extra` other rows."""
    out, n = [], 0
    for i, line in enumerate(raw.decode("utf-8", "replace").splitlines()):
        sym = line.split(",")[col].strip().strip('"') if line.count(",") >= col else ""
        if i == 0 or sym in KEEP or (n < extra and line.strip()):
            n += i > 0 and sym not in KEEP
            out.append(line)
    return ("\n".join(out) + "\n").encode()


def attempt(name, fn):
    try:
        save(name, fn())
    except Exception as e:  # noqa: BLE001 - a recorder reports every refusal and goes on
        print(f"{name:34} FAILED {type(e).__name__} {e}")


J = lambda path: json.loads(get(SITE + path))  # noqa: E731
attempt("nse_delivery.csv", lambda: lines(get(f"{ARC}products/content/sec_bhavdata_full_{DAY}.csv"), 0, 5))
attempt("nse_bulk.csv", lambda: lines(get(f"{ARC}content/equities/bulk.csv"), 1, 25))
attempt("nse_block.csv", lambda: get(f"{ARC}content/equities/block.csv"))
attempt("nse_participant_oi.csv", lambda: get(f"{ARC}content/nsccl/fao_participant_oi_{DAY}.csv"))
attempt("nse_secban.csv", lambda: get(f"{ARC}content/fo/fo_secban.csv"))
attempt("nse_fiidii.json", lambda: J("fiidiiTradeReact"))
attempt("nse_announcements_INFY.json", lambda: J(f"corporate-announcements?index=equities&symbol=INFY&from_date=01-10-2026&to_date={DMY}")[:40])
attempt("nse_shareholding_INFY.json", lambda: J("corporate-share-holdings-master?index=equities&symbol=INFY")[:14])
attempt("nse_pit_INFY.json", lambda: (lambda d: {**d, "acqNameList": [], "data": d["data"][:25]})(J(f"corporates-pit?index=equities&symbol=INFY&from_date=24-12-2025&to_date={DMY}")))
attempt("nse_pledge_ADANIENT.json", lambda: J("corporate-pledgedata?index=equities&symbol=ADANIENT"))
attempt("nse_asm.json", lambda: (lambda d: {k: {**v, "data": v["data"][:4]} for k, v in d.items()})(J("reportASM?json=true")))
attempt("nse_gsm.json", lambda: J("reportGSM?json=true")[:4])
attempt("nse_events.json", lambda: (lambda d: [r for r in d if r["symbol"] in KEEP] + d[:12])(J("event-calendar")))
attempt("nse_chain_info.json", lambda: J("option-chain-contract-info?symbol=NIFTY"))
attempt("nse_chain_info_eq.json", lambda: J("option-chain-contract-info?symbol=RELIANCE"))
for name, path in (("nse_chain_v3.json", "option-chain-v3?type=Indices&symbol=NIFTY&expiry=29-Dec-2026"), 
                   ("nse_chain_eq.json", "option-chain-v3?type=Equity&symbol=RELIANCE&expiry=29-Dec-2026")):
    attempt(name, lambda path=path: J(path))


# --- cut the big answers down, and take the names of private people out of files that go into a public repository ---
def private(name: str) -> bool:
    """A person, not an organisation: none of the words that a company, fund or trust carries in its name."""
    words = {"LIMITED", "LTD", "LLP", "FUND", "TRUST", "TRUSTS", "LP", "L", "PCC", "BANK", "INSURANCE", "CO", "COMPANY", "TRUSTEE", "CORPORATION", "PLC", "INC"}
    return not words & set(name.upper().replace(".", " ").replace("-", " ").split())


def trim() -> None:
    for name in ("nse_chain_v3.json", "nse_chain_eq.json"):
        d = json.loads((OUT / name).read_text(encoding="utf-8"))
        r, spot = d["records"], d["records"]["underlyingValue"]
        near = sorted(sorted(r["data"], key=lambda x: abs(x["strikePrice"] - spot))[:15], key=lambda x: x["strikePrice"])
        save(name, {"records": {**r, "data": near, "strikePrices": [x["strikePrice"] for x in near]}})
    p = OUT / "nse_pit_INFY.json"
    d = json.loads(p.read_text(encoding="utf-8"))
    for i, r in enumerate(d["data"]):
        if private(r["acqName"]):
            r["acqName"] = f"Person {i + 1}"
    save(p.name, d)
    for name in ("nse_bulk.csv", "nse_block.csv"):
        rows = (OUT / name).read_text(encoding="utf-8").splitlines()
        save(name, ("\n".join([rows[0], *(r for r in rows[1:] if r and not private(r.split(",")[3]))]) + "\n").encode())


def shareholding() -> None:
    """The newest two quarterly files: only the percentage of each category and the names of institutions above 1%."""
    for n, row in enumerate(json.loads((OUT / "nse_shareholding_INFY.json").read_text(encoding="utf-8"))[:2]):
        text = get(row["xbrl"]).decode()
        keep = re.findall(r"<[\w-]+:(?:ShareholdingAsAPercentageOfTotalNumberOfShares|NameOfTheShareholder) [^>]*>[^<]*</[^>]*>", text)
        keep = [k for k in keep if "Individuals" not in k and "KeyManagerial" not in k and "Directors" not in k]
        body = "\n".join(k for k in keep if "Percentage" in k or not private(re.sub(r"<[^>]*>", "", k)))
        save(f"nse_shp_INFY_{n}.xml", f'<?xml version="1.0"?>\n<x xmlns:in-bse-shp="http://www.bseindia.com/xbrl/shp">\n{body}\n</x>\n'.encode())


trim()
shareholding()
