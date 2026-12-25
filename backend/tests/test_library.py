"""LIB and AI FILES (the user's own documents), AI CALL (Indian earnings calls). PDFs are made here; the model is scripted. Nothing touches the network."""

import json

import pytest
from fpdf import FPDF
from test_phase16_agent import FakeGateway, sse, text

from openterm.ai import library as L
from openterm.errors import DataError

MARGIN = "Operating margin rose to 24.6 percent because utilisation improved in the September quarter."
DEBT = "The company repaid borrowings of 1,250 crore rupees and now has no long term debt at all."


def pdf(*pages: str) -> bytes:
    p = FPDF()
    p.set_font("Helvetica", size=11)
    for t in pages:
        p.add_page()
        if t:
            p.multi_cell(0, 6, t)
    return bytes(p.output())


def add(client, name: str, data: bytes):
    return client.post(f"/api/library/upload?name={name}", content=data, headers={"content-type": "application/octet-stream"})


def scripted(client, points: list[dict]) -> FakeGateway:
    gw = FakeGateway(text(json.dumps({"points": points})))
    client.app.state.llm = gw
    return gw


def test_pages_keep_their_numbers_even_after_an_empty_page():
    assert [(n, t.strip()) for n, t in L.passages_of(L.pdf_pages(pdf("First page.", "", "Third page.")))] == [(1, "First page."), (3, "Third page.")]


@pytest.mark.parametrize(("raw", "want"), [("guid\x02ance", "guidance"), ("year\x02on-year growth", "year-on-year growth")])
def test_a_word_split_at_a_line_end_is_joined(raw, want):
    assert L._LINE_HYPHEN.sub(L._joined_word, raw) == want


def test_add_find_replace_and_remove(client):
    assert client.get("/api/library").json()["data"]["sections"][0]["rows"] == []
    assert add(client, "Annual%20Report%20%26%20Notes.pdf", pdf("Contents.", MARGIN, DEBT)).status_code == 200
    add(client, "note.txt", b"Copper prices are falling in London.")
    rows = client.get("/api/library?q=repaid borrowings").json()["data"]["sections"][0]["rows"]
    assert (rows[0]["file"], rows[0]["page"]) == ("Annual Report & Notes.pdf", 3)
    assert client.get("/api/library?q=copper").json()["data"]["sections"][0]["rows"][0]["page"] is None  # a text file has no pages
    add(client, "note.txt", b"Zinc prices are falling in London.")  # the same name again: the new text replaces the old one
    assert client.get("/api/library?q=copper").json()["data"]["sections"][0]["rows"] == []
    files = client.get("/api/library").json()["data"]["sections"][0]["rows"]
    assert sorted(f["name"] for f in files) == ["Annual Report & Notes.pdf", "note.txt"]
    gone = next(f["id"] for f in files if f["name"] == "note.txt")
    assert client.delete(f"/api/library/{gone}").json() == {"removed": "note.txt"}
    assert client.delete(f"/api/library/{gone}").status_code == 404
    assert client.get("/api/library?q=zinc").json()["data"]["sections"][0]["rows"] == []


@pytest.mark.parametrize(("name", "data", "said"), [
    ("broken.pdf", b"%PDF-1.4 nothing here", "DAMAGED"), ("movie.mp4", b"x", "UNSUPPORTED FILE TYPE"), ("noextension", b"x", "EXTENSION"), ("empty.txt", b"  ", "NO TEXT")])
def test_a_file_that_cannot_be_read_says_why(client, name, data, said):
    r = add(client, name, data)
    assert r.status_code == 400 and said in r.json()["error"]
    assert client.get("/api/library").json()["data"]["sections"][0]["rows"] == []


def test_the_library_is_limited(client, monkeypatch):
    monkeypatch.setattr(L, "MAX_FILES", 1)
    assert add(client, "a.txt", b"one").status_code == 200
    assert add(client, "a.txt", b"one again").status_code == 200  # a replacement is not a second file
    assert "REMOVE ONE FIRST" in add(client, "b.txt", b"two").json()["error"]


