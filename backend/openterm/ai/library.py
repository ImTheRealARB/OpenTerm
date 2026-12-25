"""LIB: the user's own documents (annual reports, broker notes, contracts), searchable by page and usable for AI answers that name the page.

Only the TEXT of a file is kept, one string per page, in the `library_files` table of the local database: the file itself stays where the user has it,
and nothing leaves this machine except the few passages an AI question sends to the model the user chose.

Search is SQLite's full-text index over all pages of all files. It is built in memory the first time it is needed after a change (about a second for the
largest library allowed) and then answers in milliseconds.
"""

from __future__ import annotations

import asyncio
import re
import sqlite3
import threading
import time
import uuid
import zlib
from typing import Any

import msgpack

from . import doc
from .filings import FilingsError, Passage, Section, fts_query, make_passages, normalise

MAX_BYTES = 40 * 1024 * 1024  # Indian annual reports are often 10 to 30 MB
MAX_FILES = 50
MAX_CHARS = 25_000_000  # all files together: about 25 annual reports
MAX_PAGES = 1500
_PDFIUM = threading.Lock()  # the PDF engine may only be used by one thread at a time
SQL_COLS = "id, name, kind, bytes, pages, chars, ocr, added_at"


class LibraryError(ValueError):
    """Shown on screen as it is."""


# pdfium puts this mark where a hyphen ended a line: a split word ("guid" + "ance") or a real hyphen ("year" + "on-year").
_LINE_HYPHEN = re.compile("[\x02\ufffe](\\S*)")


def _joined_word(m: re.Match) -> str:
    return ("-" if "-" in m[1] else "") + m[1]


def pdf_pages(data: bytes) -> list[str]:
    """The text of each page. pdfium (the PDF engine of Chrome) reads a 300 page report in about a second; a Python reader takes a minute."""
    import pypdfium2 as pdfium

    with _PDFIUM:
        try:
            pdf = pdfium.PdfDocument(data)
        except pdfium.PdfiumError as e:
            raise LibraryError("THE PDF CANNOT BE OPENED: IT IS DAMAGED OR HAS A PASSWORD") from e
        try:
            if len(pdf) > MAX_PAGES:
                raise LibraryError(f"THE PDF HAS {len(pdf)} PAGES: THE LIMIT IS {MAX_PAGES}")
            out = []
            for i in range(len(pdf)):
                page = pdf[i]
                text = page.get_textpage()
                out.append(_LINE_HYPHEN.sub(_joined_word, text.get_text_bounded().replace("\r\n", "\n")).strip())
                text.close()
                page.close()
            return out
        finally:
            pdf.close()


def read_pages(name: str, data: bytes) -> tuple[str, list[str], bool]:
    """-> (kind, text per page, came from OCR). Only a PDF has real pages; any other file is one page. Raises ValueError with a message for the screen."""
    if not name.lower().endswith(".pdf"):
        kind, text = doc.extract_text(name, data)
        return kind, [text], False
    pages = pdf_pages(data)
    if any(pages):
        return "pdf", pages, False
    return "pdf", [doc.ocr_pdf(data)], True  # a scan: Tesseract reads it when installed, else the error says how to get it


def label(name: str, page: int, pages: int) -> str:
    return f"{name}, page {page}" if pages > 1 else name


def passages_of(pages: list[str]) -> list[tuple[int, str]]:
    """(page number, text) pieces. A piece never crosses a page, so the page named with it is always right."""
    return [(int(p.section), p.text) for p in make_passages([Section(str(n), text) for n, text in enumerate(pages, 1)])]


