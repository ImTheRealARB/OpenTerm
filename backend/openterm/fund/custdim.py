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
PCT_RE = re.compile(r"Percentage\d*$")  # ConcentrationRiskPercentage1, EntityWideRevenueMajorCustomerPercentage...

PARSED = "PARSED"  # the label every row carries: read by this parser from the filing, not reported by an SEC API
REVENUE_FOUND = "CUSTOMER SHARE OF REVENUE PARSED FROM THE 10-K"
OTHER_ONLY = "PARSED, BUT NO SHARE OF REVENUE: RECEIVABLES OR OTHER BENCHMARKS ONLY"
AMOUNTS_ONLY = "PARSED: CUSTOMER AMOUNTS TAGGED, NO PERCENT SHARE"
SCOPED_ONLY = "PARSED: CUSTOMER SHARE OF A PART OF REVENUE ONLY (SEE SCOPE)"
NOT_DISCLOSED = "NOT DISCLOSED IN XBRL"
WHOLE = "WHOLE COMPANY"  # scope of a fact whose context has no axis besides customer / benchmark / risk type
ABOVE_100 = "ABOVE 100% AS TAGGED (FILER SCALE?)"  # a share tagged as 18 instead of 0.18: shown as tagged, flagged
# Axes that describe the concentration itself. Any OTHER axis on the context (segment, product, geography...) narrows what
# the share is OF, so it is shown as the row's SCOPE: "40% of Data Center segment revenue" must never read as 40% of revenue.
OWN_AXES = frozenset({CUSTOMER_AXIS, BENCHMARK_AXIS, TYPE_AXIS})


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


def concept_kind(concept: str) -> str:
    """What a money fact on MajorCustomersAxis measures, from its concept name: 'RevenueFromContractWithCustomer...' -> REVENUE."""
    if RECEIVABLE_RE.search(concept):
        return "RECEIVABLES"
    return "REVENUE" if re.search(r"Revenue|Sales", concept) else "OTHER"


def _axis_label(axis: str) -> str:
    """'StatementBusinessSegmentsAxis' -> 'STATEMENT BUSINESS SEGMENTS'."""
    return label(axis.removesuffix("Axis"))


def _dims(cx: ET.Element) -> dict[str, str]:
    """{axis local name: member} for one context: explicit members (a qname) and typed members (the member's own text)."""
    dims = {_local(m.get("dimension") or ""): (m.text or "").strip() for m in cx.iter(f"{XBRLDI}explicitMember")}
    for m in cx.iter(f"{XBRLDI}typedMember"):
        dims[_local(m.get("dimension") or "")] = "".join(m.itertext()).strip()
    return dims


