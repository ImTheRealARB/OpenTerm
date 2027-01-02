import asyncio
import contextlib
import logging
import time
from collections import OrderedDict
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import orjson
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

from . import (
    APP_NAME,
    __version__,
    bt_lab_routes,
    keys,
    logbuf,
    perf,
    providers,
    redact,
    remote,
    scheduler,
    warm,
)
from .ai import routes_files, routes_filing, routes_run  # noqa: F401 - importing the first two registers their POST routes on the shared AI router
from .ai.library import Library
from .ai.routes import router as ai_router
from .api import router as api_router
from .brief_routes import router as brief_router
from .brokers_routes import router as brokers_router
from .bt.localdata import LocalData
from .cache import Cache
from .config import ROOT, get_settings, load_yaml
from .db import open_db
from .delivery.routes import router as delivery_router
from .etf_routes import router as etf_router
from .extensions.routes import router as ext_router
from .filings_routes import router as filings_router
from .journal_routes import router as journal_router
from .kite_routes import router as kite_router
from .macrod_routes import router as macrod_router
from .mcp.routes import router as mcp_router
from .mcpclient.routes import router as mcp_client_router
from .options_rec_routes import router as options_rec_router
from .orders.routes import router as orders_router
from .origin import OriginGuardMiddleware
from .pin import SourcePinMiddleware
from .providers.hierarchy import build_order
from .quant_routes import router as quant_router
from .query_routes import router as query_router
from .recorder_routes import router as recorder_router
from .remote import RemoteAuthMiddleware
from .remote_routes import router as remote_router
from .responses import Orjson, OrjsonRoute
from .router import Router
from .scanner.routes import router as scan_router
from .script_routes import router as script_router
from .service import DataService
from .smart_alerts import router as smart_alerts_router
from .streaming.hub import Client, Hub
from .streaming.upstream import NullStream, Poller, SyntheticStream, YahooStream
from .symbols import resolve
from .userdata import UserData
from .world_routes import router as world_router

STARTED = time.time()
MAX_SUBS_PER_CLIENT = 2000
# How long an idle connection to a data source is kept for the next fetch. httpx drops it after 5 s, so almost every panel paid for a new
# TLS handshake: from India to a US host that is 150-500 ms, often more than the answer itself (Yahoo: 836 ms new, 72 ms reused).
# Two minutes covers the pauses of someone reading a screen; much longer risks reusing a connection a router has silently dropped.
KEEPALIVE_S = 120.0
# FRED's CDN began resetting every HTTP/2 stream from "OpenTerm/0.1" on 2026-12-22 (RemoteProtocolError, MACRO down), while the same
# request over HTTP/1.1 is served. We keep our honest User-Agent and use the protocol it answers.
HTTP1_ONLY = ("https://fred.stlouisfed.org",)


class LateTransport(httpx.AsyncBaseTransport):
    """An HTTP/1.1 transport that is built at its first request. Building one reads the list of trusted certificates (about 0.17 s),
    which the start of the app should not wait for."""

    def __init__(self, limits: httpx.Limits):
        self.limits = limits
        self.lock = asyncio.Lock()
        self.real: httpx.AsyncHTTPTransport | None = None

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        async with self.lock:
            if self.real is None:
                self.real = await asyncio.to_thread(httpx.AsyncHTTPTransport, limits=self.limits)
        return await self.real.handle_async_request(request)

    async def aclose(self) -> None:
        if self.real is not None:
            await self.real.aclose()


