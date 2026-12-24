"""SQLite (WAL) with forward-only migrations tracked in PRAGMA user_version."""

from pathlib import Path

import aiosqlite

MIGRATIONS: list[str | list[str]] = [
    # 1: cache
    "CREATE TABLE cache (key TEXT PRIMARY KEY, value BLOB NOT NULL, stored_at REAL NOT NULL)",
    # 2: generic key/value settings
    "CREATE TABLE kv (key TEXT PRIMARY KEY, value BLOB NOT NULL)",
    # 3: named workspace layouts (state is the frontend's WorkspaceState as JSON)
    "CREATE TABLE layouts (name TEXT PRIMARY KEY, state BLOB NOT NULL, updated_at REAL NOT NULL)",
    # 4: command line history, oldest first by id
    "CREATE TABLE history (id INTEGER PRIMARY KEY AUTOINCREMENT, cmd TEXT NOT NULL, at REAL NOT NULL)",
    # 5: watchlists (symbols is a JSON array of canonical symbols, in display order)
    "CREATE TABLE watchlists (name TEXT PRIMARY KEY, symbols BLOB NOT NULL, updated_at REAL NOT NULL)",
    # 6: portfolios (Phase 8). positions is a JSON array of {symbol, qty, cost, currency, notes}, in display order
    "CREATE TABLE portfolios (name TEXT PRIMARY KEY, base TEXT NOT NULL, positions BLOB NOT NULL, updated_at REAL NOT NULL)",
    # 7: price / percent alerts (Phase 8). op '>' | '<', unit 'price' | 'pct' (vs previous close)
    (
        "CREATE TABLE alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, symbol TEXT NOT NULL, op TEXT NOT NULL, unit TEXT NOT NULL,"
        " value REAL NOT NULL, status TEXT NOT NULL, created_at REAL NOT NULL, triggered_at REAL, trigger_price REAL)"
    ),
    # 8: background jobs (Phase 11). params / result are JSON; the hash index is created by jobs/store.py
    (
        "CREATE TABLE jobs (id TEXT PRIMARY KEY, kind TEXT NOT NULL, hash TEXT NOT NULL, state TEXT NOT NULL,"
        " params BLOB NOT NULL, result BLOB, error TEXT, created_at REAL NOT NULL, started_at REAL, finished_at REAL)"
    ),
    # 9: backtester (Phase 12). A migration may be a list of statements. strategies.kind 'python' | 'rule';
    # bt_runs blobs are msgpack + zlib (equity holds equity and benchmark), trimmed to the newest 200 by bt/store.py
    [
        (
            "CREATE TABLE strategies (name TEXT PRIMARY KEY, code TEXT NOT NULL, kind TEXT NOT NULL,"
            " created_at REAL NOT NULL, updated_at REAL NOT NULL)"
        ),
        (
            "CREATE TABLE bt_runs (id TEXT PRIMARY KEY, strategy TEXT, config BLOB NOT NULL,"
            " data_fingerprint TEXT NOT NULL, metrics BLOB NOT NULL, equity BLOB NOT NULL, trades BLOB NOT NULL,"
            " created_at REAL NOT NULL, job_hash TEXT, meta BLOB NOT NULL)"
        ),
    ],
    # 10: IMPORT (Phase 12 step 8): the user's own daily bars, one row per symbol (msgpack + zlib columns)
    (
        "CREATE TABLE local_bars (symbol TEXT PRIMARY KEY, bars BLOB NOT NULL, rows INTEGER NOT NULL,"
        " first_date TEXT NOT NULL, last_date TEXT NOT NULL, created_at REAL NOT NULL)"
    ),
    # 11: news keyword alerts (Phase 13 step 6). symbol NULL = market top stories; the matched headline is kept once
    (
        "CREATE TABLE news_alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, word TEXT NOT NULL, symbol TEXT,"
        " status TEXT NOT NULL, created_at REAL NOT NULL, triggered_at REAL, headline TEXT, url TEXT)"
    ),
    # 12: local IV30 snapshots (Phase 14 HIVG): one point per symbol per day
    "CREATE TABLE iv_snapshots (symbol TEXT NOT NULL, day TEXT NOT NULL, iv30 REAL NOT NULL, at REAL NOT NULL, PRIMARY KEY (symbol, day))",
    # 13: AI runs (SWARM / AI AUTO event logs for replay) and THESIS notes (Phase 16)
    [
        "CREATE TABLE ai_runs (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, symbol TEXT, created_at REAL NOT NULL, events TEXT NOT NULL)",
        ("CREATE TABLE theses (id INTEGER PRIMARY KEY AUTOINCREMENT, symbol TEXT NOT NULL, status TEXT NOT NULL, text TEXT NOT NULL,"
        " invalidation TEXT NOT NULL, run_ids TEXT NOT NULL, created_at REAL NOT NULL, updated_at REAL NOT NULL)"),
    ],
    # 14: hash-chained audit ledger for AI, SWARM, AI AUTO and BT runs (Phase 16)
    ("CREATE TABLE ai_ledger (seq INTEGER PRIMARY KEY AUTOINCREMENT, at REAL NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, model TEXT NOT NULL,"
     " manifest TEXT NOT NULL, meta TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL)"),
    # 15: one row per alert/brief delivery attempt, newest 500 kept (Phase 17)
    [
        "CREATE TABLE deliveries (id INTEGER PRIMARY KEY, at REAL, kind TEXT, ref TEXT, channel TEXT, status TEXT, detail TEXT)",
        "CREATE INDEX deliveries_at ON deliveries (at)",
    ],
    # 16: per-alert delivery channels (Phase 20, `ALRT ... VIA TG,EMAIL`). JSON list of channel names; NULL = every enabled channel
    [
        "ALTER TABLE alerts ADD COLUMN channels TEXT",
        "ALTER TABLE news_alerts ADD COLUMN channels TEXT",
    ],
    # 17: optional prompt / answer text of AI runs (`ai.storeText`), keyed by ledger seq. A side table: the ledger hash never covers it, so purging text keeps the chain valid
    "CREATE TABLE ai_ledger_text (seq INTEGER PRIMARY KEY, question TEXT NOT NULL, answer TEXT NOT NULL, stored_at REAL NOT NULL)",
    # 18: trade journal (JRNL). dkey is the de-duplication key (a broker trade id, or a hash of the fill); time is the file's wall clock
    [
        (
            "CREATE TABLE journal_trades (id INTEGER PRIMARY KEY AUTOINCREMENT, dkey TEXT NOT NULL UNIQUE, ts REAL NOT NULL, time TEXT NOT NULL,"
            " symbol TEXT NOT NULL, side TEXT NOT NULL, qty REAL NOT NULL, price REAL NOT NULL, fee REAL NOT NULL, currency TEXT NOT NULL,"
            " broker TEXT NOT NULL, order_id TEXT NOT NULL, trade_id TEXT NOT NULL, mult REAL NOT NULL, import_id INTEGER NOT NULL)"
        ),
        "CREATE INDEX journal_trades_ts ON journal_trades (currency, ts)",
        (
            "CREATE TABLE journal_imports (id INTEGER PRIMARY KEY AUTOINCREMENT, at REAL NOT NULL, broker TEXT NOT NULL, name TEXT NOT NULL,"
            " rows INTEGER NOT NULL, added INTEGER NOT NULL, duplicates INTEGER NOT NULL, ignored INTEGER NOT NULL)"
        ),
    ],
    # 19: orders sent to a broker (daily trade cap) and broker fills already added to a portfolio (Phase 18)
    [
        ("CREATE TABLE orders_log (id INTEGER PRIMARY KEY, at REAL NOT NULL, day TEXT NOT NULL, broker TEXT NOT NULL, mode TEXT NOT NULL,"
         " client_id TEXT NOT NULL, broker_order_id TEXT, symbol TEXT NOT NULL, side TEXT NOT NULL, qty REAL NOT NULL, status TEXT NOT NULL)"),
        "CREATE INDEX orders_log_day ON orders_log (day)",
        ("CREATE TABLE orders_imported (broker TEXT NOT NULL, fill_id TEXT NOT NULL, portfolio TEXT NOT NULL, order_id TEXT NOT NULL,"
         " at REAL NOT NULL, PRIMARY KEY (broker, fill_id))"),
    ],
    # 20: the option chain recorder (Phase 28): one row per day, symbol, expiry, side and strike, plus the ATM numbers per expiry
    [
        ("CREATE TABLE chain_snaps (day TEXT NOT NULL, symbol TEXT NOT NULL, expiry INTEGER NOT NULL, kind TEXT NOT NULL,"
         " strike REAL NOT NULL, iv REAL, oi INTEGER, volume INTEGER, PRIMARY KEY (day, symbol, expiry, kind, strike))"),
        "CREATE INDEX chain_snaps_sym ON chain_snaps (symbol, expiry, day)",
        ("CREATE TABLE chain_atm (day TEXT NOT NULL, symbol TEXT NOT NULL, expiry INTEGER NOT NULL, spot REAL NOT NULL,"
         " atm_iv REAL, em_pct REAL, PRIMARY KEY (day, symbol, expiry))"),
        "CREATE INDEX chain_atm_sym ON chain_atm (symbol, day)",
    ],
    # 21: no new table. Re-key stored journal trades with the audit C-10 rule (a Python step, see `_rekey_journal`)
    [lambda db: _rekey_journal(db)],
    # 22: OpenTerm Script (Phase 25): the user's saved scripts. `name` is a stored name (idents.STORED_NAME_RE), `source` the
    # script text (capped at 20,000 characters by the route).
    ("CREATE TABLE scripts (name TEXT PRIMARY KEY, source TEXT NOT NULL, created_at REAL NOT NULL, updated_at REAL NOT NULL)"),
    # 23: LIB, the user's own documents: their text only, one string per page (msgpack, zlib) in `body`. The files themselves are never copied.
    ("CREATE TABLE library_files (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, bytes INTEGER NOT NULL, pages INTEGER NOT NULL, chars INTEGER NOT NULL, "
     "ocr INTEGER NOT NULL, added_at REAL NOT NULL, body BLOB NOT NULL)"),
]


