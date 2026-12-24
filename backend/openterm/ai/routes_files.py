"""Answers from documents that are not SEC filings, with the same quote checking as `AI FILING` (`routes_filing.quoted_answer`):

    /api/library            LIB: the user's own documents (list, add, search by words, remove). No AI, no key.
    POST /api/ai/files      AI FILES <question>: an answer from those documents, each point with its file and page.
    POST /api/ai/call       AI CALL <SYMBOL> [question]: the newest earnings call of an Indian company, from the transcript it filed with NSE.
"""

from __future__ import annotations

import asyncio
import re
import time

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response

from .. import api as api_mod
from .. import http_util
from ..errors import DataError
from ..idents import AI_SYMBOL_RE
from ..research.table import col, head, payload, section
from ..responses import OrjsonRoute
from ..userdata import UserDataError
from . import filings
from .library import MAX_BYTES, Library, LibraryError, pdf_pages
from .routes import MAX_QUESTION, _body, _models, _stream, ai_settings, audit, router
from .routes_filing import TOOL, quoted_answer

library_router = APIRouter(prefix="/api/library", route_class=OrjsonRoute)
LOCAL = "YOUR FILES CAN ONLY BE USED FROM THIS MACHINE"
HITS = 8  # passages sent to the model for one question


def library(request: Request) -> Library:
    return request.app.state.library


def _refused(request: Request) -> Response | None:
    return None if http_util.loopback(request) else http_util.error_response(403, "forbidden", LOCAL)


def _env(data: dict) -> dict:
    now = time.time()
    return {"data": data, "source": "library", "as_of": now, "age_s": 0.0, "stale": False, "fallback_from": []}


@library_router.get("")
async def library_list(request: Request, q: str = Query("", max_length=200)):
    """LIB: the files, or with `q` the passages that match best (a word search: no AI and nothing leaves the machine)."""
    if no := _refused(request):
        return no
    lib = library(request)
    files = await lib.files()
    tops = [head("FILES", str(len(files))), head("PAGES", f"{sum(f['pages'] for f in files):,}")]
    if q.strip():
        try:
            hits = await lib.search(q, 30)
        except filings.FilingsError as e:
            return http_util.error_response(500, "unavailable", str(e))
        rows = [{"file": h["file"], "page": h["page"], "text": " ".join(h["text"].split())[:600]} for h in hits]
        return _env(payload(None, f"My files: {q.strip()}", [*tops, head("PASSAGES FOUND", str(len(rows)))], [
            section("hits", "PASSAGES", [col("file", "FILE", width=34), col("page", "PAGE", "int"), col("text", "TEXT", width=140)], rows,
                    "Best match first. A word search: AI FILES and your question writes an answer from these files." if rows else "No page of your files has these words.")],
            [], "library"))
    rows = [{"id": f["id"], "name": f["name"], "pages": f["pages"], "size": f["bytes"] / 1e6, "added": time.strftime("%Y-%m-%d", time.localtime(f["added_at"])),
             "how": "scan, read by OCR: may contain errors" if f["ocr"] else None} for f in files]
    return _env(payload(None, "My files", tops, [
        section("files", "FILES", [col("name", "FILE", width=60), col("pages", "PAGES", "int"), col("size", "MB", "num"), col("added", "ADDED", "date"), col("how", "NOTE", width=40)], rows,
                "LIB and a few words finds the pages. AI FILES and a question writes an answer that names the page." if rows
                else "No files yet. Press U to add an annual report, a broker note or any PDF, Word, Excel or text file.")],
        ["ONLY THE TEXT OF A FILE IS KEPT, ON THIS COMPUTER. AN AI QUESTION SENDS THE MATCHING PASSAGES TO YOUR AI MODEL AND NOTHING ELSE"], "library"))


@library_router.post("/upload")
async def library_upload(request: Request, name: str = ""):
    if no := _refused(request):
        return no
    name = re.sub(r"[^\w.\- ()&,'+]+", "_", name.replace("..", "."))[-100:].strip()  # only a label here: it never becomes a path
    if "." not in name:
        return http_util.error_response(400, "bad_request", "THE FILE NAME NEEDS AN EXTENSION SUCH AS .pdf")
    try:
        data = await http_util.read_capped(request, MAX_BYTES)
        return {"file": await library(request).add(name, data)}
    except UserDataError as e:
        return http_util.error(e)
    except ValueError as e:  # LibraryError and the readers' own messages
        return http_util.error_response(400, "bad_request", str(e))


@library_router.delete("/{file_id}")
async def library_remove(request: Request, file_id: str):
    if no := _refused(request):
        return no
    try:
        return {"removed": await library(request).remove(file_id)}
    except LibraryError as e:
        return http_util.error_response(404, "not_found", str(e))


async def _question(request: Request, required: bool) -> tuple[dict, str, str, str] | Response:
    """-> (body, question, model, provider), or the error to answer with."""
    body = await _body(request)
    if isinstance(body, Response):
        return body
    q = body.get("question")
    q = q.strip() if isinstance(q, str) else ""
    if len(q) > MAX_QUESTION or (required and not q):
        return http_util.error_response(400, "bad_request", f"QUESTION MUST BE 1-{MAX_QUESTION} CHARACTERS")
    names = _models(body, await ai_settings(request))
    if names is None:
        return http_util.error_response(400, "bad_request", "MODEL OR PROVIDER NAME IS NOT VALID")
    return body, q, *names