@asynccontextmanager
async def lifespan(app: FastAPI):
    logbuf.install()
    settings = get_settings()
    cfg = load_yaml()
    db_path = Path(settings.openterm_db_path)
    db = await open_db(db_path if db_path.is_absolute() or str(db_path) == ":memory:" else ROOT / db_path)
    limits = httpx.Limits(max_connections=100, max_keepalive_connections=60, keepalive_expiry=KEEPALIVE_S)
    # Hosts that refuse HTTP/2 from a plain client get HTTP/1.1.
    mounts = {} if settings.openterm_fixtures else {h: LateTransport(limits) for h in HTTP1_ONLY}
    http = httpx.AsyncClient(http2=True, timeout=6.0, limits=limits, mounts=mounts)
    # Capability order (providers/hierarchy.py): ONE table says which source answers first for every capability. A `providers:`
    # entry in config.yaml pins a capability by hand and wins; build_order logs when that hides the source hierarchy.
    order = build_order(cfg.get("providers") or {}, settings.openterm_synthetic)
    router = Router(
        providers.build(settings, http, fixtures=settings.openterm_fixtures, synthetic=settings.openterm_synthetic),
        order,
    )
    c = cfg.get("cache") or {}
    cache = Cache(db, max_entries=c.get("lru_entries", 5000))
    service = DataService(router, cache, ttl={
        "quote": c.get("quote_ttl_s", 5), "intraday": c.get("intraday_ttl_s", 60),
        "daily": c.get("daily_ttl_s", 3600), "search": c.get("search_ttl_s", 86400),
        "news": c.get("news_ttl_s", 60), "movers": c.get("movers_ttl_s", 60), "crypto": c.get("crypto_ttl_s", 60),
    })
    # --- Phase 6: SEC / ownership TTLs ---
    service.ttl.update({k: c.get(f"{k}_ttl_s", v) for k, v in service.PHASE6_TTL.items()})

    # --- Phase 13: research functions ---
    from .research.service import Research

    service.research = Research(service)

    # --- Indian market screens ---
    from .india.service import India

    service.india = India(service, db)

    # --- FA's deeper views: everything about a company's accounts ---
    from .deep.service import Deep

    service.deep = Deep(service, db)

    # --- Phase 14: options, rates, futures ---
    from .derivs.service import Derivs

    service.derivs = Derivs(service, settings.openterm_fixtures, db)
    if settings.openterm_fixtures:
        from .providers.fixtures import RECORDED_ON

        service.fixed_today = RECORDED_ON  # recorded data needs the recorded date; live mode always uses the real one

    # --- Phase 29: fundamentals depth (GF EM DDIS SCORE FRM EQS BT IBQ REVS) ---
    from .company.service import Company
    from .fund.service import Fund

    service.fund = Fund(service)
    service.company = Company(service)

    from .rates.service import RatesViews

    service.rates_views = RatesViews(service)

    # --- Phase 12: imported bars (IMPORT) ---
    service.local = LocalData(db)
    await service.local.load()

    # --- Phase 9 ---
    service.ttl.update({"screener": c.get("screener_ttl_s", 900), "peers": c.get("peers_ttl_s", 86400)})

    # Streaming: one upstream subscription per symbol, whatever the number of clients and panels.
    hub_ref: list[Hub] = []

    def emit(tick):
        hub_ref[0].emit(tick)

    yahoo = NullStream() if settings.openterm_fixtures else YahooStream(emit)
    poller = Poller(emit, service.quotes, active=lambda: yahoo.status != "OK" and not settings.openterm_fixtures)
    synthetic = SyntheticStream(emit, settings.openterm_synthetic_tps) if settings.openterm_synthetic else None
    # Phase 13: real-time IEX trades when Alpaca keys are set (APIKEYS); inert and invisible otherwise
    from .streaming.iex import IexPoller

    def prev_close(symbol: str) -> float | None:
        quote = service.cached_quote(symbol)  # the cache key lives in cachekeys.py; main.py does not build it
        return quote.get("prev_close") if quote is not None else None

    alpaca = router.providers.get("alpaca")
    iex = IexPoller(emit, alpaca, prev_close) if alpaca is not None and not settings.openterm_fixtures else None
    # Phase 15: Zerodha Kite Connect (read-only). The key store is built here so the Kite session and ticker exist before the hub.
    from .kite.cli import CliSession
    from .kite.session import KiteSession
    from .kite.ws import KiteTicker

    store = keys.from_settings(settings)
    kite = router.providers["kite"]
    kite.attach(KiteSession(store), db)
    kite_cli = kite.stand_in = router.providers["kite_cli"]
    kite_cli.attach(CliSession())
    router.providers["nse_archive"].attach(db)  # Phase 19 step 9: day files are kept in the kv table
    ticker = KiteTicker(emit, kite.session, kite.instruments, prev_close) if not settings.openterm_fixtures else None
    from .streaming.kite_cli import KiteCliPoller

    cli_poll = KiteCliPoller(emit, kite_cli, ticker) if not settings.openterm_fixtures else None
    hub = Hub(yahoo, poller, synthetic, on_tick=service.apply_tick, iex=iex, kite=ticker, kite_cli=cli_poll)
    hub_ref.append(hub)
    for part in (yahoo, poller, synthetic, iex, ticker, cli_poll, hub):
        if part:
            part.start()

    from .settings_store import SettingsStore, source_prefs

    stored = (await SettingsStore(db).get())["settings"]
    service.india.apply_settings(stored)
    kite_cli.apply_settings(stored)
    router.prefs = source_prefs(stored)  # SETTINGS SOURCE <capability> <provider>
    app.state.settings = settings
    app.state.service = service
    app.state.hub = hub
    app.state.userdata = UserData(db)
    app.state.library = Library(db)
    app.state.ai_calls = OrderedDict()  # the last three parsed earnings calls (AI CALL)

    # --- Phase 24: the optional recorder (OFF by default: nothing records until a user starts it). Files live beside the database. ---
    from .recorder import DEFAULT_POLL_S, Recorder

    rec_root = None if str(db_path) == ":memory:" else (db_path if db_path.is_absolute() else ROOT / db_path).parent / "recordings"

    async def _stored_settings() -> dict:
        return (await SettingsStore(db).get())["settings"] or {}

    app.state.recorder = Recorder(rec_root, service, _stored_settings, DEFAULT_POLL_S, kite=ticker)
    from .query.notebook import NotebookServer  # Phase 31 NB: nothing starts until the user asks

    app.state.nb = NotebookServer(settings.openterm_db_path, settings.openterm_port)

    # --- Phase 11: key store. Key tests use the fixture transport in fixture mode. ---
    redact.install()
    app.state.keys = store
    app.state.kite = kite
    keys_http = httpx.AsyncClient(transport=providers.fixture_transport()) if settings.openterm_fixtures else http
    app.state.keys_http = keys_http

    # --- Extensions (docs/EXTENSIONS.md): discovery only reads manifests; code runs for the extensions the user enabled, each isolated. ---
    app.state.remote = None
    if remote.enabled():  # self-hosted remote mode: refuses to start half-configured, makes the token on first start
        remote.check_config()
        app.state.remote = auth = remote.RemoteAuth(None if str(db_path) == ":memory:" else (db_path if db_path.is_absolute() else ROOT / db_path).parent)
        if (first := auth.ensure_token()) is not None:
            remote.announce(first, auth.path)
    app.state.ext = None
    try:
        from .extensions.manager import ExtensionManager

        ext_root = None if str(db_path) == ":memory:" else (db_path if db_path.is_absolute() else ROOT / db_path).parent / "extensions"
        app.state.ext = ext_mgr = ExtensionManager(ext_root, router, keys_http)
        ext_mgr.load_enabled()
    except Exception:
        logging.getLogger("openterm.extensions").exception("extensions disabled: the manager could not start")
    app.state.llm = None  # LLM gateway: built on first use (api.llm_of)
    app.state.bt = None  # BT store: built on first use (api.bt_of)

    def on_key_change(name: str) -> None:
        # Providers built at startup read their key from Settings; a key set in APIKEYS is applied here.
        # Every provider that has `set_keys` is refreshed (FRED included), so a new keyed source cannot be forgotten here (audit D-5).
        # The key-per-call sources (eia, openfigi, comtrade, bls, bea, census) read the store on each request instead.
        if hasattr(router.providers.get(name), "set_keys"):
            router.providers[name].set_keys(store.get(name))
        if name == "kite":  # Phase 15: a new key or secret drops the login; the session re-reads the store
            kite.session.reload()

    app.state.on_key_change = on_key_change

    async def apply_stored_keys() -> None:
        # Keyring-stored keys load after startup so cold start never imports or waits on the keyring.
        await asyncio.sleep(2.0)
        names = ["kite", *(n for n, p in router.providers.items() if hasattr(p, "set_keys"))]
        for name in names:
            await asyncio.to_thread(on_key_change, name)

    key_loader = asyncio.create_task(apply_stored_keys())
    # Warm the shared logins, connections and boards in the background (warm.py). Never in fixture mode: tests count requests.
    warmer = asyncio.create_task(warm.run(service)) if c.get("warm_start", True) and not settings.openterm_fixtures else None

    # --- Phase 11: job runner (worker processes start on the first job) ---
    from .jobs.runner import JobRunner
    from .jobs.store import JobStore

    app.state.jobs = jobs = JobRunner(JobStore(db), hub.broadcast, settings.openterm_job_workers)
    sched = scheduler.start(router, cache)
    app.state.scheduler = sched
    from .delivery import settings as delivery_settings

    scheduler.schedule_brief(sched, app, (await delivery_settings.get(db))["brief"])  # Phase 17 C
    # Phase 26: paper forward tests advance on new bars while the server runs (play money, OpenTerm's own book).
    sched.add_job(bt_lab_routes.step_all, "interval", minutes=bt_lab_routes.FWD_EVERY_MIN, args=[app], id="bt_fwd",
                  max_instances=1, coalesce=True)
    # Phase 27: saved scans with DAILY=HH:MM run on weekdays and send their matches through DELIVERY.
    from .scanner import routes as scan_routes

    scan_routes.schedule_saved(app, await scan_routes.saved_all(db))
    # --- Phase 20: server-side alerts. The engine watches active alerts through the hub and fires them with no browser open.
    # `deliver` is the Phase 17 background sender; `news_for_alerts` reads the same cached news the N panel shows.
    # `deliver_spawn` = delivery.spawn plus the per-alert VIA channels (alert_channels.py)
    from .alert_channels import spawn as deliver_spawn
    from .alerts_engine import AlertsEngine

    async def news_for_alerts(symbol: str | None) -> dict:
        return await service.news(symbol)

    app.state.alerts_engine = engine = AlertsEngine(
        db, hub, lambda *a, **kw: deliver_spawn(app, *a, **kw), news_for_alerts, fixtures=settings.openterm_fixtures)
    engine.app = app  # Phase 27: drawing alerts fire through smart_alerts, which needs the app (delivery, kv)
    await engine.start()
    # Phase 27: indicator alerts are checked on completed daily bars every few minutes while the server runs.
    from . import smart_alerts

    sched.add_job(smart_alerts.check_all, "interval", minutes=smart_alerts.CHECK_EVERY_MIN, args=[app], id="smart_alerts",
                  max_instances=1, coalesce=True)
    # Phase 25 part 2: server-side script alerts, the same pace and the same complete-daily-bar rule.
    from . import script_alerts

    sched.add_job(script_alerts.check_all, "interval", minutes=script_alerts.CHECK_EVERY_MIN, args=[app],
                  id="script_alerts", max_instances=1, coalesce=True)
    # Phase 28: the chain recorder snapshots its watchlist once per weekday after the US close; never in fixture mode.
    if not settings.openterm_fixtures:
        scheduler.schedule_chain_recorder(sched, app)
    mount_static(app, settings.openterm_static_dir)  # Phase 10: built frontend (Docker / desktop)
    try:
        yield
    finally:
        if app.state.ext is not None:
            app.state.ext.unload_all()
        sched.shutdown(wait=False)
        await engine.stop()  # awaits its own tasks (audit C-1)
        key_loader.cancel()
        if warmer is not None:
            warmer.cancel()
        # Delivery sends and retry backoffs: cancel and WAIT, so a retry marks its row "INTERRUPTED BY SHUTDOWN" while the
        # database is still open; before audit C-1 the row stayed "retrying" forever.
        pending = list(getattr(app.state, "delivery_tasks", ()))
        for t in pending:
            t.cancel()
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)
        if (mcpm := getattr(app.state, "mcp_manager", None)) is not None:
            await mcpm.close_all()  # third-party MCP servers: kill their processes
        await app.state.recorder.aclose()  # end every running recording cleanly (its last line is written)
        app.state.nb.stop()  # a JupyterLab started by NB ends with OpenTerm
        await jobs.aclose()  # timers off, in-flight job store writes finished, workers stopped
        if keys_http is not http:
            await keys_http.aclose()
        await service.aclose()  # in-flight fetches and refreshes end before their HTTP client and database close (audit H-05)
        for part in (hub, cli_poll, ticker, iex, synthetic, poller, yahoo):
            if part:
                await part.stop()
        await router.providers["nse_archive"].close()
        await cache.aclose()  # also stops the delayed flusher task, then writes the last entries
        await http.aclose()
        await db.close()