async def _rekey_journal(db: aiosqlite.Connection) -> None:
    """Rewrite every stored `journal_trades.dkey` with the parser's current rule (audit C-10 widened it for rows with a broker
    trade id). Without this, re-importing a broker file imported before the change would add each of its trades a second time.

    Keys are recomputed with `parsers.assign_keys` itself, grouped per import in insert order (the per-file repeat count
    restarts in every file), so the migration and a fresh import can never disagree. A clash on the UNIQUE key is not
    expected (the new key only adds fields to the old one); if it happens the step fails loudly and rolls back."""
    # imported here: the journal code is not needed to open the database
    from .journal import parsers

    async with db.execute("SELECT id, import_id, time, symbol, side, qty, price, fee, currency, broker, order_id, trade_id, mult"
                          " FROM journal_trades ORDER BY import_id, id") as cur:
        rows = await cur.fetchall()
    by_import: dict[int, list[tuple[int, parsers.Trade]]] = {}
    for r in rows:
        t = parsers.Trade(time=r[2], symbol=r[3], side=r[4], qty=r[5], price=r[6], fee=r[7], currency=r[8], broker=r[9],
                          order_id=r[10], trade_id=r[11], mult=r[12])
        by_import.setdefault(r[1], []).append((r[0], t))
    updates: list[tuple[str, int]] = []
    for group in by_import.values():
        parsers.assign_keys([t for _, t in group])
        updates += [(t.dkey, row_id) for row_id, t in group]
    # Park every key first, so a new key can never meet an old one that is about to be replaced (UNIQUE is checked per row).
    await db.execute("UPDATE journal_trades SET dkey = 'rekey:' || id")
    await db.executemany("UPDATE journal_trades SET dkey = ? WHERE id = ?", updates)


