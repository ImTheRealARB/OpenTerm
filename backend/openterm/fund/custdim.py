"""CUST option B: customer-concentration facts WITH their XBRL dimensions, parsed from a 10-K's own XBRL instance. Pure.

WHY: SEC's companyfacts/frames APIs drop dimensional facts (see custconc.py), but the filing itself keeps them. Every inline-XBRL
filing folder on EDGAR holds an extracted instance document, `<ticker>-<date>_htm.xml`, where a fact looks like:

    <us-gaap:ConcentrationRiskPercentage1 contextRef="c-42" ...>0.18</us-gaap:ConcentrationRiskPercentage1>

and its context `c-42` names the period and the dimensions (axis = member):

    srt:MajorCustomersAxis                    = amd:CustomerAMember                          (WHICH customer)
    us-gaap:ConcentrationRiskByBenchmarkAxis  = us-gaap:RevenueFromContractWithCustomerMember (share OF WHAT: revenue, receivables...)
    us-gaap:ConcentrationRiskByTypeAxis       = us-gaap:CustomerConcentrationRiskMember       (customer vs credit risk)

So "AMD: Customer A was 18% of revenue in FY2023" is read straight from the filing, never estimated. A company that tags no such
fact gets NOT DISCLOSED IN XBRL (it may still say it in prose, e.g. Microsoft: no customer above 10%), never a guess.

Parsed with the standard library only (xml.etree). A document carrying a DOCTYPE is refused (no entity tricks from a fetched file).
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from typing import Any

XBRLI = "{http://www.xbrl.org/2003/instance}"
XBRLDI = "{http://xbrl.org/2006/xbrldi}"
CONCEPT = "ConcentrationRiskPercentage1"
CUSTOMER_AXIS = "MajorCustomersAxis"
BENCHMARK_AXIS = "ConcentrationRiskByBenchmarkAxis"
TYPE_AXIS = "ConcentrationRiskByTypeAxis"
CUSTOMER_TYPE = "CustomerConcentrationRiskMember"

# Benchmark members that mean "share of revenue" (us-gaap names used by filers for sales / revenue).
REVENUE_MEMBERS = frozenset({"RevenueFromContractWithCustomerMember", "SalesRevenueNetMember", "RevenueBenchmarkMember",
                             "SalesRevenueGoodsNetMember", "SalesRevenueServicesNetMember", "RevenuesMember",
                             "RevenueFromContractWithCustomerProductAndServiceBenchmarkMember"})
RECEIVABLE_RE = re.compile(r"Receivable", re.IGNORECASE)

PARSED = "PARSED"  # the label every row carries: read by this parser from the filing, not reported by an SEC API
REVENUE_FOUND = "CUSTOMER SHARE OF REVENUE PARSED FROM THE 10-K"
OTHER_ONLY = "PARSED, BUT NO SHARE OF REVENUE: RECEIVABLES OR OTHER BENCHMARKS ONLY"
NOT_DISCLOSED = "NOT DISCLOSED IN XBRL"


def pick_instance(index: dict[str, Any]) -> str | None:
    """The extracted XBRL instance's file name from a filing folder's index.json (`..._htm.xml`), or None."""
    items = ((index.get("directory") or {}).get("item")) or []
    names = [str(it.get("name") or "") for it in items]
    return next((n for n in names if n.endswith("_htm.xml")), None)


def _local(qname: str) -> str:
    """'amd:CustomerAMember' -> 'CustomerAMember' (prefixes differ per filer; the local name is what we classify)."""
    return qname.strip().rsplit(":", 1)[-1]


def label(member: str) -> str:
    """A member name as screen text: 'amd:TopCustomerOneMember' -> 'TOP CUSTOMER ONE'."""
    name = _local(member).removesuffix("Member")
    return re.sub(r"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])", " ", name).upper()


def benchmark_kind(member: str | None) -> str:
    if member is None:
        return "NOT STATED"
    local = _local(member)
    if local in REVENUE_MEMBERS:
        return "REVENUE"
    return "RECEIVABLES" if RECEIVABLE_RE.search(local) else "OTHER"


def parse_instance(raw: bytes) -> list[dict[str, Any]]:
    """Customer-concentration rows from one XBRL instance, newest period first.

    A fact is kept when its context has a MajorCustomersAxis member, or its risk type is customer concentration (an unnamed
    "top customers" share). Each row: customer, benchmark (screen text), benchmark_kind (REVENUE / RECEIVABLES / OTHER / NOT STATED),
    risk_type, start, end, value (a fraction), label PARSED. Raises ValueError if the bytes are not an XBRL instance.
    """
    if b"<!DOCTYPE" in raw[:4096]:
        raise ValueError("XBRL INSTANCE REFUSED: IT CARRIES A DOCTYPE")
    try:
        root = ET.fromstring(raw)
    except ET.ParseError as e:
        raise ValueError(f"NOT AN XBRL INSTANCE: {e}") from e
    if root.tag != f"{XBRLI}xbrl":
        raise ValueError("NOT AN XBRL INSTANCE (ROOT IS NOT xbrli:xbrl)")

    # context id -> ({axis local name: member qname}, start, end)
    contexts: dict[str, tuple[dict[str, str], str | None, str | None]] = {}
    for cx in root.iter(f"{XBRLI}context"):
        dims = {_local(m.get("dimension") or ""): (m.text or "").strip() for m in cx.iter(f"{XBRLDI}explicitMember")}
        start = cx.findtext(f"{XBRLI}period/{XBRLI}startDate")
        end = cx.findtext(f"{XBRLI}period/{XBRLI}endDate") or cx.findtext(f"{XBRLI}period/{XBRLI}instant")
        contexts[cx.get("id") or ""] = (dims, start, end)

    seen: set[tuple] = set()
    rows: list[dict[str, Any]] = []
    for el in root:
        if not el.tag.endswith("}" + CONCEPT):
            continue
        dims, start, end = contexts.get(el.get("contextRef") or "", ({}, None, None))
        customer = dims.get(CUSTOMER_AXIS)
        rtype = dims.get(TYPE_AXIS)
        if customer is None and (rtype is None or _local(rtype) != CUSTOMER_TYPE):
            continue  # no customer dimension: a geographic, supplier or total row, not a customer share
        try:
            value = float((el.text or "").strip())
        except ValueError:
            continue  # a nil or empty fact
        bench = dims.get(BENCHMARK_AXIS)
        row = {"customer": label(customer) if customer else "NOT NAMED (CUSTOMER CONCENTRATION)",
               "benchmark": label(bench) if bench else "NOT STATED", "benchmark_kind": benchmark_kind(bench),
               "risk_type": label(rtype) if rtype else "NOT STATED", "start": start, "end": end, "value": value, "label": PARSED}
        key = (row["customer"], row["benchmark"], row["risk_type"], start, end, value)
        if key not in seen:
            seen.add(key)
            rows.append(row)
    rows.sort(key=lambda r: (r["end"] or "", r["benchmark_kind"] == "REVENUE", r["value"]), reverse=True)
    return rows


def verdict(rows: list[dict[str, Any]]) -> str:
    if not rows:
        return NOT_DISCLOSED
    return REVENUE_FOUND if any(r["benchmark_kind"] == "REVENUE" for r in rows) else OTHER_ONLY
