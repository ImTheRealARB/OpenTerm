from openterm import perf


def test_history_envelope(client):
    r = client.get("/api/history", params={"symbol": "aapl", "range": "1Y"})
    assert r.status_code == 200
    body = r.json()
    assert body["source"] == "yahoo:fixture" and body["stale"] is False
    assert body["data"]["interval"] == "1d" and len(body["data"]["c"]) > 200


def test_history_errors(client):
    assert client.get("/api/history", params={"symbol": "ZZZZ", "range": "1Y"}).json()["error"] == "NO DATA FOR SYMBOL"
    r = client.get("/api/history", params={"symbol": "AAPL", "range": "1Y", "interval": "1m"})
    assert r.status_code == 400


def test_quotes_with_fallback_and_missing(client):
    r = client.get("/api/quote", params={"symbols": "AAPL,RELIANCE.NS,NOPE"}).json()["results"]
    assert r["AAPL"]["data"]["price"] > 0 and r["AAPL"]["source"] == "yahoo:fixture"
    assert r["RELIANCE.NS"]["data"]["currency"] == "INR"
    assert r["NOPE"]["error"] == "NO DATA FOR SYMBOL"


def test_search_and_sources(client):
    hits = client.get("/api/search", params={"q": "relian"}).json()
    assert hits["data"][0]["symbol"] == "RELIANCE.NS"
    s = client.get("/api/sources").json()
    assert {p["name"] for p in s["providers"]} == {
        "yahoo", "nasdaq", "synthetic", "rss", "yahoo_rss", "bing_news", "gdelt", "coingecko", "binance", "binance_klines", "sec", "yahoo_own", "yahoo_research", "nasdaq_research", "finra", "sec_nport", "sec_13f", "finnhub", "alpaca", "yahoo_options", "tradier", "deribit", "ecb", "boe", "boc", "mof", "fred_oas", "treasurydirect", "yahoo_futures", "cftc", "fomc", "kenfrench", "kite", "kite_cli", "portwatch", "comtrade", "bls", "census", "bea",
        "fred", "fred_csv", "treasury", "nasdaq_earnings", "agency_ics",  # Phase 7
        "nasdaq_screener", "yahoo_peers",  # Phase 9
        "openfigi", "nager", "worldbank", "dbnomics", "policy_rates", "openmeteo", "nws", "polymarket", "kalshi", "nse_archive", "amfi", "mfapi", "binance_deriv", "okx", "defillama",  # Phase 19
        "frankfurter", "companies_house", "marketaux", "etherscan", "aisstream",  # free read-only sources
        "usgs", "eonet",  # MAP layers (keyless)
        "kraken", "coinbase",  # second crypto exchanges
        "opensky",  # FLT
            "twelvedata", "polygon", "fmp", "alphavantage",  # keyed market data (workstream 07)
        "usaspending", "federalregister", "openfec", "congressgov",  # USASP, FEDREG, FEC, CONGRESS
        "nasdaq_trader", "yahoo_funds",  # FSRC (ETF screener)
        "yahoo_fa",  # FA for NSE / BSE companies
        "yahoo_screener", "yahoo_movers",  # EQS universe and MOV when Nasdaq is down (it blocks OpenTerm since 2026-11-26)
        "tradingview",  # TradingView scanner: EQS universe and MOV, ahead of the Yahoo screens
        "nseindices",  # SCAN / MRR / IMAP NIFTY member lists
        "nse_site",  # NSE website pages, off until SETTINGS NSE ON
        "sec_filings", "courtlistener", "epa_ghgrp", "eu_ets",  # Phase 29: FTS / MA / BIO / RELS, LEGAL, ESG, ETS
        "nyfed", "ecb_estr", "boe_sonia", "atlfed", "philfed", "imf_dm", "oecd_eo", "fed_web", "td_secs", "wasde", "research_feeds", "eia", "nass",  # Phase 30
    }
    assert s["fixtures"] is True
    keyed = {k["name"]: k["status"] for k in s["keyed"]}
    assert keyed["fred"] in ("KEY REQUIRED", "NOT BUILT") and keyed["stooq"] == "RETIRED"


def test_cached_path_is_fast(client):
    client.get("/api/quote", params={"symbols": "AAPL"})
    # /api/perf reports one list per process, shared with every earlier test in this worker. Empty it after the
    # first (uncached) call, so the p95 below is about the 50 cached calls only.
    perf._SAMPLES.clear()
    for _ in range(50):
        client.get("/api/quote", params={"symbols": "AAPL"})
    p95 = client.get("/api/perf").json()["/api/quote"]["p95"]
    assert p95 < 20