async def open_db(path: str | Path) -> aiosqlite.Connection:
    if str(path) != ":memory:":
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    db = await aiosqlite.connect(path)
    await db.execute("PRAGMA journal_mode=WAL")
    await db.execute("PRAGMA synchronous=NORMAL")
    await migrate(db)
    return db


async def migrate(db: aiosqlite.Connection) -> int:
    async with db.execute("PRAGMA user_version") as cur:
        (version,) = await cur.fetchone()
    for i, sql in enumerate(MIGRATIONS[version:], start=version + 1):
        # One transaction per step (audit H-06). Python's sqlite3 does not open one for DDL, so without BEGIN each statement
        # committed alone and a crash half way left a step that failed forever with "already exists". SQLite DDL and
        # `user_version` are both transactional: the step lands whole, with its version number, or not at all.
        await db.commit()  # nothing may be pending: BEGIN inside an open transaction is an error
        await db.execute("BEGIN")
        try:
            for stmt in sql if isinstance(sql, list) else [sql]:
                # A step is SQL text or, when SQL cannot express it (re-hashing keys), an async function of the connection.
                await (stmt(db) if callable(stmt) else db.execute(stmt))
            await db.execute(f"PRAGMA user_version={i}")
        except BaseException:
            await db.rollback()
            raise
        await db.commit()
    return len(MIGRATIONS)