@router.post("/files")
async def ai_files(request: Request):
    t0 = time.perf_counter()
    got = await _question(request, required=True)
    if isinstance(got, Response):
        return got
    _, question, model, provider = got
    lib = library(request)
    files = await lib.files()
    if not files:
        return http_util.error_response(404, "not_found", "NO FILES YET: OPEN LIB AND PRESS U TO ADD ONE")
    try:
        found = await lib.search(question, HITS)
    except filings.FilingsError as e:
        return http_util.error_response(500, "unavailable", str(e))
    sections = await lib.sections(found)
    hits = [filings.Hit(f"P{n}", h["label"], h["text"], 0.0) for n, h in enumerate(found, 1)]
    names = ", ".join(dict.fromkeys(h["file"] for h in found))
    src = filings.ParsedFiling("", f"{len(files)} FILE{'S' if len(files) != 1 else ''}", "", "", "", time.time(), sections,
                               [filings.Passage(h.section, h.text) for h in hits], filings.normalise("\n".join(s.text for s in sections)))
    events = quoted_answer(api_mod.llm_of(request), src, hits, question, model, provider, preset="files", source="MY FILES",
                           what="the user's own documents", label=f"Documents: {names[:400]}. The section label above a passage names its file and page.")
    return _stream(request, t0, audit(request, events, "ai_files", filings.FILING_SYSTEM, question, [TOOL], model, provider))


# --- earnings calls of Indian companies --------------------------------------------------------------------------------------------------
CALL_QUESTION = "What did management say in this earnings call about results, demand, margins, plans and outlook, and what did analysts press them on?"
CALL_THEMES = {
    "results": "revenue growth quarter profit crore percent year on year sequential",
    "outlook": "outlook guidance expect confident next quarter financial year target aspiration",
    "demand": "demand clients customers orders deal wins pipeline volume market share",
    "margins": "margin cost pricing wage raw material operating leverage improvement pressure",
    "plans": "capex investment acquisition expansion capacity launch hiring debt dividend",
    "risks": "challenge uncertainty risk delay decline slowdown competition regulatory concern",
}
CALL_SYSTEM = """
This is an EARNINGS CALL. Say in each claim who speaks when the passage shows it (management, or an analyst who asks). Put results first, then the
outlook and any target with its number, then demand, margins, plans and risks. A statement about the future is management's view and not a fact: write
"management expects". Leave out greetings and call logistics."""
NOT_A_CALL = re.compile(r"annual general|\bagm\b|\begm\b|postal|extraordinary", re.IGNORECASE)
MIN_CALL_CHARS = 6000  # a covering letter with a web link is one page; a real transcript is ten or more


async def load_call(request: Request, symbol: str) -> filings.ParsedFiling:
    """The newest earnings call transcript the company filed with NSE. The parsed text is kept for the next question about the same call."""
    india = http_util.svc(request).india
    listed = await india.transcripts(symbol)
    calls = [r for r in listed if not NOT_A_CALL.search(r["text"])]
    if not calls:
        raise DataError("not_found", f"{symbol} FILED NO CALL TRANSCRIPT WITH NSE IN THE LAST 6 MONTHS", f"{symbol} FIL shows everything it filed")
    cache = request.app.state.ai_calls
    row = calls[0]
    if row["url"] not in cache:
        pages = await asyncio.to_thread(pdf_pages, await india.announcement_pdf(row["url"]))
        if sum(map(len, pages)) < MIN_CALL_CHARS:
            raise DataError("not_found", f"{symbol} FILED ONLY A LETTER WITH A LINK, NOT THE TRANSCRIPT ITSELF", row["url"])
        sections = [filings.Section(f"Page {n}", text) for n, text in enumerate(pages, 1) if text]
        cache[row["url"]] = filings.ParsedFiling(symbol, "EARNINGS CALL", row["date"][:10], "", row["url"], time.time(), sections, filings.make_passages(sections),
                                                 filings.normalise("\n".join(s.text for s in sections)))
        while len(cache) > 3:
            cache.popitem(last=False)
    return cache[row["url"]]


@router.post("/call")
async def ai_call(request: Request):
    t0 = time.perf_counter()
    got = await _question(request, required=False)
    if isinstance(got, Response):
        return got
    body, question, model, provider = got
    symbol = str(body.get("symbol") or "").upper()
    if not AI_SYMBOL_RE.match(symbol):
        return http_util.error_response(400, "bad_request", "SYMBOL IS NOT VALID")
    if not symbol.endswith((".NS", ".BO")):
        return http_util.error_response(400, "unsupported", f"AI CALL READS INDIAN COMPANIES. US COMPANIES DO NOT FILE CALL TRANSCRIPTS: AI FILING {symbol} EARNINGS READS THE RESULTS RELEASE")
    try:
        call = await load_call(request, symbol)
        asked = [question] if question else list(CALL_THEMES.values())
        hits = await asyncio.to_thread(filings.retrieve, call.passages, asked, HITS if question else 3, HITS if question else 3 * len(CALL_THEMES))
    except DataError as e:
        return http_util.error(e)
    except (LibraryError, filings.FilingsError) as e:
        return http_util.error_response(422, "bad_filing", str(e))
    events = quoted_answer(api_mod.llm_of(request), call, hits, question or CALL_QUESTION, model, provider, preset="call", extra=CALL_SYSTEM, source="NSE",
                           what="ONE earnings call transcript", label=f"Call: {symbol}, transcript filed {call.filed}.")
    return _stream(request, t0, audit(request, events, "ai_call", filings.FILING_SYSTEM, f"{symbol} {question or 'SUMMARY'}", [TOOL], model, provider))
