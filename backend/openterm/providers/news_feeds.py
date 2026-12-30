"""The curated list of free, keyless RSS / Atom news feeds, as ONE data table.

Adding a feed = adding one line to `_ROWS`; there is no code per feed. Each row is
    (name, url, sections, region, sectors, fast)
  sections : what the feed covers, from SECTIONS ("markets", "tech", ...). A feed may have several. The FIRST one is its main
             subject, and it decides whether the feed is part of the plain top stories (`Feed.top`).
  region   : country / area code (US, IN, CN, UK, EU, JP, WORLD). Filters `region=`.
  sectors  : industry tags ("tech", "banks", "energy", ...). Filters `sector=` (together with keywords).
  fast     : True = tech / breaking feeds, asked again after 25 s instead of 50 s.
Every URL below answered with recent items on 2026-12-30 (one polite request each). The feeds that did not are listed with
the reason in docs/DATA_SOURCES.md "News feeds". Feed URLs change: re-check one when it starts showing in NOT ANSWERING.
Give the FINAL address: OpenTerm does not follow redirects, so a feed that moved fails with "moved to ..." in the log.
"""

from typing import NamedTuple

SECTIONS = ("markets", "economy", "companies", "commodities", "crypto", "tech", "india", "world")
REGIONS = ("US", "IN", "CN", "UK", "EU", "JP", "WORLD")

# Short names for rows below, so the table stays one line per feed.
M, E, C, CM, CR, T, IN, W = "markets", "economy", "companies", "commodities", "crypto", "tech", "india", "world"

# Main subjects that make a feed part of the plain top stories (N, HOME, the brief, news alerts). Tech, crypto, general world news
# and general Indian news have their own sections: mixed in here they would push the market stories off the list.
TOP_SUBJECTS = frozenset({M, E, C, CM})

_CNBC = "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id="
_DOWJONES = "https://feeds.content.dowjones.io/public/rss/"  # The Wall Street Journal and MarketWatch
_NYT = "https://rss.nytimes.com/services/xml/rss/nyt/"
_INVESTING = "https://www.investing.com/rss/"
_CNA = "https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category="
_TV18 = "https://www.cnbctv18.com/commonfeeds/v1/cne/rss/"
_BUSINESSLINE = "https://www.thehindubusinessline.com/"

