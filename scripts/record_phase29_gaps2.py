"""Records the Phase 29 gaps (second pass) fixtures from SEC: real answers, no key, trimmed.

Run from backend/:  uv run python ../scripts/record_phase29_gaps2.py idx|cust|dim
  idx   EDGAR quarterly XBRL indexes (full-index/<y>/QTR<q>/xbrl.idx) for 2024 Q3 to 2026 Q4 as sec_xbrlidx_<y>q<q>.json,
        trimmed to the header plus the lines whose accession appears in a recorded sec_frame_*.json (the only accessions
        fixture mode can look up). The header is kept so fund/xbrlidx.parse sees a real file layout.
  cust  CUST (customer concentration) fixtures: see record_cust().
  dim   CUST option B fixtures (10-K XBRL instance facts with dimensions): see record_dim().
SEC_USER_AGENT from the environment is used when set (never written anywhere).
"""

import json
import os
import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "backend" / "tests" / "fixtures"
sys.path.insert(0, str(ROOT / "backend"))
# SEC asks every client to name a real contact; a made-up one is not sent. Fail loudly instead of recording without it.
SEC_UA = os.environ.get("SEC_USER_AGENT") or sys.exit("SET SEC_USER_AGENT (e.g. 'OpenTerm your-name your-email') BEFORE RECORDING")
QUARTERS = [(2024, 3), (2024, 4), (2025, 1), (2025, 2), (2025, 3), (2025, 4), (2026, 1), (2026, 2), (2026, 3), (2026, 4)]
HEADER_LINES = 11  # description block + column titles + dashes


def save_text(name: str, text: str) -> None:
    rec = {"status": 200, "content_type": "text/plain", "text": text}
    (OUT / f"{name}.json").write_bytes(json.dumps(rec, separators=(",", ":")).encode("utf-8"))


def save_json(name: str, body) -> None:
    (OUT / f"{name}.json").write_bytes(json.dumps({"status": 200, "body": body}, separators=(",", ":")).encode("utf-8"))


def recorded_accessions() -> set[str]:
    out: set[str] = set()
    for p in OUT.glob("sec_frame_*.json"):
        for d in json.loads(p.read_bytes().decode("utf-8"))["body"].get("data", []):
            if d.get("accn"):
                out.add(d["accn"])
    return out


def record_idx(h: httpx.Client) -> None:
    want = recorded_accessions()
    print("accessions in recorded frames:", len(want))
    for y, q in QUARTERS:
        r = h.get(f"https://www.sec.gov/Archives/edgar/full-index/{y}/QTR{q}/xbrl.idx")
        if r.status_code != 200:
            print(y, q, r.status_code)
            continue
        lines = r.text.splitlines()
        keep = [ln for ln in lines[HEADER_LINES:] if ln.rsplit("/", 1)[-1].removesuffix(".txt") in want]
        save_text(f"sec_xbrlidx_{y}q{q}", "\n".join(lines[:HEADER_LINES] + keep) + "\n")
        print(y, q, len(lines), "->", len(keep))


CUST_FACTS = {"amd": (2488, "AMD"), "bmi": (9092, "BMI")}  # AMD: a real major-customer %; BMI: 100% total rows only