app = FastAPI(title=APP_NAME, version=__version__, default_response_class=Orjson, lifespan=lifespan)
app.router.route_class = OrjsonRoute  # the app's own routes (/api/health, /api/perf) skip jsonable_encoder too (audit E-1)
app.add_middleware(perf.TimingMiddleware)
app.add_middleware(SourcePinMiddleware)  # `?source=nasdaq` pins one data source for the request (pin.py)
app.add_middleware(OriginGuardMiddleware)  # a foreign browser Origin never reaches a route (audit D-2)
app.add_middleware(RemoteAuthMiddleware)  # outermost; inert unless OPENTERM_REMOTE=1: then no session, no route (openterm/remote.py)
app.include_router(api_router)
app.include_router(quant_router)
app.include_router(world_router)
app.include_router(recorder_router)
app.include_router(bt_lab_routes.router)
app.include_router(scan_router)
app.include_router(options_rec_router)
app.include_router(smart_alerts_router)
app.include_router(filings_router)
app.include_router(macrod_router)  # Phase 30 macro depth
app.include_router(query_router)  # Phase 31 QRY, FLD, Excel bridge
app.include_router(script_router)  # Phase 25 OpenTerm Script storage
app.include_router(kite_router)
app.include_router(brokers_router)
app.include_router(orders_router)
app.include_router(delivery_router)
app.include_router(brief_router)
app.include_router(ai_router)
app.include_router(mcp_router)
app.include_router(mcp_client_router)
app.include_router(routes_run.theses_router)
app.include_router(journal_router)
app.include_router(ext_router)
app.include_router(etf_router)
app.include_router(remote_router)
app.include_router(routes_files.library_router)


