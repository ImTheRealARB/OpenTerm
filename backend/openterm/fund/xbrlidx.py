"""Real filing dates for XBRL frames values, from EDGAR's quarterly XBRL index. Pure (the fetch is in providers/sec.py).

WHY: the frames API (fund/frames.py) gives each filer's value with its accession number (`accn`) but NO filing date. The
live EQS screener wants to show when each row's numbers became public. EDGAR publishes, per calendar quarter, a plain-text
list of every filing that carries XBRL, with its filing date:

    https://www.sec.gov/Archives/edgar/full-index/<year>/QTR<q>/xbrl.idx   (about 5 MB, ~0.6 MB gzipped, ~56,000 lines)

    CIK|Company Name|Form Type|Date Filed|Filename
    320193|Apple Inc.|10-Q|2026-01-30|edgar/data/320193/0000320193-26-000006.txt

The file name ends in the accession number, so `accn -> date filed` is one dictionary lookup per value.

A frame keeps the LAST filing that reported a value (a 10-K re-reports last year's numbers as comparatives), so a value
can carry a later filing than the one that first disclosed it. The FILED date is therefore "the filing this number comes
from", which is what the screen shows; the panel note says so.
"""

from __future__ import annotations

from datetime import date

# Forms frames take values from: annual and quarterly reports of US and foreign filers, and their amendments.
# 8-Ks also appear in xbrl.idx (cover-page tags only) and are dropped: they are most of the file and never feed a frame.
PERIODIC = frozenset({"10-K", "10-Q", "10-KT", "10-QT", "20-F", "40-F", "10-K405"})
# A 10-K re-reports three years of income statement, so a CY2024 value can come from a 10-K filed in late 2026 (Apple's
# CY2024 revenue frame value is from its 10-K of 2026-11-03): three years of indexes after the year's Q3 cover that.
MAX_QUARTERS = 12
CLOSED_TTL = 30 * 86400.0  # a past quarter's index never changes
OPEN_TTL = 86400.0  # the current quarter's index grows every business day


def parse(text: str) -> dict[str, str]:
    """{accession: "YYYY-MM-DD"} for the periodic reports in one xbrl.idx file. Raises ValueError if it is not one."""
    if "CIK|Company Name|Form Type|Date Filed|Filename" not in text:
        raise ValueError("NOT AN EDGAR XBRL INDEX (LAYOUT CHANGED OR SEC REFUSED THE REQUEST)")
    out: dict[str, str] = {}
    for line in text.splitlines():
        parts = line.split("|")
        if len(parts) != 5 or not parts[0].isdigit():
            continue  # header, dashes, blank lines
        form, filed, filename = parts[2], parts[3], parts[4]
        if form.removesuffix("/A") not in PERIODIC:
            continue
        # edgar/data/320193/0000320193-26-000006.txt -> 0000320193-26-000006
        out[filename.rsplit("/", 1)[-1].removesuffix(".txt")] = filed
    return out


def quarters(year: int, today: date) -> list[tuple[int, int]]:
    """The (year, quarter) indexes that can hold filings for calendar-year `year` values: from its Q3 to today's quarter.

    Q3 is the earliest: a fiscal year ending in June lands in that calendar year and its 10-K is filed from August on.
    Capped at MAX_QUARTERS so an old year does not load a decade of indexes (its later re-reports are then unknown).
    """
    out: list[tuple[int, int]] = []
    y, q = year, 3
    last = (today.year, (today.month - 1) // 3 + 1)
    while (y, q) <= last and len(out) < MAX_QUARTERS:
        out.append((y, q))
        y, q = (y + 1, 1) if q == 4 else (y, q + 1)
    return out


def ttl(year: int, qtr: int, today: date) -> float:
    """How long one quarter's index stays cached: a month once the quarter is over, a day while it is still open."""
    return OPEN_TTL if (year, qtr) == (today.year, (today.month - 1) // 3 + 1) else CLOSED_TTL


def row_filed(accns: list[str | None], dates: dict[str, str]) -> str | None:
    """The latest filing date among a row's accessions; None (unknown) when any of them is not in the loaded indexes,
    because the missing one could be the latest. Empty accessions (a field the filer does not report) are skipped."""
    found: list[str] = []
    for a in accns:
        if not a:
            continue
        d = dates.get(a)
        if d is None:
            return None
        found.append(d)
    return max(found) if found else None