def record_cust(h: httpx.Client) -> None:
    """CUST fixtures, all real:
    * sec_facts_<name>_cust.json: AMD's and Badger Meter's company facts, trimmed to the customer-concentration concepts CUST reads
      (fund/custconc.CONCEPTS) plus cik/entityName. AAPL needs no new file: its real company facts have none of these concepts.
    * sec_frame_ConcentrationRiskPercentage1_CY2025.json: the whole frame (25 filers, every value 1.0 when recorded).
    * AMD and BMI are added to sec_company_tickers.json so fixture mode can resolve them."""
    from openterm.fund.custconc import CONCEPTS

    for name, (cik, ticker) in CUST_FACTS.items():
        body = h.get(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json").json()
        gaap = body["facts"].get("us-gaap", {})
        keep = {k: gaap[k] for k in CONCEPTS if k in gaap}
        save_json(f"sec_facts_{name}_cust", {"cik": body["cik"], "entityName": body["entityName"], "facts": {"us-gaap": keep}})
        print(name, "concepts:", {k: sum(len(v) for v in keep[k]["units"].values()) for k in keep})
        tick = json.loads((OUT / "sec_company_tickers.json").read_bytes().decode("utf-8"))
        rows = tick["body"]
        if not any(r["ticker"] == ticker for r in rows.values()):
            # The real file's keys are row numbers; a distinct key never overwrites a recorded row.
            rows[f"cust{cik}"] = {"cik_str": cik, "ticker": ticker, "title": body["entityName"]}
            save_json("sec_company_tickers", rows)
    r = h.get("https://data.sec.gov/api/xbrl/frames/us-gaap/ConcentrationRiskPercentage1/pure/CY2025.json").json()
    keep = [{k: d[k] for k in ("accn", "cik", "entityName", "end", "val") if k in d} for d in r["data"]]
    save_json("sec_frame_ConcentrationRiskPercentage1_CY2025",
              {**{k: r[k] for k in ("taxonomy", "tag", "ccp", "uom", "label") if k in r}, "pts": len(keep), "data": keep})
    print("frame CY2025:", len(keep), "values:", sorted({d["val"] for d in keep}))


DIM = {"amd": 2488, "msft": 789019}  # AMD tags customer shares by dimension; Microsoft tags none (NOT DISCLOSED IN XBRL)


def record_dim(h: httpx.Client) -> None:
    """CUST option B fixtures, all real and trimmed:
    * sec_subs_amd_cust.json: AMD submissions, `recent` cut to the entries up to and including the latest 10-K (Microsoft reuses
      the recorded sec_subs_msft.json, whose latest 10-K is the live one when recorded).
    * sec_index_<accession>.json: the 10-K folder's index.json, items cut to their names.
    * sec_xbrl_<accession>.json: the 10-K's extracted XBRL instance (`*_htm.xml`) cut to the customer facts (ConcentrationRiskPercentage1
      and, since 2026-11-30, any fact on a MajorCustomersAxis / customer-risk context), their contexts and the units (Microsoft's
      file keeps only the root: it has no such fact). The fixtures recorded before 2026-11-30 hold only the first kind. Namespace prefixes are rewritten by
      ElementTree; the parser reads namespace URIs and the dimension/member text, so that does not change what it sees."""
    import xml.etree.ElementTree as ET

    from openterm.fund.custdim import (
        CONCEPT,
        CUSTOMER_AXIS,
        CUSTOMER_TYPE,
        XBRLI,
        _local,
        pick_instance,
    )

    for ns, uri in (("xbrli", XBRLI[1:-1]), ("xbrldi", "http://xbrl.org/2006/xbrldi"), ("us-gaap", "http://fasb.org/us-gaap/2025")):
        ET.register_namespace(ns, uri)
    for name, cik in DIM.items():
        subs = h.get(f"https://data.sec.gov/submissions/CIK{cik:010d}.json").json()
        rec = subs["filings"]["recent"]
        i = rec["form"].index("10-K")
        accn, filed = rec["accessionNumber"][i], rec["filingDate"][i]
        if name == "amd":
            subs["filings"] = {"recent": {k: v[: i + 1] for k, v in rec.items()}, "files": []}
            save_json("sec_subs_amd_cust", subs)
        base = f"https://www.sec.gov/Archives/edgar/data/{cik}/{accn.replace('-', '')}"
        index = h.get(f"{base}/index.json").json()
        index["directory"]["item"] = [{"name": it["name"]} for it in index["directory"]["item"]]
        save_json(f"sec_index_{accn}", index)
        doc = pick_instance(index)
        root = ET.fromstring(h.get(f"{base}/{doc}").content)
        # Keep every fact the parser can read: any concept on a context with MajorCustomersAxis or the customer risk type
        # (percent shares AND money amounts, 2026-11-30 review), plus the unit declarations money facts point at.
        cust = {cx.get("id") for cx in root.iter(f"{XBRLI}context")
                if any(_local(m.get("dimension") or "") == CUSTOMER_AXIS or _local(m.text or "") == CUSTOMER_TYPE
                       for m in cx.iter("{http://xbrl.org/2006/xbrldi}explicitMember"))}
        facts = [el for el in root if el.get("contextRef") in cust or el.tag.endswith("}" + CONCEPT)]
        used = {el.get("contextRef") for el in facts}
        out = ET.Element(root.tag)
        for u in root.iter(f"{XBRLI}unit"):
            out.append(u)
        for cx in root.iter(f"{XBRLI}context"):
            if cx.get("id") in used:
                out.append(cx)
        for el in facts:
            out.append(el)
        save_text(f"sec_xbrl_{accn}", ET.tostring(out, encoding="unicode"))
        print(name, accn, filed, doc, "facts:", len(facts), "contexts:", len(used))


def main() -> int:
    step = sys.argv[1] if len(sys.argv) > 1 else ""
    with httpx.Client(headers={"User-Agent": SEC_UA, "Accept-Encoding": "gzip, deflate"}, timeout=120.0) as h:
        if step == "idx":
            record_idx(h)
        elif step == "cust":
            record_cust(h)
        elif step == "dim":
            record_dim(h)
        else:
            print(__doc__)
            return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
