"""GP drawings (Phase 19 trend line / horizontal line / fib; Phase 21 the full toolbox), stored per symbol in `kv` under
`drawings:<SYMBOL>`.

A drawing is anchored in (time, price), never in pixels or bar numbers, so it survives a change of range or interval. Strict
validation: unknown fields are refused so a typo is never stored silently.
"""

import math
import re
import time

import aiosqlite
import orjson

from .idents import STORED_SYMBOL_RE
from .symbols import resolve
from .userdata import UserDataError

MAX_DRAWINGS = 200
# Anchors each tool takes, as (fewest, most): only PATH and BRUSH (a hand-drawn line) vary. Mirrors `TOOLS` in frontend/src/chart/drawings.ts
# (test_ts_mirrors-style check in test_phase21_drawings.py keeps the two lists equal).
POINTS: dict[str, tuple[int, int]] = {
    "TREND": (2, 2), "HLINE": (1, 1), "FIB": (2, 2),
    "RAY": (2, 2), "XLINE": (2, 2), "VLINE": (1, 1), "CROSS": (1, 1),
    "PCHAN": (3, 3), "REGCH": (2, 2), "RECT": (2, 2), "ELLIPSE": (2, 2), "TRI": (3, 3), "PATH": (2, 10),
    "TEXT": (1, 1), "NOTE": (1, 1), "ARROWUP": (1, 1), "ARROWDN": (1, 1),
    "PRANGE": (2, 2), "DRANGE": (2, 2), "MEASURE": (2, 2),
    "FIBEXT": (3, 3), "FIBTIME": (2, 2), "FIBFAN": (2, 2), "PITCHFORK": (3, 3), "GANNFAN": (2, 2),
    "LONG": (3, 3), "SHORT": (3, 3),
    "XABCD": (5, 5), "ELLIOTT5": (6, 6), "ELLIOTTABC": (4, 4),
    "BRUSH": (2, 200), "ICON": (1, 1),
    "SEG": (2, 2), "INFO": (2, 2),
}
ID_MAX = 24
LABEL_MAX = 200
# Phase 21: the stored document says which drawing schema wrote it (1 = Phase 19 id/kind/pts only, 2 = adds the optional
# label / hidden / locked fields, 3 = adds the optional color / width / dash, 4 = adds the kinds BRUSH and ICON,
# 5 = adds the kind SEG, a line that ends at its two points). Old documents need no change.
SCHEMA_VERSION = 5
_REQUIRED = {"id", "kind", "pts"}
_OPTIONAL = {"label", "hidden", "locked", "color", "width", "dash"}
COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}\Z")
WIDTHS = (1, 2, 3, 4)
DASHES = ("dashed", "dotted")


def _bad(msg: str) -> UserDataError:
    return UserDataError("bad_request", f"DRAWINGS: {msg}")


def _num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def validate(raw) -> list[dict]:
    if not isinstance(raw, list):
        raise _bad("drawings MUST BE A LIST")
    if len(raw) > MAX_DRAWINGS:
        raise UserDataError("too_large", f"DRAWINGS: OVER {MAX_DRAWINGS} PER SYMBOL")
    out: list[dict] = []
    seen: set[str] = set()
    for d in raw:
        # Unknown fields are refused (a typo is never stored silently); label / hidden / locked are optional.
        if not isinstance(d, dict) or not _REQUIRED <= set(d) or set(d) - _REQUIRED - _OPTIONAL:
            raise _bad("EACH DRAWING NEEDS id, kind AND pts (label, hidden, locked, color, width, dash OPTIONAL)")
        did, kind, pts = d["id"], d["kind"], d["pts"]
        if not isinstance(did, str) or not 1 <= len(did) <= ID_MAX:
            raise _bad(f"id MUST BE 1-{ID_MAX} CHARACTERS")
        if did in seen:
            raise _bad(f"DUPLICATE id {did[:12]}")
        seen.add(did)
        if kind not in POINTS:
            raise _bad(f"kind MUST BE ONE OF {' '.join(POINTS)}")
        lo, hi = POINTS[kind]
        if not isinstance(pts, list) or not lo <= len(pts) <= hi:
            raise _bad(f"{kind} NEEDS {lo if lo == hi else f'{lo}-{hi}'} POINT(S)")
        clean = []
        for p in pts:
            if not isinstance(p, dict) or set(p) != {"t", "p"} or not _num(p["t"]) or not _num(p["p"]) or p["t"] < 0:
                raise _bad("EACH POINT NEEDS FINITE t (EPOCH SECONDS >= 0) AND p")
            clean.append({"t": p["t"], "p": p["p"]})
        item: dict = {"id": did, "kind": kind, "pts": clean}
        if "label" in d:
            if not isinstance(d["label"], str) or len(d["label"]) > LABEL_MAX:
                raise _bad(f"label MUST BE TEXT OF AT MOST {LABEL_MAX} CHARACTERS")
            item["label"] = d["label"]
        for flag in ("hidden", "locked"):
            if flag in d:
                if not isinstance(d[flag], bool):
                    raise _bad(f"{flag} MUST BE true OR false")
                item[flag] = d[flag]
        if "color" in d:
            if not isinstance(d["color"], str) or not COLOR_RE.match(d["color"]):
                raise _bad("color MUST LOOK LIKE #2962ff")
            item["color"] = d["color"]
        if "width" in d:
            if isinstance(d["width"], bool) or d["width"] not in WIDTHS:
                raise _bad("width MUST BE 1, 2, 3 OR 4")
            item["width"] = d["width"]
        if "dash" in d:
            if d["dash"] not in DASHES:
                raise _bad("dash MUST BE dashed OR dotted")
            item["dash"] = d["dash"]
        out.append(item)
    return out


def key_of(raw_symbol: str) -> str:
    symbol = resolve(raw_symbol)
    if not STORED_SYMBOL_RE.match(symbol):
        raise _bad(f"BAD SYMBOL: {raw_symbol[:24]}")
    return symbol


class DrawingsStore:
    def __init__(self, db: aiosqlite.Connection):
        self.db = db

    async def get(self, raw_symbol: str) -> dict:
        symbol = key_of(raw_symbol)
        async with self.db.execute("SELECT value FROM kv WHERE key=?", (f"drawings:{symbol}",)) as cur:
            row = await cur.fetchone()
        if not row:
            return {"symbol": symbol, "drawings": [], "updated_at": None}
        doc = orjson.loads(row[0])
        return {"symbol": symbol, "drawings": doc.get("drawings", []), "updated_at": doc.get("updated_at")}

    async def put(self, raw_symbol: str, drawings) -> dict:
        symbol = key_of(raw_symbol)
        clean = validate(drawings)
        doc = {"v": SCHEMA_VERSION, "drawings": clean, "updated_at": time.time()}
        await self.db.execute(
            "INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (f"drawings:{symbol}", orjson.dumps(doc)),
        )
        await self.db.commit()
        return {"symbol": symbol, **doc}