class Library:
    def __init__(self, db: Any):
        self.db = db
        self._lock = asyncio.Lock()
        self._index: tuple[sqlite3.Connection, list[tuple[str, str, int, int, str]]] | None = None  # rows: (file id, file name, page, pages, text)

    async def files(self) -> list[dict]:
        async with self.db.execute(f"SELECT {SQL_COLS} FROM library_files ORDER BY added_at DESC") as cur:
            rows = await cur.fetchall()
        return [{**dict(zip(SQL_COLS.split(", "), r, strict=True)), "ocr": bool(r[6])} for r in rows]

    async def pages(self, file_id: str) -> list[str]:
        async with self.db.execute("SELECT body FROM library_files WHERE id = ?", (file_id,)) as cur:
            row = await cur.fetchone()
        if row is None:
            raise LibraryError("THAT FILE IS NOT IN THE LIBRARY")
        return msgpack.unpackb(await asyncio.to_thread(zlib.decompress, row[0]))

    async def add(self, name: str, data: bytes) -> dict:
        """Reads a file and keeps its text. The same name again replaces the older copy."""
        kind, pages, ocr = await asyncio.to_thread(read_pages, name, data)
        chars = sum(map(len, pages))
        others = [f for f in await self.files() if f["name"] != name]
        if len(others) >= MAX_FILES:
            raise LibraryError(f"THE LIBRARY HOLDS {MAX_FILES} FILES: REMOVE ONE FIRST")
        if sum(f["chars"] for f in others) + chars > MAX_CHARS:
            raise LibraryError("THE LIBRARY IS FULL: REMOVE A LARGE FILE FIRST")
        row = {"id": uuid.uuid4().hex[:12], "name": name, "kind": kind, "bytes": len(data), "pages": len(pages), "chars": chars, "ocr": ocr, "added_at": time.time()}
        body = await asyncio.to_thread(lambda: zlib.compress(msgpack.packb(pages)))
        async with self._lock:
            await self.db.execute("DELETE FROM library_files WHERE name = ?", (name,))
            await self.db.execute(f"INSERT INTO library_files ({SQL_COLS}, body) VALUES (?,?,?,?,?,?,?,?,?)", (*row.values(), body))
            await self.db.commit()
            self._index = None
        return row

    async def remove(self, file_id: str) -> str:
        async with self._lock:
            async with self.db.execute("SELECT name FROM library_files WHERE id = ?", (file_id,)) as cur:
                row = await cur.fetchone()
            if row is None:
                raise LibraryError("THAT FILE IS NOT IN THE LIBRARY")
            await self.db.execute("DELETE FROM library_files WHERE id = ?", (file_id,))
            await self.db.commit()
            self._index = None
        return row[0]

    async def _build(self) -> tuple[sqlite3.Connection, list]:
        async with self._lock:
            if self._index is None:
                rows = []
                for f in await self.files():
                    pages = await self.pages(f["id"])
                    rows += [(f["id"], f["name"], n, len(pages), text) for n, text in await asyncio.to_thread(passages_of, pages)]
                self._index = await asyncio.to_thread(_fts, rows)
            return self._index

    async def search(self, question: str, limit: int = 8) -> list[dict]:
        """The passages that match best: [{id, file, page, label, text}]."""
        db, rows = await self._build()
        match = fts_query(question)
        if not match:
            return []
        hits = await asyncio.to_thread(lambda: db.execute("SELECT rowid FROM p WHERE p MATCH ? ORDER BY bm25(p), rowid LIMIT ?", (match, limit)).fetchall())
        out = []
        for (i,) in hits:
            file_id, name, page, pages, text = rows[i - 1]
            out.append({"id": file_id, "file": name, "page": page if pages > 1 else None, "label": label(name, page, pages), "text": text})
        return out

    async def sections(self, hits: list[dict]) -> list[Section]:
        """The full pages the hits came from, in reading order: a quote is checked against the whole page and not only against the passage."""
        out = []
        for file_id in dict.fromkeys(h["id"] for h in hits):
            pages = await self.pages(file_id)
            name = next(h["file"] for h in hits if h["id"] == file_id)
            wanted = sorted({h["page"] or 1 for h in hits if h["id"] == file_id})
            out += [Section(label(name, n, len(pages)), pages[n - 1]) for n in wanted]
        return out


def _fts(rows: list[tuple]) -> tuple[sqlite3.Connection, list[tuple]]:
    try:
        db = sqlite3.connect(":memory:", check_same_thread=False)  # built and read by worker threads, never two at once (see `_build`)
        db.execute("CREATE VIRTUAL TABLE p USING fts5(body, tokenize='porter unicode61')")
    except sqlite3.OperationalError as e:
        raise FilingsError(f"SQLITE FTS5 IS NOT AVAILABLE IN THIS PYTHON BUILD, SO THE LIBRARY CANNOT BE SEARCHED ({e})") from e
    db.executemany("INSERT INTO p (rowid, body) VALUES (?,?)", [(i, r[4]) for i, r in enumerate(rows, 1)])
    return db, rows


def as_passages(hits: list[dict]) -> list[Passage]:
    return [Passage(h["label"], h["text"]) for h in hits]


def joined(sections: list[Section]) -> str:
    return normalise("\n".join(s.text for s in sections))

