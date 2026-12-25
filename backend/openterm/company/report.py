"""DES PDF: the company page as a short printable report (A4, built with fpdf2). Pure: data in, PDF bytes out; nothing is fetched here.

Every chapter names its source, and a chapter whose source failed says so. The PDF's built-in fonts know Latin-1 letters only, so amounts carry
the currency code (INR, USD) instead of a sign, and any other letter prints as `?`."""

from __future__ import annotations

import itertools
from datetime import UTC, datetime

from ..errors import DataError

NOTICE = "Made by OpenTerm from public sources. For information only, not advice. Prices can be delayed."
BLUE, GREY = (30, 80, 170), (120, 120, 120)


def latin(s: object) -> str:
    text = str(s).replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"').replace("–", "-").replace("—", "-").replace("₹", "INR ")
    return text.encode("latin-1", "replace").decode("latin-1")


_SHORT = ("FII", "DII", "SEBI", "EPS", "SEC", "USD", "INR", "NSE")


def plain(s: str) -> str:
    """Screen text in capitals as a normal sentence, with the known abbreviations left alone. A leading indent stays."""
    body = s.strip()
    words = " ".join(w if any(k in w for k in _SHORT) else w.lower() for w in body.split(" "))
    return s[:len(s) - len(s.lstrip())] + words[:1].upper() + words[1:]


def big(v: float | None) -> str:
    if v is None:
        return "-"
    for size, letter in ((1e12, "T"), (1e9, "B"), (1e6, "M")):
        if abs(v) >= size:
            return f"{v / size:,.2f}{letter}"
    return f"{v:,.0f}"


def pct(v: float | None, sign: bool = False) -> str:
    return "-" if v is None else f"{v * 100:{'+' if sign else ''}.1f}%"


def num(v: float | None) -> str:
    return "-" if v is None else f"{v:,.2f}"


