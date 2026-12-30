"""N TRENDS: what the headlines talk about more than they did in the days before.

All curated news feeds together carry about a thousand headlines of the last days. Every word and two-word phrase is counted once per headline, in the
last 24 hours and in the four days before. A topic ranks high when it appears far more often than its earlier share would explain:

    expected = headlines of the last day x (share of earlier headlines with the topic)
    score    = (seen - expected) / square root of (expected + 1)

The square root makes 30 instead of 20 count for less than 10 instead of 0, which is what "new" means. Pure counting: no model, no AI.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from typing import Any

from .providers.news import merge
from .research.table import col, head, payload, section

DAY_S = 86400
EARLIER_DAYS = 4
MIN_HEADLINES = 4
MIN_PUBLISHERS = 3  # one outlet repeating itself is not a trend
TOP = 40
TTL_S = 300.0
_WORD = re.compile(r"[A-Za-z0-9][A-Za-z0-9&.'’]*[A-Za-z0-9]|[A-Za-z]")
# Words that carry no topic: grammar, the language of headlines, and the vocabulary every market story shares.
STOP = frozenset("""
a about above across after again against ahead all also am amid among amp an analysis and announce announced announces another any apr april are around as at
aug august away back bad be because been before begin begins being below best between big bigger biggest billion bn both bse business but buy by came can
can't cent central ceo check chief climb climbs close closed closes come comes companies company could cr crore day days deal deals dec december did do does
don't done down drop dropped drops due during each early earnings east eight end ended ends est et even every explained explainer fall falling falls feb
february federal fell few firm firms first five for four friday from full fy26 fy27 fy28 gain gained gains get gets give given gives global go goes going gone
good got great growth guide had half has have having he help helps her here here's high higher highest highlights his hit hits hold how hundred i i'm if in
index indices inr international into investor investors is isn't ist it it's its jan january jul july jump jumped jumps jun june just keep keeps kept know
known lakh last late latest launch launched launches least less let lets like likely live ll long look looking looks loss losses low lower lowest made make
makes man many mar march market markets may me men might million mn monday month months more most much must my national near nearly need needs new news next
nifty nine no nor north not nov november now nse oct october of off old on one only onto open opened opens opinion or other our out over own pct people per
percent photos plan planned plans pm price prices profit put puts q1 q2 q3 q4 quarter quarterly quot rating re record report reported reports result results
revenue review rise rises rising rose rs s said sales same saturday say says see seen sees sell sensex sep sept september set sets seven share shares she
short should show showed shows since six slide slides slump slumps small so some south start started starts still stock stocks street such sunday surge surged
surges t take takes target tells ten than that that's the their them then there these they they're thing things think this those thousand three through
thursday time times to today told tomorrow took top trade trader traders trading trillion tuesday two under until up update updates us usd use used using ve
versus via video vs wall want wants was watch way ways we we're wednesday week weeks were west what what's when where which while who whom whose why will with
without woman women won't world worst would year years yesterday yet you you're your
""".split())  # noqa: SIM905  one word list reads better than 200 quoted strings


# Ordinary words that are market topics all the same. Every other topic must be a name (see `names_in`).
MARKET = frozenset("""
ai artificial bank banks bitcoin bond bonds bubble chip chips coal copper cotton crude crypto currency debt defence deficit dividend dollar earthquake
election electricity emissions energy ether euro exports gas gdp gold imports inflation insurance intelligence interest ipo ipos iron jobs lng merger monsoon
mortgage nickel nuclear oil peace pound rally rate rates recession rupee rupees sanctions semiconductor semiconductors shutdown silver solar stablecoin steel
strike sugar tariff tariffs tax taxes trade treasury truce unemployment uranium wages war wheat yen yields yuan
""".split())  # noqa: SIM905  one word list reads better than 200 quoted strings


def names_in(titles: list[str]) -> set[str]:
    """Words that are names. A headline in ordinary sentence style writes only names with a capital, so those headlines show which words are names:
    written with a capital inside the sentence, and more often that way than without."""
    upper: Counter[str] = Counter()
    lower: Counter[str] = Counter()
    for title in titles:
        words = tokens(title)
        if len(words) < 4 or sum(w[0].isupper() for w in words) > 0.6 * len(words):
            continue  # Every Word With A Capital proves nothing
        for w in words[1:]:
            (upper if w[0].isupper() else lower)[w.lower()] += 1
    return {w for w, n in upper.items() if n > lower[w]}


def tokens(title: str) -> list[str]:
    return [w.replace("’", "'").removesuffix("'s") for w in _WORD.findall(title)]


def topics_of(title: str, names: set[str]) -> dict[str, str]:
    """{topic in lower case: as written} of one headline: single words and pairs of neighbours, both without empty words."""
    words = tokens(title)
    out: dict[str, str] = {}

    def fits(w: str) -> bool:
        return w.lower() not in STOP and len(w) > 1 and not re.fullmatch(r"[\d.]+[a-z]{0,2}", w.lower())

    for i, w in enumerate(words):
        if not fits(w):
            continue
        topical = w.lower() in names or w.lower() in MARKET
        if topical:
            out.setdefault(w.lower(), w)
        if i + 1 < len(words) and fits(words[i + 1]) and (topical or words[i + 1].lower() in names):
            out.setdefault(f"{w} {words[i + 1]}".lower(), f"{w} {words[i + 1]}")
    return out


def trends(items: list[Any], now: float) -> tuple[list[dict], int, int]:
    """(ranked topics, headlines of the last day, headlines of the days before)."""
    seen: dict[str, set[int]] = defaultdict(set)
    earlier: Counter[str] = Counter()
    written: dict[str, Counter[str]] = defaultdict(Counter)
    recent = [i for i in items if i.published and 0 <= now - i.published <= DAY_S]
    before = [i for i in items if i.published and DAY_S < now - i.published <= (1 + EARLIER_DAYS) * DAY_S]
    names = names_in([i.title for i in items])
    for n, item in enumerate(recent):
        for key, text in topics_of(item.title, names).items():
            seen[key].add(n)
            written[key][text] += 1
    for item in before:
        earlier.update(topics_of(item.title, names).keys())
    rows = []
    for key, at in seen.items():
        outlets = {recent[n].publisher or recent[n].source for n in at}
        if len(at) < MIN_HEADLINES or len(outlets) < MIN_PUBLISHERS:
            continue
        expected = len(recent) * earlier[key] / len(before) if before else 0.0
        score = (len(at) - expected) / (expected + 1) ** 0.5
        if score <= 1:
            continue
        newest = max((recent[n] for n in at), key=lambda i: i.published)
        rows.append({"key": key, "at": at, "topic": written[key].most_common(1)[0][0], "seen": len(at), "usual": expected, "outlets": len(outlets), "score": score,
                     "headline": newest.title, "publisher": newest.publisher or newest.source})
    # The same stories give "federal", "reserve" and "federal reserve": keep the longest wording, drop a topic whose headlines a better one already covers.
    rows.sort(key=lambda r: (-r["score"] * (1.15 if " " in r["key"] else 1.0), r["key"]))
    kept: list[dict] = []
    for r in rows:
        if any(len(r["at"] & k["at"]) >= 0.7 * min(len(r["at"]), len(k["at"])) and (set(r["key"].split()) & set(k["key"].split()) or r["at"] <= k["at"]) for k in kept):
            continue
        kept.append(r)
        if len(kept) == TOP:
            break
    return [{k: v for k, v in r.items() if k not in ("key", "at")} for r in kept], len(recent), len(before)


async def news_trends(svc: Any, now: float) -> dict:
    async def fetch() -> dict:
        out, failed = await svc.router.call("news_pool", lambda p: p.news_pool(None), None)
        items = merge([i for _, found in out["pool"] for i in found], cap=None)
        rows, n, m = trends(items, now)
        d = payload(None, "What the news talks about now", [head("HEADLINES, LAST 24 HOURS", str(n)), head("THE 4 DAYS BEFORE", str(m)), head("NEWS SOURCES", str(out["total"] - len(out["failed"]) - len(out["missing"])))], [
            section("topics", "TOPICS", [col("topic", "TOPIC", width=30), col("seen", "HEADLINES", "int"), col("usual", "USUAL", "num"), col("outlets", "SOURCES", "int"),
                                         col("headline", "NEWEST HEADLINE", width=90), col("publisher", "FROM", width=18)], rows,
                    "Enter shows the news on a topic. USUAL = how many headlines a normal day would have had." if rows else "No topic stands out from the days before.")],
            [f"COUNTED IN THE HEADLINES OF {out['total']} NEWS FEEDS, MOSTLY US, UK AND INDIAN. A COUNT OF WORDS, NOT A JUDGEMENT OF WHAT MATTERS",
             *([f"DID NOT ANSWER: {', '.join(out['failed'])}"] if out["failed"] else [])], "rss")
        return {"data": d, "source": "rss", "fallback_from": failed, "stale": bool(out["missing"])}

    return await svc.swr("n:trends", TTL_S, fetch)