@app.get("/api/health")
async def health() -> dict:
    return {"ok": True, "app": APP_NAME, "version": __version__, "uptime_s": time.time() - STARTED}


@app.get("/api/perf")
async def perf_summary() -> dict:
    return perf.summary()


@app.websocket("/ws")
async def ws(socket: WebSocket) -> None:
    """One multiplexed socket per browser. Frames are compact JSON arrays.

    client -> ["sub", [symbols]] | ["unsub", [symbols]] | ["ping", client_ts]
    server -> ["T", [[symbol, price, change, change_pct, volume, high, low, time_ms, src], ...]]
              ["pong", client_ts, server_ts_ms]
              ["J", {id, kind, state, progress, msg, cached}]  (Phase 11 job progress, to every client, <= 10/s/job)
              ["A", "price" | "news", alert_id]  (Phase 20: the server fired an alert; tabs refresh their alert lists)
    src: y = Yahoo stream, p = REST poll fallback, a = Alpaca IEX (RT IEX), k = Zerodha Kite ticker (RT KITE), c = Kite CLI, s = SYNTHETIC test data.
    """
    await socket.accept()
    hub: Hub = socket.app.state.hub
    client = Client(socket)
    hub.clients.add(client)
    sender = asyncio.create_task(client.sender())
    try:
        while True:
            msg = orjson.loads(await socket.receive_text())
            if not isinstance(msg, list) or not msg:
                continue
            op = msg[0]
            if op == "ping":
                if len(msg) > 1:  # a bare ["ping"] is ignored, not a reason to drop the socket
                    await client.send_json(["pong", msg[1], time.time() * 1000])
            elif op in ("sub", "unsub") and len(msg) > 1 and isinstance(msg[1], list):
                symbols = [resolve(str(s)) for s in msg[1][:MAX_SUBS_PER_CLIENT]]
                if op == "sub":
                    room = MAX_SUBS_PER_CLIENT - len(client.symbols)
                    await hub.subscribe(client, symbols[: max(0, room)])
                else:
                    await hub.unsubscribe(client, symbols)
    except (WebSocketDisconnect, orjson.JSONDecodeError):
        pass
    finally:
        sender.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await sender
        await hub.disconnect(client)


# --- Phase 10: static frontend ---
def mount_static(application: FastAPI, directory: str) -> bool:
    """Serves the built frontend at "/" when OPENTERM_STATIC_DIR is set (Docker, desktop build).

    Mounted from the lifespan so it lands after every API and WebSocket route, whatever order modules
    register them in. Dev mode leaves the setting empty and Vite serves the frontend.
    """
    if not directory:
        return False
    from fastapi.staticfiles import StaticFiles

    path = Path(directory)
    path = path if path.is_absolute() else ROOT / path
    if not (path / "index.html").is_file():
        logging.getLogger(__name__).warning("OPENTERM_STATIC_DIR %s has no index.html; not serving it", path)
        return False
    if any(getattr(r, "name", None) == "frontend" for r in application.router.routes):
        return True  # a second lifespan run (tests) reuses the mount
    application.mount("/", StaticFiles(directory=path, html=True), name="frontend")
    return True