_ROWS: list[tuple] = [
    # name, url, sections, region, sectors, fast
    # --- the first five feeds this app shipped with (tests replay real recordings of these) ---
    ("CNBC", _CNBC + "100003114", (M,), "US", (), False),
    ("MARKETWATCH", "https://feeds.content.dowjones.io/public/rss/mw_topstories", (M,), "US", (), False),
    ("BBC BUSINESS", "https://feeds.bbci.co.uk/news/business/rss.xml", (E, C), "UK", (), False),
    ("ECONOMIC TIMES", "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms", (M, IN), "IN", (), True),
    ("MINT", "https://www.livemint.com/rss/markets", (M, IN), "IN", (), False),
    # --- tech (fast) ---
    ("TECHCRUNCH", "https://techcrunch.com/feed/", (T, C), "US", ("tech",), True),
    ("THE VERGE", "https://www.theverge.com/rss/index.xml", (T,), "US", ("tech",), True),
    ("ARS TECHNICA", "https://feeds.arstechnica.com/arstechnica/index", (T,), "US", ("tech",), True),
    ("WIRED", "https://www.wired.com/feed/rss", (T,), "US", ("tech",), True),
    ("HACKER NEWS", "https://news.ycombinator.com/rss", (T,), "WORLD", ("tech",), True),
    ("MIT TECH REVIEW", "https://www.technologyreview.com/feed/", (T,), "US", ("tech",), True),
    ("ENGADGET", "https://www.engadget.com/rss.xml", (T,), "US", ("tech",), True),
    ("THE REGISTER", "https://api.theregister.com/api/v1/article?orderBy=published&site_id=2&remapper=rss&content=node", (T,), "UK", ("tech",), True),
    ("CNBC TECH", _CNBC + "19854910", (T, M), "US", ("tech",), True),
    ("BBC TECH", "https://feeds.bbci.co.uk/news/technology/rss.xml", (T,), "UK", ("tech",), True),
    ("WSJ TECH", _DOWJONES + "RSSWSJD", (T, C), "US", ("tech",), True),
    ("NYT TECH", _NYT + "Technology.xml", (T,), "US", ("tech",), True),
    ("ET TECH", "https://economictimes.indiatimes.com/tech/rssfeeds/13357270.cms", (T, IN), "IN", ("tech",), True),
    ("MINT TECH", "https://www.livemint.com/rss/technology", (T, IN), "IN", ("tech",), True),
    # --- global business and markets ---
    ("CNBC ECONOMY", _CNBC + "20910258", (E,), "US", (), False),
    ("CNBC FINANCE", _CNBC + "10000664", (M, C), "US", ("banks",), False),
    ("CNBC INVESTING", _CNBC + "15839069", (M,), "US", (), False),
    ("CNBC WORLD", _CNBC + "100727362", (M, W), "US", (), True),
    ("WSJ MARKETS", _DOWJONES + "RSSMarketsMain", (M,), "US", (), True),
    ("WSJ BUSINESS", _DOWJONES + "WSJcomUSBusiness", (C,), "US", (), False),
    ("MARKETWATCH BULLETINS", _DOWJONES + "mw_bulletins", (M,), "US", (), True),
    ("NYT BUSINESS", _NYT + "Business.xml", (C, E), "US", (), False),
    ("FORTUNE", "https://fortune.com/feed/fortune-feeds/?id=3230629", (C,), "US", (), False),
    ("BENZINGA", "https://www.benzinga.com/feed", (M, C), "US", (), False),
    ("FT MARKETS", "https://www.ft.com/markets?format=rss", (M,), "UK", (), False),
    ("FT COMPANIES", "https://www.ft.com/companies?format=rss", (C,), "UK", (), False),
    ("FT ECONOMY", "https://www.ft.com/global-economy?format=rss", (E,), "UK", (), False),
    ("INVESTING STOCKS", _INVESTING + "news_25.rss", (M, C), "WORLD", (), True),
    ("INVESTING ECONOMY", _INVESTING + "news_14.rss", (E,), "WORLD", (), True),
    ("FXSTREET", "https://www.fxstreet.com/rss/news", (M,), "WORLD", (), True),
    ("CNA BUSINESS", _CNA + "6936", (M, C), "WORLD", (), True),
    ("SCMP BUSINESS", "https://www.scmp.com/rss/92/feed/", (C, M), "CN", (), False),
    ("SCMP ECONOMY", "https://www.scmp.com/rss/318421/feed/", (E,), "CN", (), False),
    # --- general world news ---
    ("NYT WORLD", _NYT + "World.xml", (W,), "WORLD", (), False),
    ("WSJ WORLD", _DOWJONES + "RSSWorldNews", (W,), "WORLD", (), False),
    ("FT WORLD", "https://www.ft.com/world?format=rss", (W,), "WORLD", (), False),
    ("CNA WORLD", _CNA + "6311", (W,), "WORLD", (), False),
    ("SCMP CHINA", "https://www.scmp.com/rss/4/feed/", (W,), "CN", (), False),
    ("JAPAN TIMES", "https://www.japantimes.co.jp/feed/", (W,), "JP", (), False),
    ("AL JAZEERA", "https://www.aljazeera.com/xml/rss/all.xml", (W,), "WORLD", (), False),
    ("BBC WORLD", "https://feeds.bbci.co.uk/news/world/rss.xml", (W,), "WORLD", (), False),
    ("FINANCIAL TIMES", "https://www.ft.com/rss/home/international", (M, E, W), "UK", (), False),
    ("SEEKING ALPHA", "https://seekingalpha.com/market_currents.xml", (M, C), "US", (), True),
    ("INVESTING.COM", _INVESTING + "news.rss", (M,), "WORLD", (), True),
    # --- India ---
    ("ET ECONOMY", "https://economictimes.indiatimes.com/news/economy/rssfeeds/1373380680.cms", (E, IN), "IN", (), False),
    ("ET COMPANIES", "https://economictimes.indiatimes.com/industry/rssfeeds/13352306.cms", (C, IN), "IN", (), False),
    ("MINT COMPANIES", "https://www.livemint.com/rss/companies", (C, IN), "IN", (), False),
    ("MINT ECONOMY", "https://www.livemint.com/rss/economy", (E, IN), "IN", (), False),
    ("ET STOCKS", "https://economictimes.indiatimes.com/markets/stocks/news/rssfeeds/2146843.cms", (M, C, IN), "IN", (), True),
    ("CNBC-TV18 MARKETS", _TV18 + "market.xml", (M, IN), "IN", (), True),
    ("CNBC-TV18 BUSINESS", _TV18 + "business.xml", (C, IN), "IN", (), False),
    ("CNBC-TV18 ECONOMY", _TV18 + "economy.xml", (E, IN), "IN", (), False),
    ("BUSINESSLINE", _BUSINESSLINE + "feeder/default.rss", (M, C, IN), "IN", (), False),
    ("BUSINESSLINE MARKETS", _BUSINESSLINE + "markets/feeder/default.rss", (M, IN), "IN", (), False),
    ("BUSINESSLINE COMPANIES", _BUSINESSLINE + "companies/feeder/default.rss", (C, IN), "IN", (), False),
    ("BUSINESSLINE ECONOMY", _BUSINESSLINE + "economy/feeder/default.rss", (E, IN), "IN", (), False),
    ("BUSINESSLINE BANKING", _BUSINESSLINE + "money-and-banking/feeder/default.rss", (C, E, IN), "IN", ("banks",), False),
    ("THE HINDU BUSINESS", "https://www.thehindu.com/business/feeder/default.rss", (C, E, IN), "IN", (), False),
    ("TIMES OF INDIA BUSINESS", "https://timesofindia.indiatimes.com/rssfeeds/1898055.cms", (M, C, IN), "IN", (), False),
    ("NDTV PROFIT", "https://feeds.feedburner.com/ndtvprofit-latest", (M, C, IN), "IN", (), False),
    ("RBI", "https://www.rbi.org.in/pressreleases_rss.xml", (E, IN), "IN", ("banks",), False),
    ("SEBI", "https://www.sebi.gov.in/sebirss.xml", (M, IN), "IN", ("banks",), False),
    # General Indian news: many stories an hour, not only business, so India is the main subject and they stay out of the top stories.
    ("CNBC-TV18", _TV18 + "latest.xml", (IN,), "IN", (), True),
    ("BUSINESS TODAY", "https://www.businesstoday.in/rssfeeds?id=home", (IN,), "IN", (), True),
    # --- official ---
    ("FED", "https://www.federalreserve.gov/feeds/press_all.xml", (E,), "US", ("banks",), False),
    ("ECB", "https://www.ecb.europa.eu/rss/press.html", (E,), "EU", ("banks",), False),
    ("BANK OF ENGLAND", "https://www.bankofengland.co.uk/rss/news", (E,), "UK", ("banks",), False),
    ("SEC", "https://www.sec.gov/news/pressreleases.rss", (M, C), "US", (), False),
    # --- commodities, energy, crypto ---
    ("OILPRICE", "https://oilprice.com/rss/main", (CM,), "WORLD", ("energy",), False),
    ("RIGZONE", "https://www.rigzone.com/news/rss/rigzone_latest.aspx", (CM,), "WORLD", ("energy",), False),
    ("MINING.COM", "https://www.mining.com/feed/", (CM,), "WORLD", (), False),
    ("INVESTING COMMODITIES", _INVESTING + "news_11.rss", (CM,), "WORLD", (), True),
    ("ET COMMODITIES", "https://economictimes.indiatimes.com/markets/commodities/rssfeeds/1808152121.cms", (CM, IN), "IN", (), False),
    ("DECRYPT", "https://decrypt.co/feed", (CR,), "WORLD", (), True),
    ("CRYPTOSLATE", "https://cryptoslate.com/feed/", (CR,), "WORLD", (), True),
    ("BITCOIN MAGAZINE", "https://bitcoinmagazine.com/feed", (CR,), "WORLD", (), False),
    ("COINTELEGRAPH", "https://cointelegraph.com/rss", (CR,), "WORLD", (), True),
    ("THE BLOCK", "https://www.theblock.co/rss.xml", (CR,), "WORLD", (), True),
]


class Feed(NamedTuple):
    name: str
    url: str
    sections: tuple[str, ...]
    region: str
    sectors: tuple[str, ...]
    fast: bool

    @property
    def top(self) -> bool:
        """Is this feed part of the plain top stories? Its main subject (the first section) decides."""
        return self.sections[0] in TOP_SUBJECTS


FEEDS: list[Feed] = [Feed(*row) for row in _ROWS]
