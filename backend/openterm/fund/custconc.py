"""CUST: customer-concentration facts from SEC company facts. Pure (fetching is in fund/service.py).

WHAT SEC'S STRUCTURED DATA HAS (checked 2026-11-30 against the live API):
  * Companies tag "Customer A was 14% of revenue" as `ConcentrationRiskPercentage1` WITH XBRL DIMENSIONS (which customer,
    which benchmark: revenue or receivables, which risk type). The companyfacts and frames APIs keep ONLY facts without
    dimensions, so for nearly every company (Apple, Microsoft, Nvidia, Tesla, Coca-Cola, P&G...) the answer is: no fact.
  * The few non-dimensional `ConcentrationRiskPercentage1` facts are almost always 1.0: the 100% TOTAL row of a table whose
    per-customer split lives in the dropped dimensions (all 25 filers in the CY2025 frame had 1.0). Such a fact says nothing
    about concentration, so it is labelled TOTAL ROW and never shown as "100% concentration".
  * `EntityWideRevenueMajorCustomerPercentage` / `...Amount` (the pre-2018 tags) carry real values for some filers, but
    only for old years (the 2023-2025 frames for them do not exist).
So this module shows what company facts hold, dated and sourced, and says plainly when they lack it. The dimensional facts
are read from the latest 10-K's own XBRL instance by fund/custdim.py (CUST's PARSED section).
"""

from __future__ import annotations

from typing import Any

# us-gaap concept -> (screen label, unit, kind). Kind: "pct" for a fraction, "money" for USD.
CONCEPTS: dict[str, tuple[str, str, str]] = {
    "ConcentrationRiskPercentage1": ("CONCENTRATION RISK % (BENCHMARK NOT STATED)", "pure", "pct"),
    "ConcentrationRiskPercentage2": ("CONCENTRATION RISK % (BENCHMARK NOT STATED)", "pure", "pct"),
    "EntityWideRevenueMajorCustomerPercentage": ("REVENUE FROM A MAJOR CUSTOMER, %", "pure", "pct"),
    "EntityWideRevenueMajorCustomerAmount": ("REVENUE FROM A MAJOR CUSTOMER, $", "USD", "money"),
}
TOTAL = 1.0  # a pure fact of exactly 1.0 is the 100% total row of a dimensional table
# Only the generic concentration concepts carry such total rows. A 100% EntityWideRevenueMajorCustomerPercentage is a real
# disclosure (one customer is all of revenue), so it is never marked as a total row.
TOTAL_CONCEPTS = frozenset({"ConcentrationRiskPercentage1", "ConcentrationRiskPercentage2"})
MAX_ROWS = 40

# Verdicts (the panel headline): what SEC company facts say about this company's customer concentration.
NONE = "NO CUSTOMER-CONCENTRATION FACT IN SEC DATA"
TOTALS_ONLY = "ONLY 100% TOTAL ROWS: THE CUSTOMER SPLIT IS NOT IN SEC DATA"
FOUND = "FACTS FOUND"
WHY_MISSING = ("COMPANIES TAG EACH CUSTOMER'S SHARE WITH XBRL DIMENSIONS (CUSTOMER, BENCHMARK); SEC'S COMPANY FACTS AND FRAMES APIS "
               "DROP DIMENSIONAL FACTS. READ THE CONCENTRATION NOTE IN THE 10-K (FIL) OR ASK `AI CHAIN`.")


def facts_of(body: dict[str, Any]) -> list[dict[str, Any]]:
    """Customer-concentration facts in one companyfacts answer, newest period first.

    One row per (concept, period, value): a value re-reported in later filings keeps its FIRST filing (when it became
    public), and the row says how many filings carried it. Each row: concept, label, kind, start, end, value, form, filed,
    accn, total (True for a 100% total row), filings.
    """
    gaap = ((body.get("facts") or {}).get("us-gaap")) or {}
    seen: dict[tuple, dict[str, Any]] = {}
    for concept, (label, unit, kind) in CONCEPTS.items():
        for f in ((gaap.get(concept) or {}).get("units") or {}).get(unit) or []:
            val = f.get("val")
            if not isinstance(val, (int, float)) or not f.get("end"):
                continue
            key = (concept, f.get("start"), f["end"], float(val))
            row = seen.get(key)
            if row is None:
                seen[key] = {"concept": concept, "label": label, "kind": kind, "start": f.get("start"), "end": f["end"],
                             "value": float(val), "form": f.get("form"), "filed": f.get("filed"), "accn": f.get("accn"),
                             "total": concept in TOTAL_CONCEPTS and float(val) == TOTAL, "filings": 1}
                continue
            row["filings"] += 1
            if (f.get("filed") or "9999") < (row["filed"] or "9999"):  # keep the first filing that made it public
                row.update(form=f.get("form"), filed=f.get("filed"), accn=f.get("accn"))
    rows = sorted(seen.values(), key=lambda r: (r["end"], r["filed"] or ""), reverse=True)
    return rows[:MAX_ROWS]


def verdict(rows: list[dict[str, Any]]) -> str:
    if not rows:
        return NONE
    return TOTALS_ONLY if all(r["total"] for r in rows) else FOUND


def frame_summary(frame: dict[int, dict]) -> dict[str, int]:
    """How many filers tag ConcentrationRiskPercentage1 without dimensions in one frame, and how many of those are 100% totals."""
    return {"filers": len(frame), "totals": sum(1 for r in frame.values() if r.get("val") == TOTAL)}