def build(f: dict, figures: dict, news, owners, risk, stale: dict, now: datetime) -> bytes:
    from fpdf import FPDF

    name, cur, p = f["name"], f["currency"] or "", f["profile"]

    class Report(FPDF):
        def footer(self):
            self.set_y(-12)
            self.set_font("Helvetica", "", 7)
            self.set_text_color(*GREY)
            self.cell(0, 5, latin(f"{NOTICE}  Page {self.page_no()}/{{nb}}"), align="C")
            self.set_text_color(0)

    pdf = Report(format="A4")
    pdf.set_auto_page_break(True, margin=16)
    pdf.set_title(latin(f"{name} ({f['symbol']})"))
    pdf.set_creator("OpenTerm")
    pdf.alias_nb_pages()
    pdf.add_page()
    width = pdf.epw

    def line(text: str, size: float = 9, style: str = "", color=(0, 0, 0), h: float = 4.6) -> None:
        pdf.set_font("Helvetica", style, size)
        pdf.set_text_color(*color)
        pdf.multi_cell(0, h, latin(text), align="L", new_x="LMARGIN", new_y="NEXT")
        pdf.set_text_color(0)

    def chapter(title: str) -> None:
        if pdf.get_y() > pdf.h - 50:  # never leave a title alone at the foot of a page
            pdf.add_page()
        pdf.ln(3)
        line(title, 12, "B", h=7)

    def grid(header: list[str], rows: list[list[str]], first: float) -> None:
        """A plain table: the first column is text, the others are numbers on the right."""
        rest = (width - first) / max(len(header) - 1, 1)
        for i, row in enumerate([header, *rows]):
            pdf.set_font("Helvetica", "B" if i == 0 else "", 8.5)
            if pdf.get_y() > pdf.h - 22:
                pdf.add_page()
            for j, text in enumerate(row):
                w = first if j == 0 else rest
                text = latin(text)
                while pdf.get_string_width(text) > w - 2 and len(text) > 4:  # cut to fit, with dots, never over the next column
                    text = text[:-4] + "..."
                pdf.cell(w, 5, text, border="B", align="L" if j == 0 else "R")
            pdf.ln()

    line(name, 18, "B", h=9)
    place = ", ".join(x for x in (p.get("sector"), p.get("industry"), p.get("country")) if x)
    line(f"{f['symbol']}   {p.get('exchange') or ''}   {place}", 9, color=GREY)
    line(f"{num(f['price'])} {f['quoted'] or ''}" if f["price"] else "No price available", 14, "B", h=8)
    line(f"Report of {now:%d %b %Y, %H:%M} UTC. Source: {'Yahoo (accounts and prices)' if (f['facts'] or {}).get('cik') is None else 'SEC filings (accounts), Yahoo (prices)'}."
         + (" Some prices are older than usual (the source did not answer in time)." if stale.get("stale") else ""), 8, color=GREY)

    # --- one year of closing prices
    bars = f["bars"]
    points = [(t, c) for t, c in zip(bars["t"], bars["c"], strict=True) if c and t >= bars["t"][-1] - 365 * 86400] if bars else []
    chapter("Share price, last 12 months")
    if len(points) > 1:
        x0, y0, h = pdf.l_margin, pdf.get_y() + 1, 48
        lo, hi = min(c for _, c in points), max(c for _, c in points)
        t0, t1 = points[0][0], points[-1][0]
        pdf.set_draw_color(200)
        pdf.rect(x0, y0, width, h)
        pdf.set_draw_color(*BLUE)
        pdf.set_line_width(0.35)
        xy = [(x0 + width * (t - t0) / (t1 - t0), y0 + 2 + (h - 4) * (1 - (c - lo) / ((hi - lo) or 1))) for t, c in points]
        for (xa, ya), (xb, yb) in itertools.pairwise(xy):
            pdf.line(xa, ya, xb, yb)
        pdf.set_draw_color(0)
        pdf.set_line_width(0.2)
        pdf.set_y(y0 + h + 1)
        line(f"{datetime.fromtimestamp(t0, UTC):%d %b %Y} to {datetime.fromtimestamp(t1, UTC):%d %b %Y}. Highest close {num(hi)}, lowest close {num(lo)} {f['quoted'] or ''}.", 8, color=GREY)
    else:
        line("No price history available.")

    chapter("Key figures")
    pairs = [("Company value", f"{big(f['cap'])} {cur}"), ("Price to yearly profit (P/E)", num(figures.get("pe"))), ("P/E on expected profit", num(p.get("forward_pe"))),
             ("Price to book", num(figures.get("pb"))), ("Dividend yield", pct(p.get("dividend_yield"))), ("Return on equity", pct(figures.get("roe"))),
             ("Operating margin", pct(figures.get("om"))), ("Profit margin", pct(figures.get("nm"))), ("Debt to equity", num(figures.get("de"))),
             ("Price change, 1 month", pct(figures.get("r30"), True)), ("Price change, 6 months", pct(figures.get("r182"), True)), ("Price change, 1 year", pct(figures.get("r365"), True))]
    pdf.set_font("Helvetica", "", 9)
    for i in range(0, len(pairs), 2):
        for label, v in pairs[i:i + 2]:
            pdf.cell(width / 2 - 34, 5, label, border="B")
            pdf.cell(32, 5, latin(v), border="B", align="R")
            pdf.cell(2, 5, "")
        pdf.ln()

    chapter("Accounts by year")
    rows = f["rows"][-5:]
    if rows:
        lines = (("Sales", "revenue"), ("Operating profit", "operating_income"), ("Profit", "net_income"), ("Free cash flow", "fcf"), ("Owners' money (equity)", "equity"))
        body = [[label, *(big(r.get(k)) for r in rows)] for label, k in lines]
        body.append(["Sales growth", "-", *(pct(b["revenue"] / a["revenue"] - 1 if a.get("revenue") and b.get("revenue") is not None else None, True) for a, b in itertools.pairwise(rows))])
        grid([f"In {f['money']}", *(str(r["label"]) for r in rows)], body, 46)
        for n in f["notes"]:
            line(plain(n), 7.5, color=GREY, h=3.8)
    else:
        line("No accounts available from the source.")

    if risk is not None:
        chapter("Warnings from the exchange")
        if isinstance(risk, DataError):
            line(f"Could not be checked. {risk}")
        else:
            d = risk["data"]
            for x in d["flags"]:
                line(f"- {x['text']}")
            if not d["flags"]:
                line(f"None. Checked: {', '.join(d['checked']) or 'nothing could be checked'}.")
            for x in d["missing"]:
                line(f"Not checked: {x['check']}.", 8, color=GREY)

    chapter("Who owns the company")
    if isinstance(owners, DataError):
        line(f"Not available. {owners}")
    else:
        d = owners["data"]
        if d.get("sections"):  # an Indian company: the quarterly shareholding filing
            s = d["sections"][0]
            quarters = [c for c in s["columns"] if c["key"].startswith("q")][:4]
            grid(["Percent of all shares", *(c["title"].title() for c in quarters)], [[plain(str(r["who"])), *(pct(r.get(c["key"])) for c in quarters)] for r in s["rows"]], 92)
        else:
            top = (d.get("institutions") or [])[:8]
            line(f"Funds and institutions own {pct(d['breakdown'].get('institutions_pct'))}; company insiders own {pct(d['breakdown'].get('insiders_pct'))}.")
            if top:
                grid(["Largest holders", "Owns"], [[str(h["holder"]), pct(h["pct_held"])] for h in top], 120)

    chapter("Latest news")
    items = [] if isinstance(news, DataError) else (news["data"] if isinstance(news["data"], list) else news["data"].get("items", []))
    if isinstance(news, DataError):
        line(f"Not available. {news}")
    elif not items:
        line("No recent headlines.")
    for n in items[:8]:
        day = f"{datetime.fromtimestamp(n['published'], UTC):%d %b %Y}" if n.get("published") else "no date"
        line(f"{day}  {n['title']}  ({n.get('publisher') or n.get('source')})", 8.5)

    if p.get("description"):
        chapter("What the company does")
        line(p["description"], 8.5, h=4.2)
    if f["missing"]:
        chapter("Missing in this report")
        for m in f["missing"]:
            line(m, 8)
    return bytes(pdf.output())