def test_an_answer_names_the_page_and_leaves_an_invented_quote_out(client):
    add(client, "report.pdf", pdf("Contents.", MARGIN, DEBT))
    gw = scripted(client, [{"claim": "Margins improved.", "quote": "Operating margin rose to 24.6 percent because utilisation improved", "section": "report.pdf, page 2"},
                           {"claim": "A dividend was promised.", "quote": "The board promises a dividend of ten rupees every year", "section": "report.pdf, page 3"}])
    ev = sse(client.post("/api/ai/files", json={"question": "How did the operating margin change?"}))
    quotes = next(e for e in ev if e["type"] == "quotes")["items"]
    assert [(q["verified"], q["section"]) for q in quotes] == [(True, "report.pdf, page 2"), (False, None)]
    done = ev[-1]
    assert done["type"] == "done" and done["grounded"] and "Margins improved" in done["answer"] and "dividend" not in done["answer"]
    sent = str(gw.calls)
    assert "report.pdf, page 2" in sent and "SEC filing" not in sent


def test_a_question_without_files_costs_nothing(client):
    gw = scripted(client, [])
    r = client.post("/api/ai/files", json={"question": "anything"})
    assert r.status_code == 404 and "LIB" in r.json()["error"] and not gw.calls


# --- AI CALL -----------------------------------------------------------------------------------------------------------------------------
FILED = [{"date": "2026-10-20 16:00", "kind": "Updates", "text": "Transcript of the Annual General Meeting", "url": "https://nsearchives.nseindia.com/corporate/agm.pdf"},
         {"date": "2026-10-14 16:00", "kind": "Con. Call Updates", "text": "has informed the Exchange about Transcript", "url": "https://nsearchives.nseindia.com/corporate/call.pdf"}]


@pytest.fixture
def filed(client, monkeypatch):
    asked: list[str] = []
    india = client.app.state.service.india

    async def listed(symbol):
        return FILED

    async def fetch(url):
        asked.append(url)
        return pdf("Letter to the exchange.", *[f"Speaker {n}: {MARGIN} We expect demand to stay strong next year. " * 9 for n in range(6)])

    monkeypatch.setattr(india, "transcripts", listed)
    monkeypatch.setattr(india, "announcement_pdf", fetch)
    return asked


def test_a_call_summary_reads_the_newest_call_and_not_the_agm(client, filed):
    scripted(client, [{"claim": "Management expects strong demand.", "quote": "We expect demand to stay strong next year.", "section": "Page 2"}])
    ev = sse(client.post("/api/ai/call", json={"symbol": "TCS.NS"}))
    assert filed == [FILED[1]["url"]]
    head = next(e for e in ev if e["type"] == "filing")
    assert (head["symbol"], head["form"], head["filed"], head["source"]) == ("TCS.NS", "EARNINGS CALL", "2026-10-14", "NSE")
    assert next(e for e in ev if e["type"] == "quotes")["items"][0]["section"].startswith("Page ")
    assert ev[-1]["grounded"]


def test_a_call_that_cannot_be_read_says_why(client, filed, monkeypatch):
    r = client.post("/api/ai/call", json={"symbol": "AAPL"})
    assert r.status_code == 400 and "AI FILING AAPL EARNINGS" in r.json()["error"]

    async def letter(url):
        return pdf("Please find the transcript at our website.")

    monkeypatch.setattr(client.app.state.service.india, "announcement_pdf", letter)
    r = client.post("/api/ai/call", json={"symbol": "TCS.NS"})
    assert r.status_code == 404 and "ONLY A LETTER" in r.json()["error"]


@pytest.mark.parametrize("url", ["https://evil.example/corporate/a.pdf", "https://nsearchives.nseindia.com/other/a.pdf", "https://nsearchives.nseindia.com/corporate/../a.pdf", "http://nsearchives.nseindia.com/corporate/a.pdf"])
def test_only_filed_pdfs_on_nse_are_fetched(client, url):
    with pytest.raises(DataError):
        client.portal.call(client.app.state.service.india.announcement_pdf, url)