def parse_instance(raw: bytes) -> list[dict[str, Any]]:
    """Customer-concentration rows from one XBRL instance, newest period first.

    A fact is kept when its context has a MajorCustomersAxis member (any concept: a percent share, or a money amount such as
    "Customer A revenue $5.2B"), or when it is a percent fact whose risk type is customer concentration (an unnamed "top
    customers" share). Any other axis on the context (segment, product, geography) becomes the row's `scope`, so a share of
    ONE segment's revenue is never shown as a share of the company's revenue.

    Each row: customer, concept, benchmark (screen text), benchmark_kind (REVENUE / RECEIVABLES / OTHER / NOT STATED),
    risk_type, scope, start, end, value (a fraction, percent facts) or amount + currency (money facts), note, label PARSED.
    Raises ValueError if the bytes are not an XBRL instance.

    CPU-heavy on a real filing (Microsoft's instance is ~11 MB): callers in the server run it in a thread.
    """
    if b"<!DOCTYPE" in raw:
        raise ValueError("XBRL INSTANCE REFUSED: IT CARRIES A DOCTYPE")
    # Cheap pre-check: an instance that never names the customer axis or the customer risk type has nothing to parse, so most
    # filers (no customer above 10%) skip building the whole tree.
    if CUSTOMER_AXIS.encode() not in raw and CUSTOMER_TYPE.encode() not in raw:
        if XBRLI[1:-1].encode() not in raw[:65536]:  # an error page or another document is a failure, never "not disclosed"
            raise ValueError("NOT AN XBRL INSTANCE (NO xbrli NAMESPACE)")
        return []
    try:
        root = ET.fromstring(raw)
    except ET.ParseError as e:
        raise ValueError(f"NOT AN XBRL INSTANCE: {e}") from e
    if root.tag != f"{XBRLI}xbrl":
        raise ValueError("NOT AN XBRL INSTANCE (ROOT IS NOT xbrli:xbrl)")

    # unit id -> currency code ("USD") for money units. Percent facts are told apart by their concept name instead (us-gaap's
    # percent concepts all end in "Percentage", e.g. ConcentrationRiskPercentage1), so shares, counts and per-share units of
    # other concepts are never read as an amount.
    currency: dict[str, str] = {}
    for u in root.iter(f"{XBRLI}unit"):
        measures = [(m.text or "").strip() for m in u.iter(f"{XBRLI}measure")]
        if len(measures) == 1 and measures[0].rpartition(":")[0].lower() == "iso4217":
            currency[u.get("id") or ""] = measures[0].rpartition(":")[2]

    # context id -> ({axis local name: member}, start, end)
    contexts: dict[str, tuple[dict[str, str], str | None, str | None]] = {}
    for cx in root.iter(f"{XBRLI}context"):
        start = cx.findtext(f"{XBRLI}period/{XBRLI}startDate")
        end = cx.findtext(f"{XBRLI}period/{XBRLI}endDate") or cx.findtext(f"{XBRLI}period/{XBRLI}instant")
        contexts[cx.get("id") or ""] = (_dims(cx), start, end)

    seen: set[tuple] = set()
    rows: list[dict[str, Any]] = []
    for el in root:
        ctx = el.get("contextRef")
        if not ctx or ctx not in contexts:
            continue  # not a fact (context, unit, schemaRef...)
        dims, start, end = contexts[ctx]
        concept = el.tag.rsplit("}", 1)[-1]
        is_pct = PCT_RE.search(concept) is not None
        unit = None if is_pct else currency.get(el.get("unitRef") or "")
        if not is_pct and unit is None:
            continue  # a text fact, or a count / shares / per-share fact: neither a share nor an amount
        customer = dims.get(CUSTOMER_AXIS)
        rtype = dims.get(TYPE_AXIS)
        if customer is None and not (is_pct and rtype is not None and _local(rtype) == CUSTOMER_TYPE):
            continue  # no customer dimension: a geographic, supplier or total row, not a customer share
        try:
            value = float((el.text or "").strip())
        except ValueError:
            continue  # a nil or empty fact
        bench = dims.get(BENCHMARK_AXIS)
        scope = "; ".join(f"{_axis_label(ax)}: {label(m)}" for ax, m in sorted(dims.items()) if ax not in OWN_AXES) or WHOLE
        if is_pct:
            bench_text, kind = (label(bench) if bench else "NOT STATED"), benchmark_kind(bench)
        else:  # a money fact names what it measures in its concept ("Revenues" for Customer A = Customer A's revenue)
            bench_text, kind = label(concept), concept_kind(concept)
        row = {"customer": label(customer) if customer else "NOT NAMED (CUSTOMER CONCENTRATION)", "concept": concept,
               "benchmark": bench_text, "benchmark_kind": kind, "risk_type": label(rtype) if rtype else "NOT STATED",
               "scope": scope, "start": start, "end": end,
               "value": value if is_pct else None, "amount": None if is_pct else value, "currency": None if is_pct else unit,
               "note": ABOVE_100 if is_pct and value > 1.0 else None, "label": PARSED}
        key = (row["customer"], concept, row["benchmark"], row["risk_type"], scope, start, end, value)
        if key not in seen:
            seen.add(key)
            rows.append(row)
    rows.sort(key=lambda r: (r["end"] or "", r["value"] is not None, r["scope"] == WHOLE, r["benchmark_kind"] == "REVENUE",
                             r["value"] if r["value"] is not None else (r["amount"] or 0.0)), reverse=True)
    return rows


def verdict(rows: list[dict[str, Any]]) -> str:
    """The headline. REVENUE_FOUND needs a percent share of revenue for the WHOLE COMPANY (a segment-only share does not count)."""
    if not rows:
        return NOT_DISCLOSED
    shares = [r for r in rows if r["value"] is not None]
    if not shares:
        return AMOUNTS_ONLY
    revenue = [r for r in shares if r["benchmark_kind"] == "REVENUE"]
    if any(r["scope"] == WHOLE for r in revenue):
        return REVENUE_FOUND
    return SCOPED_ONLY if revenue else OTHER_ONLY
