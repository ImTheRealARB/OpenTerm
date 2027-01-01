# OpenTerm 0.1.0: release notes

OpenTerm is a keyboard-first, open-source market terminal: amber on black, a command line and tiled panels.
Free data only; no key is needed to start (SEC EDGAR wants a contact string in `SEC_USER_AGENT`; the official FRED API
uses `FRED_API_KEY`, the keyless FRED CSV is used otherwise).

## Install and run
- **From source** (step by step for beginners in the [README](../README.md#install)): `.\scripts\setup.ps1` (light install, about 330 MB; `-Dev` adds test tools and Chromium), then `.\scripts\install-launcher.ps1` once, then just type `openterm` (or run `.\scripts\start.ps1`) (builds, serves on <http://localhost:8000>,
  opens the browser). For development with hot reload: `.\scripts\dev.ps1` and <http://localhost:5173>.
  Commands to try: [COMMANDS.md](COMMANDS.md).
- **Docker** (built and run under compose 2026-11-10, see `docs/DESKTOP.md`): `docker compose up --build`, then <http://localhost:8000>.
- **Desktop** (Linux deb / AppImage built 2026-11-10, unsigned; Windows and macOS untested; see `docs/DESKTOP.md`): Tauri window around the same backend. The backend is now bundled as a frozen executable (sidecar, 2026-11-15; the frozen backend was tested on Windows, the Rust shell not yet), so no repository checkout is needed.

## What is in it
### Phase 1: shell
Top bar with clocks and market lights, command line with fuzzy autocomplete and history, tiling workspace
(split, close, focus, resize, maximize, per-panel history), `keybindings.json`, `PERF` monitor, bench gate, CI.
### Phase 2: data core
Yahoo and Nasdaq adapters behind a router with fallback and circuit breaker, token buckets, LRU + SQLite cache,
stale-while-revalidate envelopes, request coalescing, `SOURCES` and `LOG` screens, fixture mode for tests.
### Phase 3: first functions
Live streaming with REST poll fallback, `Q` quote monitor, `QR`, `DES`, and `GP` charts (candle/OHLC/line/area,
log scale, compare, SMA/EMA/Bollinger/RSI/MACD/VWAP, keyboard pan and zoom) on a canvas virtualized grid.
### Phase 4: workspace
Named layouts (`LAYOUT`, `MONITOR`, `Ctrl+S`, `Ctrl+O`) and command history stored in SQLite.
### Phase 5: boards and lists
`WL` watchlists, `N` news (RSS, Yahoo RSS, GDELT), `MOV` movers, `CRYP` crypto, boards `WEI` `FX` `CMDTY`,
`FXC` cross-rate matrix.
### Phase 6: filings and fundamentals
`FA` financial analysis from SEC XBRL company facts (income statement, balance sheet, cash flow; annual or quarterly, derived
quarters marked), `FIL` / `SEC` filings list with form filters, `OWN` insider transactions read from Form 4, `HDS` institutional and fund
holders (Yahoo). US filers only.
### Phase 7: macro and calendars
`FRED` plots any series, `MACRO` browses a curated list (search needs a FRED key), `RATES` Treasury yield curve with 3M10Y / 5S30S / 2S10S
spreads, `ERN` earnings calendar by day, `ECO` release dates from BLS and BEA (dates and times only, no forecasts or actuals).
### Phase 8: portfolio and alerts
`PORT` portfolios with average-cost lots, live P&L, FX conversion to a base currency and CSV import/export; `ALRT` price and percent
alerts evaluated in the browser on live ticks (status-bar flash, rearm). No desktop notifications yet.
### Phase 9: research
`EQS` screener over the US universe with a filter grammar, `CORR` correlation matrix, `COMP` peer comparison with median, `HIST` price
table (adjusted close when available), and CSV export from every table panel (`E` or `Alt+X`).
### Phase 10: settings and packaging
- **`SETTINGS`** panel (stored server-side in SQLite, mirrored in localStorage so the first paint has your theme):
  theme, vim mode, number format (thousands and decimal separators), up to 3 header clocks, chart defaults (range and
  type), poll intervals for news, movers, crypto and sources, keybinding overrides, `RESET`.
  Also settable from the command line: `SETTINGS THEME GREEN`, `SETTINGS VIM ON`, and so on.
- **Themes** `AMBER` (default), `GREEN`, `WHITE` (high contrast), `LIGHT`; `THEME name` switches at once. Grid and
  charts re-read the colours on change. Colour still only carries meaning.
- **Vim mode** (opt-in) in the command line: `Esc` for normal mode, `h l w b e 0 ^ $`, `x D dd dw de`, `i a A I`,
  `cw ce cc C`, `k`/`j` for history; `Enter` always runs. `g`, `G`, `PgUp`, `PgDn`, `Ctrl+D`, `Ctrl+U` move in lists.
- **Keybinding overrides:** rebind any action in `SETTINGS`; conflicts, browser-reserved chords (`Ctrl+W`, `Ctrl+T`,
  `Ctrl+1..9`) and the fixed `Esc` / panel-focus keys are refused with a reason. `SHORTCUTS` shows the effective keys.
- **Packaging:** `Dockerfile`, `docker-compose.yml`, static frontend serving via `OPENTERM_STATIC_DIR`, Tauri scaffold in `desktop/`.

## January 2027
- **GUI mode has a new look** in the dark and the light themes: every toolbar, menu, window, table and the chart itself. Terminal mode and Keyboard only
  mode look the same as before.
- **The chart works with the mouse.** Drag a drawing or one of its points, place lines with a magnet, scroll back to older candles, and type a candle length.
- **Alerts:** the side panel lists indicator and drawing alerts too. The toolbar of a line has an alert button.
- **Plain words** in place of codes and capital letters in the screens of GUI mode.
- **Faster:** a screen opens in about 54 ms beside a live chart. Two new speed limits keep it that way.

Details are in [CHANGELOG.md](../CHANGELOG.md).

## December 2026
- **GUI mode is new, and the modes have new names.** GUI mode is built around one large chart and is the default for new users. The mode that was
  called GUI is now Terminal mode. The old Terminal mode is now Keyboard only mode. Type `GUI`, `TERMINAL` or `KEYBOARD` to switch.
- **News:** top stories read 54 business feeds, not 5, and refresh every minute. There are 83 feeds in all. Indian companies also get
  headlines from the Indian feeds.
- **India:** company accounts, a screener for about 3,250 NSE stocks, index and sector screens.
- **Company page:** `DES` shows price, key figures, accounts, news and holders on one page, and saves it as a PDF.
- **Faster data and clearer screens**, and more sentences in plain English.

Details are in [CHANGELOG.md](../CHANGELOG.md).

## Phases 21-32 (2026-11-24)
Charts depth, linked panels and symbol math, volume and order flow, replay and practice, a strategy lab (paper only), scanners and
smart alerts, options analytics, fundamentals and filings depth, macro / rates / commodities boards, the `QRY` query language with
Python and Excel access, local notebooks, and AI inside functions (suggested questions, the earnings card, the `RES` research
library). The list is in [CHANGELOG.md](../CHANGELOG.md); commands in [COMMANDS.md](COMMANDS.md). OpenTerm Script (Phase 25) followed on 2026-11-28.

## New since 0.1.0 (2026-11-02 to 2026-11-03, on `main`)
- **GUI mode** (called Terminal mode since December 2026)**:** one app, two shells. A new user starts in GUI mode (menu bar, sidebar with search, symbol picker, a toolbar on each panel,
  `Alt+H` help drawer, welcome card and a 2-minute tour). Switch with the `TERMINAL | GUI` status-bar control, `Alt+G` or `SETTINGS MODE`.
  Terminal mode (now Keyboard only mode) is unchanged. Eight panels (Q, GP, WL, N, WEI, FA, PORT, BT) got clearer loading, empty and error states.
- **MCP server (Phase 17):** `POST /mcp` (loopback only) and a stdio bridge `python -m openterm.mcp`, 17 read-only tools, no order tools. See [MCP.md](MCP.md).
- **Alert delivery (Phase 17):** email (SMTP, TLS always verified), Telegram or a webhook; all off by default; `DLVR` panel with test sends and a delivery log.
- **Daily brief (Phase 17):** movers, alerts, earnings, economic events and headlines with sources; scheduled (off by default); `BRIEF` panel.
- **Strategy editor:** `BT EDIT` is a code editor (CodeMirror 6: Python colours, line numbers) with starter templates
  (SMA cross, RSI mean reversion, breakout) and sandbox errors shown under the offending line while you type.
- Gate: pytest 1708, e2e 226. Startup bundle 119.9 KB gzip (budget 400 KB).

## Known limits
- The desktop app is built for Linux only and is unsigned. Windows and macOS builds are untested. See `docs/DESKTOP.md`.
- Free sources throttle: GDELT answers slowly and rate-limits; Yahoo needs a cookie and crumb. See `docs/DATA_LIMITS.md`.
- Settings sync merges per top-level field by change time (two devices editing different settings both keep their edit; the same field is last-write-wins). Each field is one unit, so `keys`, `poll`, `ai` and `chart` are replaced whole. It trusts each device's clock: the server refuses a time more than a day ahead of its own.
- No auto-update, no signed installers.
