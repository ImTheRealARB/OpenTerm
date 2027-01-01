# Changelog

Format: newest first, one section per phase. Details for each release are in `docs/RELEASE_NOTES.md`.

## Settings, logins and help for everybody (2027-01-01)
- GUI mode: one settings page for the look, charts, logins, AI, keys, data and the keyboard, with a search box.
- GUI mode: the AI part lists the models that the service offers now. Each API key says what it gives you and where to get it.
- GUI mode: a new help page with lessons that play on your real screen, every function with an example, the shortcuts, market words and problems.
- GUI mode: a tour for new users. It is offered once, at the bottom of the window.
- GUI mode: hold `Shift` and pull over the chart to see how much the price changed between two dates. The ruler button does the same. The new Info line tool keeps the numbers on the chart.
- GUI mode: the AI model list shows every model under its service, with the key, the plan and the price. One click sets the service and the model.
- GUI mode: the keys page starts with the keys you have, where each one is kept and whether it works. It tests them when you open it.
- GUI mode: new icons in the main menu, all of one size.
- `Alt+T` switches the mode too. Some programs take `Alt+G` for the whole computer, and then OpenTerm never receives it.
- Live Indian prices through Zerodha's own `kite` program, without the paid Kite Connect app. It is off until you turn it on. It reads prices only and cannot place an order.

## Everything about a company is one click from its chart (2027-01-01)
- GUI mode: tabs above the chart open the description, financials, news, forecasts, options, valuation, holders, filings and more. Chart goes back. More lists the tabs that do not fit.
- GUI mode: company names in tables are links. A click opens the company and keeps the list open. A right click offers the chart, financials, news, options, a watchlist and an alert.
- GUI mode: the details at the right edge say what the company does, with its value, price / earnings, sector and industry.
- GUI mode: tabs say Financials or Overview after the symbol, not a code. An Indian share has a button to its page on Screener.in.
- Fixed in every mode: share classes such as `BRK/B` did not open from the stock screener.
- Fixed: the list of US funds (`FSRC`) reads the public Nasdaq Trader file server, because the web page refuses programs now.
- Fixed: DBnomics data failed because the newest edition moved to another address of the same site.
- Fixed: the US Treasury source showed as down in the first days of January.

## A new look for GUI mode (2027-01-01)
- Every part of GUI mode is drawn again, in the dark and the light themes: tabs, toolbars, menus, windows, forms, tables, notes, the watchlist and the chart. Terminal mode and Keyboard only look the same as before.
- Calm surfaces with thin lines, one soft shadow under menus and windows, round corners, and the system font. Colour shows rise, fall, a warning or the chosen item only.
- Tables have more room, a highlight under the mouse, and figures that line up. Bars made of `#` and block letters are real bars now.
- Small text, market names and table notes are in normal letters. Key hints are gone from the screens in GUI and Terminal mode. The Shortcuts page still lists the keys.
- Screens that need an answer first open with their form and no error. Risk, Better mix and Attribution have a button that starts a portfolio.
- Faster: the mouse over a chart costs about 40 percent less work, and GUI mode opens about 30 ms sooner. Prices and other figures are written faster in every mode.
- Fixed in every mode: two indicators under the chart were not the same height, and one could be too small to read.
- Fixed in every mode: years in company tables had a comma, such as `1,960`.
- Fixed in every mode: Seasonals worked with quarterly prices for some shares, so the averages were wrong. It reads 20 years of daily prices now.
- Fixed: Market profile could stop with an error when the server refused a request.
- Fixed: a crypto recording that stopped at the disk limit could show no reason for a moment.
- Fixed: a note said that a source did not answer when the source had answered that there is no data.

## The chart in GUI mode works with the mouse (2027-01-01)
- Drag a drawing to move it, or drag one of its points. One drag is one step for `Ctrl+Z`. `Esc` gives it up. A locked drawing stays.
- A line follows the mouse while you place it. You can also press, pull and let go. A new plain line ends at its two points. The old one is now called Trend line in the same menu and still runs on to the right.
- The new Magnet button puts points on the open, high, low or close of the nearest candle. Hold `Ctrl` to turn it round.
- Scroll back and older candles load in front. A button goes back to the newest candle.
- The zoom and a pulled price scale stay when you change the chart type or the logarithmic scale. The Auto button lets the scale follow the candles again.
- Type a number on the chart for a candle length, such as `15` or `4h`.
- A range and a candle length that do not go together no longer end in an error. The one you picked stays and the other one changes.
- The note about an expired Kite login is a sentence with a Log in button.
- Fixed in every mode: the candle length Daily in the menu gave one day of data, not daily candles.
- The side panel lists indicator and drawing alerts too. The alert window makes indicator alerts, such as `RSI14<30`, and the toolbar of a selected line has an alert button.
- The details show whether the market is open, and the price change over six periods.
- The price scale can be on the left. Look in the chart settings under Scales and lines.
- Candles under a day go back 60 days on Yahoo when you scroll. They stopped after one month before.
- Table headings in GUI mode are in normal letters. The Kite screen has Log in and Log out buttons.
- An old copy of the prices on the chart is replaced by the new one without a click.
- The Home page shows whole headlines. Tabs, tiles and notes inside the screens use normal letters and no key numbers. Scroll bars are thin.
- The watchlist has room for long symbols and large prices. The bottom bar and the tabs of a screen fit beside a chart in a small window.
- The list of scripts has a Delete button. Press it twice.
- Fixed: a new tab could open as an empty panel beside the chart after you closed that panel with `Alt+W`.
- Fixed in every mode: a screen opened where the one before it was scrolled to, for example Settings at its end.
- Fixed: a fired indicator or drawing alert showed no message and no desktop notification. An indicator alert kept an old CHECK FAILED note after the source came back.
- Fixed: the boxes in the trading journal blocked almost every shortcut. Alt shortcuts now work on a Mac and on more keyboard layouts.

## Much more news, and newer news (2026-12-30)
- Top stories read 54 business feeds. They read 5 before. The same hours show about five times as many headlines, and the list holds 500 in place of 200.
- 83 feeds in all, 45 before. New: Wall Street Journal, New York Times, Financial Times sections, Investing.com sections, FXStreet, Benzinga, Fortune, CNA, SCMP, Japan Times, CNBC-TV18, more from Economic Times and BusinessLine, The Hindu, Times of India, Business Today, Rigzone, Mining.com, Decrypt and more. Feeds that refuse feed readers are gone.
- Top stories refresh every minute, not every two. A slow feed no longer holds up the list, and a feed that fails keeps its last headlines and is named under NOT ANSWERING.
- News about an Indian company includes the headlines about it in the Indian feeds, often hours before the search finds them.
- The headlines next to the chart in GUI mode show five stories and refresh while you look at them. They could show days old stories before.
- Fixed: OpenTerm used up the free Marketaux limit too fast. It asked again every minute for a company without headlines, and after a refusal. It now remembers both.
- Fixed: the Financial Times and The Register feeds had moved and never answered. Fixed: RBI releases showed as new for 5.5 hours.

## GUI mode is easier to use (2026-12-30)
- A screen opens beside the chart and no longer covers it. The buttons at the right edge have names, and every button has a tooltip with its key.
- The search box starts with examples to try, and it finds a company screen by the name of its section, such as `financials`.
- New Help and Settings pages for GUI mode, with buttons and lists in place of typed commands. The new tab page shows recent securities, saved layouts and the apps.
- An empty watchlist has a button that adds the company on the chart. The candle length menu is one small table.
- Fixed: the values above the chart stayed on the last candle under the mouse after the mouse had left. They now go back to the newest candle.

## A chart-first GUI mode, and new names for the modes (2026-12-29)
- New GUI mode: one large chart with toolbars, drawing tools you place with clicks, a watchlist with details, tabs, a start page, and a drawer for every other screen. Typing opens a search box. It has a dark and a light theme.
- The chart in GUI mode has a legend with live values, a right-click menu, a settings window (colours, grid, scales, margins, alerts, events) and a toolbar for the selected drawing. Drawings now store a colour, a width and a line style, and the other modes show them too.
- The side panel of GUI mode shows the watchlist (sections, flags, sorting, a menu on each row) with the newest headlines, or your alerts and their log, or the chart's object tree and data window. Its width can be changed. News, calendar and AI screens have tabs.
- GUI mode has a search box with kinds and recent securities, a window with all indicators, your scripts and your own formulas, and a window for price, daily change and news alerts.
- GUI mode has a bottom panel with the strategy tester and the paper account, an order form (review first, then send, simulated money only), Sell and Buy boxes on the chart, a screener you work with buttons, and company pages with a large chart and tabs.
- GUI mode has an apps window with every screen of OpenTerm in 29 apps, a search and a full list. About 75 screens have a small form in place of a typed command, with ready answers. CSV and refresh are buttons in the header.
- GUI mode shows up to eight charts in one tab, in 14 arrangements. They can share the security, the candle length, the crosshair and the dates. A saved layout keeps them.
- GUI mode looks like the rest of OpenTerm: the same colours and themes, square corners, fixed-width numbers, and the code of each screen in orange.
- New users start in GUI mode. If you have used OpenTerm before, it opens in the mode you had.
- `Ctrl+Z` and `Ctrl+Y` undo and redo changes of a chart in every mode: drawings, indicators, range and chart type.
- Two new drawing tools: a brush and icons. GUI mode can zoom in to a box you draw.
- Fixed: two charts of the same security overwrote each other's drawings. Fixed: a drawing point between two bars (a daily drawing on weekly bars, or a holiday) was drawn at the left edge of the chart.
- The mode that was called GUI is now Terminal mode. The old Terminal mode is now Keyboard only mode. `Alt+G` steps through all three.
- In GUI mode a ticker on its own (`AAPL`, or `apple`) opens the chart. `AAPL DES` opens the company page. In the other modes a ticker still opens the company page.
- Type `GUI`, `TERMINAL` or `KEYBOARD` to switch modes (`gui mode`, `MODE GUI` and `switch to terminal mode` work too). The top row of Terminal mode has a `GUI mode` button.
- `SETTINGS MODE KEYBOARD` and `SETTINGS MODE TERMINAL` replace `SETTINGS MODE TERMINAL` and `SETTINGS MODE GUI`. Your saved choice is converted, so OpenTerm opens in the same screen as before.
- The tour card no longer runs off the bottom of the screen.

## India screens, research tools and your own files (2026-12-25)
- India: `MOV IN` (movers, with delivery %), `DLV`, `DEALS` (bulk and block deals), `FLOWS` (foreign and Indian funds), `ERN IN` (results dates), and `FIL`, `HDS`, `OWN` and `OMON` for NSE companies. `DES` warns about an F&O ban, pledged shares and NSE watch lists. The calculators work for Indian companies.
- The NSE website data is off by default. Turn it on with `SETTINGS NSE ON`, and read the terms note in `docs/DATA_LIMITS.md` first.
- `COMP TCS.NS INFY.NS` shows two to four companies side by side. `MODEL` makes a three year forecast and saves it as Excel. `DES` saves a PDF report.
- `CAL` lists the coming dates of your companies. `SECT` shows sector returns. `WEI FUT` shows futures. `MF RANK` ranks Indian funds. `BTMM IN` has more figures. `N TRENDS` shows what the news talks about.
- `LIB` keeps your own documents, `AI FILES` asks them, `AI CALL` sums up an Indian earnings call, and `JRNL TAX` estimates Indian capital gains.
- A click on a line in `SETTINGS` changes it. Rupee amounts are in crore. Currency rates show four decimals. `HOME` no longer repeats a headline.
- `CN` searches Indian companies by name too. The launcher no longer waits 1 to 3 seconds longer than the server needs.

## Company page (2026-12-25)
- `DES` is now one page about a company: price with a one-year chart, key figures, four years of accounts, the newest headlines, the main holders and what the company does. A bare ticker opens it. It works for US and Indian companies.
- Each part loads by itself and shows its own source, age and errors. Each links to its full screen (`GP`, `EE`, `FA`, `N`, `HDS`).
- `J` and `K` move through the headlines, `Enter` opens the article, `PageUp` and `PageDown` scroll the page.
- News for companies on the NSE and BSE is also searched by company name. `RELIANCE.NS N` finds about 20 headlines, where the ticker alone found none to three.

## India (2026-12-25)
- `FA` works for companies on the NSE and BSE: income statement, balance sheet and cash flow from Yahoo, about 4 years and 5 quarters, in crore. The panel names the currency, because some companies (Infosys) report in US dollars.
- `EQS MARKET=IN` screens about 3,250 NSE stocks, with P/E, P/B, dividend yield, ROE, margins, growth and debt to equity. `indian stocks with pe below 15 and roe above 20` works as plain English. `RANK<=100` keeps the 100 largest companies.
- Daily charts of Indian and Japanese stocks no longer end one day early after the close.
- "Indian stocks" in plain English now means the NSE. Before, it meant Indian companies listed in the US.

## Interface polish (2026-12-22)
- Views inside a panel (`1 CALLS  2 PUTS`) are buttons now. Before, only the number keys worked.
- Tables wider than their panel scroll sideways with Shift + Left/Right, Shift + wheel or a trackpad swipe. Before, the last columns of `OMON`, `EQS` and others could not be reached.
- One selection colour, one `?` per panel, white values with amber labels, and a calmer red. All four themes follow the same rules.
- The active tab joins the workspace, and the Sidebar and Tiles buttons moved to the top of the sidebar, which frees a row for data.
- Suggestions show the matched letters in bold.
- Repeated notes print once, and long lists of notes fold. Empty and failed panels show the reason and a button instead of an empty table.
- `HOME` no longer cuts the last rows of its tiles. Levels such as volatility no longer carry a plus sign.
- The STALE retry now also covers quotes, `HOME`, `DES`, `MOV`, `EQS` and the macro panels.

## Faster data (2026-12-22)
- Opening many panels at once no longer ends in `PROVIDER DOWN`. OpenTerm's own rate limiter refused some calls and then marked the healthy source as down; calls now wait in line, and only a real refusal from the source counts against it.
- Connections to data sources stay open for 2 minutes instead of 5 seconds, so most fetches skip a new TLS handshake (Yahoo: about 840 ms new, 70 ms reused).
- All Yahoo screens share one login; quotes and multi-symbol screens no longer sleep on a timer, even for cached data.
- The shared boards (news, movers, macro, rates, calendar, crypto, company list) load in the background at start (`cache: warm_start` in `config.yaml`), and opening a company quietly loads its other main screens.
- News search (`N oil prices`) asks Bing News first and usually answers in 0.5-4 s. GDELT, which takes 5-15 s and often refuses, is now the backup.
- A panel that shows a STALE copy asks again by itself after 1.5 s and 5 s.
- MACRO and FRED work again: FRED started refusing HTTP/2 from OpenTerm, so it is asked over HTTP/1.1.

## Plain English fixes (2026-12-22)
- Market-wide phrases open their screen instead of a company with a similar name: `top gainers`, `crypto`, `economic calendar`, `us inflation rate`, `interest rates`, `my portfolio`, `open settings` and about 60 more.
- A company name works where a ticker goes: `apple dcf`, `gp tesla`, `RELIANCE`, `home depot chart`. Before, `APPLE` was sent as a ticker and the panel failed.
- Every word of a name counts: `vodafone idea` is no longer Vodafone and `hdfc life` is no longer HDFC Bank. If the name search is down, OpenTerm asks instead of guessing.
- New sentences: price alerts, adding to a named watchlist, correlation, CEO, short interest, splits, DCF, shareholders, fund holdings.
- A sentence it cannot read now offers matching screens, a news search and the AI panel instead of `UNKNOWN FUNCTION: IS`.

## OpenTerm Script part 2: strategies, server alerts, script scans (2026-11-30)
- A script can start with `strategy(...)` instead of `indicator(...)`. `strategy.entry`, `strategy.close` and `strategy.close_all` set the position; `strategy.position_size` reads it.
- `BT AAPL SCRIPT=CROSS(20,50) 1D 10Y` backtests a saved strategy script. Orders fill at the next bar's open in the normal BT engine, with the same fees, slippage, stops and labels as a rule (`HISTORICAL SIMULATION, NOT A FORECAST`). The header's `stop_pct`, `target_pct`, `fees_bps` and `slip_bps` are defaults that `STOP=`, `TARGET=`, `FEES=` and `SLIP=` override.
- Script alerts now run on the server by default: `ALRT AAPL SCRIPT=NAME` is checked every 15 minutes on complete daily bars, also with OpenTerm closed, and sends through your DLVR channels. Add `ON=BROWSER` for the old live-tick alert in the open tab. ALRT shows `SERVER` or `THIS TAB` for each script alert.
- `SCAN SPX SCRIPT=NAME COND="title"` scans a universe with a saved script. A match is the condition (or an `alert(...)` call) on the newest daily bar.
- `polyline.new(xs, ys, closed, color, fill_color, width)` draws a line through many points.
- Review fixes (2026-11-30): a script BT run says who decides shorts (the script; not filled on NSE/BSE) instead of LONG ONLY; a server alert check on unchanged bars now refreshes its LAST CHECK time and clears a one-off NOT CHECKED note; ALRT and the delivered message name the data source and its time; SYNTHETIC symbols never send; script inputs such as `0x10` or a blank are errors in GP too (same rule as the server); SCAN says when the newest daily bar may still be forming.

## OpenTerm Script (2026-11-28)
A small language for your own chart indicators and alerts (strategies come in part 2):
- `SCRIPT` opens the editor with 20 starter examples. Ctrl+Enter checks and saves; errors show the line and column.
- `AAPL GP SCRIPT=RSI_BANDS(14,70)` draws a saved script on the chart (lines, fills, shapes, labels, tables). Shift+I edits its inputs.
- `ALRT AAPL SCRIPT=RSI_BANDS COND="RSI down"` fires when the script's alert condition becomes true on a new bar.
- A paste importer converts scripts written for other charting tools where the features match, and lists the lines it dropped.
- Scripts run in a background worker and never use `eval`. A 40-line script over 10,000 bars takes about 16 ms.

## FMP backups for profile and dividends (2026-11-28)
- With a free `FMP_API_KEY`, `DES` and `DVD` get a backup source after Yahoo. `DVD` now says which dates the answering source does not send.

## MOV header time and an FMP backup (2026-11-28)
- `MOV` always says what its time is: Nasdaq's own "data as of", `QUOTES hh:mm:ss` (Yahoo's newest trade time) or `FETCHED hh:mm:ss` (when OpenTerm fetched it, for TradingView and FMP, which give no time). It used to show no time for TradingView.
- Financial Modeling Prep (free `FMP_API_KEY`) is the last backup for `MOV`: gainers, losers and most active, no volume column.

## TradingView for the screener and market movers (2026-11-26)
A second free source for `EQS` and `MOV` while Nasdaq refuses OpenTerm, tried before Yahoo (details in
[docs/DATA_LIMITS.md](docs/DATA_LIMITS.md) and [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)):
- `EQS` loads the whole US stock list in about 1.5 seconds (Yahoo took 10 to 20), with each company's country.
- `MOV` has all five tabs again, including $ volume and Nasdaq-100.
- No key needed. If TradingView is down too, Yahoo still answers as before.

## Other sources while Nasdaq blocks OpenTerm (2026-11-26)
Nasdaq's website API now refuses OpenTerm. These functions work on live data again, from other sources (details in
[docs/DATA_LIMITS.md](docs/DATA_LIMITS.md)):
- `EQS` and the plain-English company list: Yahoo's screener (no key). `apple` again opens Apple at once.
- `MOV`: Yahoo's gainers, losers and most active lists (no key). The $ volume and Nasdaq-100 tabs say they are not in this source.
- `ERN`, `BRIEF` earnings and `IPO`: Finnhub (free key `FINNHUB_API_KEY`).
- Earnings markers on `GP`: Financial Modeling Prep (free key `FMP_API_KEY`).
- When a missing key is the only way to another source, the error text names that key.

## Audit fixes and two bug fixes (2026-11-26)
An outside code audit found 63 issues; 39 were confirmed, 23 partly confirmed and 1 was a false alarm. The confirmed ones are fixed, in 10 groups:
- Security: strategy code can no longer escape its sandbox; backtest runs and settings changes are accepted from this computer only; secrets
  stay out of error text; links and outbound web requests are checked (no `javascript:` links, no requests to private addresses); CSV exports
  cannot carry spreadsheet formulas.
- Honest data: a view built from old data is marked STALE instead of fresh.
- AI: a panel says UNGROUNDED unless tools really grounded the answer; the audit log lists only tools the model was offered.
- Money maths: forex profit and loss, option profit chances, live backtest sizes and some metrics are corrected.
- Reliability: the source fallback and its cool-down after failures, shutdown, extensions, the MCP server, the Kite login (one-time `state`) and
  the network bind (a public address needs `OPENTERM_ALLOW_PUBLIC_BIND=1`) are hardened.
- Panels: AI and SWARM runs stop when their panel is replaced; BT EDIT keeps unsaved text when a panel is maximized.
- Data: stored journal trades are re-keyed with the corrected rule (database migration 21).
- Extensions may say how old their data is (`as_of`, `stale`): [docs/EXTENSIONS.md](docs/EXTENSIONS.md).

Two bugs found on live data, both after Nasdaq started to block OpenTerm (see [docs/DATA_LIMITS.md](docs/DATA_LIMITS.md)):
- Plain English (`apple stock price past 5 years`) showed no preview when the company list could not load. It now asks Yahoo's name search.
- An unknown ticker (`ZZZZQ GP`) said PROVIDER DOWN. It now says NO DATA FOR SYMBOL when the main source says the ticker does not exist.

## Phases 21-32 gap pass (2026-11-25)
Items the first build left out, now built. Commands: [docs/COMMANDS.md](docs/COMMANDS.md) and [docs/FUNCTIONS.md](docs/FUNCTIONS.md).
- `BT OPT ... FIT=SHARPE-2*DD`: your own fitness formula over the run metrics (safe parser, no code runs).
- `GP ... REPLAY <date> STOP=5 TARGET=10`: stop and target exits in the practice book, settled with the backtester's intrabar rule.
- Kite (read-only): `DOM RELIANCE.NS` shows the Indian 5-level book, `TAS RELIANCE.NS` an estimated tape (tick rule, labelled ESTIMATED), `REC RELIANCE.NS ON` records Kite prints and book changes.
- `EQS` filters, sorts and shows SEC formula fields (`EQS ROE>15 MARGIN>10`, percent).
- `EQS` SEC rows show PERIOD END and FILED, the real filing date from EDGAR's XBRL index (2026-11-30).
- `CUST`: customer concentration, dated and sourced. A PARSED section reads each customer's share (of revenue, of receivables) from the latest 10-K's own XBRL; a 10-K that tags none says NOT DISCLOSED IN XBRL. SEC company-facts rows and 100% total rows stay in their own section (2026-11-30). Review fixes: a share of one segment or product shows that SCOPE (never as a share of the company's revenue); customer dollar amounts tagged on the customer axis are read too; a share tagged above 100% is flagged; a failed read says ERR with the source; filing-date indexes load side by side and are refetched when their quarter closes.
- `IBQ 2024 SIC` (or `DIV`) groups by SEC industry code.
- `BIO` adds a proxy statement (DEF 14A) name-match section.
- New `ETS` (`AA ETS`): EU emissions trading verified emissions by account holder (Union Registry public data).
- `MA` rows show the stated deal value with the sentence it came from, or NOT STATED / NOT READ.

## Phases 21-32: charts, order flow, replay, strategy lab, scanners, options, fundamentals, macro, query language, AI in functions (2026-11-24)
Commands and keys for all of these: [docs/COMMANDS.md](docs/COMMANDS.md). Phase 25 (a script language) is deferred.
- Charts (21): 30 drawing tools with an object tree, 16 chart types (adds Renko, Kagi, point and figure, line break, range, columns, high-low, step, volume candles), candle lengths from 2 hours to 12 months, Binance 1-second bars.
- Linked panels and symbol math (22): link groups, formulas as securities (`AAPL/MSFT GP`, `2*GLD-SLV`), stored synthetics, intraday CSV import, `TRA` and `BETA`, watchlist flags and sections.
- Volume and order flow (23): volume profiles and anchored VWAP on GP, `TPO`, `DOM` / `LIQH` depth, crypto tape `TAS`, big trades `BIGT`, footprint `FOOT`.
- Replay and practice (24): `GP ... REPLAY [date]` with a practice book saved to JRNL, linked replay, an opt-in tick recorder (`REC`).
- Strategy lab (26): `BT OPT` (grid, random and genetic search) with overfitting checks (PBO, deflated Sharpe), walk-forward, stop / target exits, `BT LIVE` paper forward tests. Paper only: OpenTerm never sends a real order.
- Scanners (27): `SCAN` over index, ETF, watchlist and NIFTY universes, indicator columns `Q ... COLS=`, indicator and drawing alerts, `MRR` index movers, ETF screener `FSRC`, `IMAP CRYPTO|ETF|NIFTY`.
- Options (28): probabilities, expected move, max pain, P/L curves, IV cone and rank, OI build-up, `OSCAN`, an opt-in chain recorder `OREC`.
- Fundamentals and filings (29): `GF EM DDIS SCORE FRM IBQ REVS`, `EQS BT`, full-text filing search `FTS`, `LEGAL`, `ESG`, `MA`, `BIO`, `RELS`.
- Macro, rates and commodities (30): `MMR NOWC ECFC FOMC WB CRPR FWCV BTMM WCRS CDR CTM TSYS NRGF AGRI RE WPE`, WIRP meeting odds.
- Query language and notebooks (31): `QRY` / `FLD`, the same queries from the Python SDK and from Excel (`/api/xl/...`, this computer only), local JupyterLab `NB`.
- AI inside functions (32): `?` in every table panel suggests questions that open AI with that panel's data, the `ERN` earnings card (`A`, from the 8-K press release), `AI FILING <SYM> EARNINGS`, `AI-EXTRACTED` labels, the `RES` research library (BIS, Fed, ECB, RBI, arXiv q-fin).

## Standalone desktop app, per-field settings sync, translated skill references (2026-11-15)
- Desktop: the backend is frozen into one executable (PyInstaller, `desktop/sidecar/`) and shipped inside the Tauri app as a sidecar, with the built frontend and `config.yaml` as bundle resources; the database and `.env` live in the per-user app data folder; a busy port 8765 falls back to a free one; the backend exits when the window's process dies. The frozen backend is smoke-tested on Windows (health, frontend, quote, BT rule and Python-strategy jobs, quant jobs, AI desks). The Rust shell has not been compiled yet: the new `desktop-check` workflow compiles it on Windows, macOS and Linux for pull requests that touch `desktop/`. Start-up takes 8 to 20 s with no splash screen.
- Release builds: the full desktop icon set (`.ico`, `.icns`); Windows builds failed without `icons/icon.ico`.
- Settings sync merges per field: each setting carries its own change time, so edits to different settings on two devices both survive (before, the newer whole document won). Old saved settings load as before.
- AI skills: the Chinese reference files of `elliott-wave`, `harmonic`, `ichimoku` and `smc` are translated into English and appended as reference sections.
- BT: per-bar rows are built from a numpy copy of the price frame instead of `frame.loc`: a 10-year daily run went from about 165 to 148 ms in-process (about 10%); results are unchanged (the Vibe cross-checks pass).
- Tests: the POSIX file-mode checks for the remote token and `mcp_servers.yaml` are skipped on Windows, which has no mode bits.

## Orders, broker sync, journal, MCP client, extensions, web tools, alpha zoo (2026-11-10)
- `ORD` orders (Phase 18 step 1): paper by default (Alpaca paper); Alpaca live and Kite live only after the key, `L` plus a typed phrase, a mandate that allows the symbol and size (default allows nothing), and typing the symbol again. Every order gets a one-time confirm token (60 s, bound to that exact order); `X` kill switch cancels everything and blocks new orders across restarts; a hash-chained order ledger (migration 19); paper vs live decided by the broker host, never a flag. `I` adds fills to PORT as labelled lots. The AI cannot place, change or cancel orders.
- `SYNC` / `PORT SYNC` (Phase 18 step 2): read-only Kite holdings (and day positions) and IBKR through the Client Portal Gateway on this machine into a PORT portfolio; re-syncs replace only that broker's lots, manual lots are never touched (shown as CONFLICT). Not yet tried against real accounts.
- `JRNL` trade journal: import Zerodha, IBKR Flex, Alpaca or any CSV (migration 18); FIFO round trips, stats per currency, behaviour findings that print their rule and say `NOT ENOUGH HISTORY` instead of guessing, and a Shadow Account replay through the backtester. The AI reads only stats and findings (`journal` tool). Formats follow the brokers' documentation; not yet checked against real exports.
- `MCP` client: call tools of other MCP servers (stdio or HTTP) from AI and SWARM as `<server>.<tool>`; every server off until enabled, a per-tool allow-list, order-like tool names refused, results fenced as untrusted and never counted as grounding. Two NSE India presets (`stock-nse-india`, MIT; `nse-mcp`, no licence stated) are listed disabled; a live check on 2026-11-10 called all 10 allowed tools, 9 answered with data and 1 was blocked by NSE (403) from a cloud machine (`docs/MCP.md`).
- `EXT` extensions: read-only providers, AI tools and routes from installed packages or `<data dir>/extensions/`, off until enabled, a crashing one shows `ERR` and the rest keep working (`docs/EXTENSIONS.md`, example in `examples/extensions/hello/`). Remote mode `OPENTERM_REMOTE=1` for your own server: token login with a hashed token, session cookie, no loopback trust behind a proxy, `/mcp` refused, Caddy compose file (`docs/HOSTING.md`). There is no logout button yet.
- `SRC=NASDAQ` pins one data source for one command (it answers alone or says why not; no silent fallback), `SETTINGS SOURCE <kind> <source>` sets a preferred one; `sdk/python` (`openterm-sdk`) returns DataFrames with source and age attached.
- Keyed sources Twelve Data, Alpha Vantage and Polygon (free keys, `APIKEYS`); with no key they show `KEY REQUIRED` and nothing changes. Polygon and FMP fixtures are doc-shaped (NOT A RECORDING). The Alpha Vantage key test can report OK for a wrong key (the service answers 200 either way).
- AI: `SETTINGS AI STORETEXT ON` keeps question and answer text beside the ledger (off by default; purge keeps the chain valid, `AUDIT` shows it); OCR for scanned PDFs in `AI DOC` (optional `uv sync --extra ocr` plus `tesseract`); a `patterns` tool; `AI BT CODE <idea>` drafts a SignalEngine strategy, checked by the `BT EDIT` sandbox check and never run; `AI FILING <SYM> GUIDANCE` and `CHAIN`.
- Web tools for the AI, **off by default** (`SETTINGS AI WEB ON`): `web_search` (Brave or Tavily key, or your own SearXNG) and `read_url` (public addresses only, redirects re-checked, size and time caps, per-answer limits). Web text is fenced as untrusted and never counts as grounding; SWARM desks report web coverage.
- `ALPHA` alpha zoo: 435 factors from Vibe-Trading (commit `8b8e083`, MIT) in families `core` (the 29 before, still the default), `alpha101`, `qlib158`, `academic`, `gtja191`, `all`; 43 skipped with reasons in `docs/porting/VIBE_ALPHAS_SKIPPED.md`; a no-lookahead test runs on every factor. GTJA factors use the typical price where they ask for VWAP (daily bars have none). `ROC10` now has the opposite sign, following upstream. `FAMILY=ALL` on 200 names takes about 36 s.
- `BT EXPORT <run> MQL5|PDF|XLSX`: a MetaTrader 5 Expert Advisor (rule runs only), a PDF report or an Excel workbook of a stored run. `UNLK` stays unbuilt (`docs/DATA_LIMITS.md`).
- Playbooks: 11 more Vibe-Trading skills (57 of 89): 7 translated from Chinese into English (credit-analysis, etf-analysis, financial-statement, fund-analysis, sector-rotation, sentiment-analysis, trade-journal on the `journal` tool; the etf-analysis leveraged-decay formula corrected to L(L-1)/2 x sigma^2 x T) and 4 that use the opt-in web tools. Web steps say "needs SETTINGS AI WEB ON" and are skipped, and said so, when web is off. 32 still skipped with reasons in `docs/porting/VIBE_SKILLS_SKIPPED.md`.
- Packaging: the Dockerfile builds and runs under compose (health 200); the Tauri desktop app builds on Linux (deb 1.7 MB, AppImage 77 MB; the window only, the backend is not bundled yet); an optional updater and `release.yml` build tagged desktop releases into a draft GitHub release, unsigned unless you add the signing secrets. Not yet run on GitHub; Windows, macOS and code signing are owner steps (`docs/DESKTOP.md`).
- Screen: ORD's function band fits one row (Side, Type, Release, Fills to PORT and Reload are in the help drawer; their keys work).

## Audit fixes (2026-11-06)
All 29 findings of an external code audit, fixed with tests (PR #29).
- Security: other web pages in your browser can no longer send commands to OpenTerm (changing requests and the live socket need no `Origin` or a local one, and JSON bodies need `Content-Type: application/json`); the strategy sandbox closes an escape route and now also refuses file, process and network access while strategy code runs; CSV exports from PORT and BT neutralise spreadsheet formulas; webhooks cannot target your own machine or private networks; the Kite token is redacted from logs and every keyed source picks up a key set in APIKEYS without a restart.
- Data: a newer quote is no longer hidden by an older live tick; tick sources and the day range are labelled correctly; an expired Kite login no longer poisons the cache; `YTD` means since 1 January on every source; derivatives screens keep the STALE label of their inputs.
- Maths: RISK, OPT, ATTR and FACT read a holding's currency from its prices when none was typed; BT MC and BT WF work on options runs; an OR rule with CROSS works before the first cross (results of such rules change); crypto HIVG annualises with 365 days; YAS refuses yields at or below -50% instead of crashing.
- Reliability: shutdown waits for alert, delivery and job work before the database closes; a deleted backtest run cannot come back from memory; news alerts check every symbol at once.
- Screen: a second AI or SWARM command in a panel cancels the first paid stream and keeps the panel's chat across maximize; the chart's volume bars follow live ticks; the GUI candle-length list checks your default range; settings stay in sync across two open tabs; charts send indicator work in one message and keep their live subscription when you change range.
- Speed: every route sends its answer straight through orjson (a 50,000-bar chart 203 ms to 10 ms on the server); the BT run list has an index.
- Tooling: an ESLint gate for React hooks rules (it found and fixed real bugs in Grid, FXC and others); the quick test picker finds route tests; the bench measures the largest answers (39 budgets); CI actions pinned to exact versions, failing e2e tests keep a screenshot and trace; seven test races fixed.

## Home page and ticker tape (2026-11-05)
- New `HOME` function, and the page OpenTerm opens on: a dense terminal grid with a scrolling ticker tape on top, blocks of numbers (indices for the US, India, Europe and Asia; FX, commodities and crypto; rates and volatility) and blocks of headlines by section (top, markets, economy, companies, tech, India, commodities and crypto), each headline row showing source, age and title. `J` / `K` move between rows, `H` / `L` between blocks, Enter opens a headline's article (or a number's chart in a new panel), F5 refreshes; everything is clickable. A block that cannot load says `ERR` with the reason and never shows made-up headlines. Headline blocks use `GET /api/news?section=...`.
- New setting `startup` (`SETTINGS STARTUP HOME|LAYOUT`, also a row in SETTINGS): `home` (default) opens HOME in a new browser session; `layout` restores your saved workspace as before. Saved layouts and `LAYOUT LOAD` are unchanged, and the `HOME` command brings the page back any time.
- New `TAPE` command, stored in your settings and synced: `TAPE` lists the symbols, `TAPE ADD SYM [MKT]`, `TAPE DEL SYM`, `TAPE RESET`, `TAPE ON|OFF` (also show the tape in the top bar on every screen; `SETTINGS TAPE ON|OFF` is the same). Up to 30 symbols. The tape is one CSS transform animation (an allowed exception to "no animations": a tape is motion), paused on hover and while the tab is hidden, and off under the operating system's reduced-motion setting. Prices follow the live ticks; STALE, SYNTHETIC and ERR show per item. HOME and the tape share one quote request and one subscription.

## Phase 20: News feeds and filters (2026-11-05)
- NEWS reads 45 free, keyless RSS / Atom feeds from one table (`providers/news_feeds.py`): tech (TechCrunch, The Verge, Ars Technica, Wired, Hacker News, MIT Technology Review, Engadget, The Register, CNBC / BBC / Guardian / ET / Mint tech), global business, India (ET, Mint, Business Standard, BusinessLine, NDTV Profit, RBI, SEBI), official (Fed, ECB, SEC), oil and crypto. Plain `N` still shows the original five top-stories feeds.
- Feeds are fetched at once with a 6 s limit each; a dead feed is named under NOT ANSWERING and never blocks the rest. Per-feed cache 60 s (30 s for tech and crypto), identical headlines from different feeds show once, newest first, with source and age.
- `GET /api/news` takes `region`, `sector`, `commodity`, `section`, `q` and `limit`; same item shape as before (the answer adds `feeds_ok` and `feeds_total`). `N TECH`, `N INDIA`, `N COUNTRY IN`, `N SECTOR BANKS`, `N COMMODITY GOLD`, `N SEARCH rate cut`, combinable; the panel shows a FILTER line and `n/m FEEDS OK`. Matching is feed tags plus keyword tables in `news_tags.py`.

## Phase 20: SWARM desks, skills, desk tools, MCP command (2026-11-05)
- `AI FILING <SYMBOL> <question>` and `AI FILING <SYMBOL> DRIVERS` (US filers): answers from the newest 10-K / 10-Q, and every quote the model gives is checked word for word against the filing; unchecked quotes show `UNVERIFIED` and their claims are left out of the summary. Needs `SEC_USER_AGENT`; no transcripts.
- 12 new read-only tools for AI desks and MCP clients: `indicators option_price option_payoff etf holders insiders calendar pred energy crypto_funding crypto_depth rigor`. Same routes as the panels, 6,000-character results, no order tools (a test scans the names).
- SWARM engine: desks can declare variables (`NAME=value`), tasks that depend on earlier tasks, 2 roles at once, 8 tool rounds and 120 seconds per role, 40,000 output tokens per run. A cost estimate shows before a run; over the daily cap the server refuses with `spend_cap` (402) unless `--force`. Your own desks load from `<data dir>/presets/*.yaml`. Every desk shows a coverage label (FULL, PARTIAL, UNAVAILABLE) and what it cannot do.
- 30 Vibe-Trading desks ported (HKUDS/Vibe-Trading at 8172827, MIT; `THIRD_PARTY.md`): `EQRESEARCH`, `INVCOMM`, `RISKCOMM`, `CRYPTODESK` and more, code table in `docs/COMMANDS.md`. All are PARTIAL (no web search, no shell, no China A-share data): `docs/porting/VIBE_PRESETS.md`.
- 46 of 89 Vibe-Trading skills ported; 43 skipped with reasons (`docs/porting/VIBE_SKILLS_SKIPPED.md`). New `skills` search tool and a `section` argument on `skill`.
- `openterm-mcp` console command for MCP clients (same bridge as `python -m openterm.mcp`); MCP now lists 30 read-only tools. New `docs/API.md` for the REST routes, CSV export and Python / Excel use.
- Alerts now fire on the OpenTerm server, so a price or news alert reaches your delivery channels with the browser closed (`ALRT` shows engine state and why an alert was skipped; active only while OpenTerm runs). Delivery retries a failed send after 30 s, 2 min and 10 min, has a daily cap per channel (default 50), and Telegram messages are escaped and split at 4,096 characters.
- Recipients are private: `GET/PUT /api/delivery` no longer return the email address or Telegram chat id (only `configured` and a masked hint such as `a•••@gmail.com`); typing a new value replaces it, an empty one keeps it. `DLVR` `P` pairs Telegram: it shows the bot link and a one-time code (10 minutes, one use), the backend reads the chat id from Telegram and stores it, and the browser only learns `paired: true`.
- Per-alert delivery channels: `ALRT AAPL > 200 VIA TG,EMAIL` and `ALRT NEWS RECALL VIA WEBHOOK` send that alert only to the chosen channels (no `VIA` = every channel switched on in `DLVR`, as before). A chosen channel that is switched off is logged as skipped with the reason `CHANNEL OFF`; `ALRT` lists each alert's channels.
- Not in this phase: Filings Intelligence, a `patterns` tool, `web_search` / `read_url` (left out on purpose), and any rework of `BRIEF` (the Phase 17 versions stay).

## GUI layout and README screenshots (2026-11-05)
- The sidebar and the menu bar's category menus are now one or the other: with the sidebar open the strip under the command line holds only the `Sidebar` and `Tabs`/`Tiles` buttons; hide the sidebar and the seven category menus appear there. The tour's first step follows.
- With the status bar off (the GUI default) its grid row no longer stays reserved: the workspace reaches the bottom of the window.
- README screenshots are GUI mode now and are taken on a 960 x 600 page at 2x (was 1440 x 810): GitHub scales a picture to about 880 px, so the old ones showed the text at 60% size. `scripts/screenshots.mjs` has the new sizes, a `gui-sidebar` shot, and `keepOnly` to close the starter panels.
- e2e: 3 new/changed GUI tests (sidebar/menus swap, no empty footer strip); the specs that open a horizontal menu hide the sidebar first.

## Strategy editor (2026-11-03)
- `BT EDIT` uses CodeMirror 6: Python syntax colours, line numbers, bracket matching, undo history. It loads as its own chunk (126 KB gzip) only when an editor opens; startup bundle unchanged (119.9 KB).
- Starter templates: SMA cross, RSI mean reversion, breakout (`GET /api/bt/templates`). A new strategy name opens the template list; `T` (after Esc) reopens it.
- Inline sandbox errors: 0.4 s after typing stops, `POST /api/bt/check` runs the sandbox check (nothing saved) and the message shows under the offending line and as a `SANDBOX:` line.
- Tests: 14 new pytest (1708 total), 6 vitest, new Playwright cases (226 total).
- `start.ps1` / `start` (and so `openterm`) run `npm ci` before building when `package-lock.json` is newer than the last install, so a `git pull` that adds packages no longer breaks the build.

## Phase 17: MCP server, alert delivery, daily brief (2026-11-03)
- MCP server: `POST /mcp` (loopback only, Origin guard) and a stdio bridge `python -m openterm.mcp`; 17 read-only tools from the AI registry, each result labelled with source and age. No order tools (a test scans for them). `docs/MCP.md`.
- Alert delivery: price and news alerts can be sent by email (SMTP, TLS always verified), Telegram or a webhook (new key `ALERT_WEBHOOK_URL`). Everything off by default; `DLVR` panel with test sends and a delivery log (migration 15 `deliveries`).
- Daily brief: watchlist movers, alerts of the last 24 h, today's earnings and economic events, top headlines; every section names its source and age. Scheduled with apscheduler (off by default), `BRIEF` panel (`R` build, `S` build and send).
- Fixes the open SMTP TLS-verification item from the review sprint.
- Tests: 64 new pytest (1694 total), new vitest suites, 3 Playwright (223 total).

## GUI mode (2026-11-02)
- One app, two shells: a `mode` setting (`terminal` | `gui`) switched from the status bar, `Alt+G` or `SETTINGS MODE`. New users start in GUI mode; settings saved before GUI mode existed load as Terminal. Terminal mode is unchanged apart from the toggle.
- GUI shell (`frontend/src/gui/`): menu bar by category (`functions/categories.ts`), searchable function sidebar, symbol picker, per-panel toolbar that fires the panel's own keys (`gui/toolbars.ts`), `?` help drawer (`Alt+H`), "Switch to Terminal mode" banner, first-run welcome card and a 5-step tour (replay from the Settings menu or HELP).
- Panel polish for Q, WL, WEI/FX/CMDTY, N, GP, FA, PORT, BT: one `PanelNote` look for loading, empty, error and stale states, with a next-step hint on every empty state; clearer summary-line hierarchy; tabular digits.
- Tests: 37 new Playwright tests (220 total), new vitest suites for settings mode, categories, GUI search, toolbars and news hints. Bench adds an INFO line for GUI-mode cold start.

## Public release and docs (2026-11-02)
- Repo made public. README rewritten for beginners (tool install with winget/brew, three-command setup, first-five-minutes table, troubleshooting) and now leads with the measured speed budgets.
- New screenshots in `docs/screenshots/` (workspace, chart with indicators, backtest, fundamentals, rates and calendar) replace `docs/screenshot-phase3.png`.
- `scripts/setup` is the light install by default (about 330 MB); `-Dev` / `--dev` adds test and lint tools and Chromium. The `start` scripts use `uv run --no-dev`.

## Review sprint and terminal look (2026-10-19)
- Review sprint (13 agents, details in `docs/review/SUMMARY.md`): about 30 bugs fixed, each with a test (hub and WebSocket leaks, jobs runner races, redaction gaps, AI tool-path bypass, validation `$` vs `\Z`, load races in HIST / ECO / CRYP / MACRO / N / COMP, chart and drawing bugs, option and JGB parsers); speedups (`Cache.get_many` 527 -> 11.5 ms, `JobStore.recent` 1070 -> ~0.5 ms, GIP bucket 24 -> 5 ms, `doc_search` 171 -> 3.3 ms); two risky commits reverted (`docs/review/REVERTED.md`).
- Dev loop: `scripts/check.ps1` / `check.sh` (affected tests only), `gates.mjs` runs ruff + tsc first then the heavy suites in parallel with per-gate timing, CI split into 5 jobs, `scripts/new_function.py`, Playwright on 4 workers. Full gate 123 s (was 167 s, with 9 flaky e2e).
- Terminal look: yellow command field with a prompt and GO key, a key-hint row, ticker / name title bands, status bar dividers, amber grid headers with row and column rules, blue selection bar, dim chart grid (`components/dataColors.css`). No gradients, shadows, radii or web fonts; bench 37/37.
- `scripts/install-launcher.ps1`: type `openterm` in any terminal to start the app.

## Phase 19: charting, discovery, macro, crypto (complete 2026-10-18; UNLK not built; merged to main)
- Added to `GP`: 12 studies (`ATR STOCH ADX OBV CCI WILLR MFI KELT DONCH SUPERTREND PSAR ICHIMOKU`), rule-based pattern overlays (`PAT:CANDLE` 9 candlestick patterns, `PAT:SMC` swings, BOS / CHOCH, fair-value gaps, order blocks; `PAT:ICHI` = `ICHIMOKU`),
  drawings by keyboard (`T` trend ray, `H` horizontal, `B` fib; `P` anchor price, `Enter` places, `[` `]` select, `D` removes) saved per symbol on the server, `EVT` markers (E earnings = last four reported, D ex-dividend, S split),
  `VS A B C PANE` (each compare symbol in its own pane). The indicator picker uses keys 1-9 then letters. The crosshair readout no longer goes stale.
- Added `SEAS` (seasonality by month, weekday, day of month, ISO week), `GIP` (candles built from the live ticks this server has seen, buffer 20,000 ticks per symbol), `IMAP` (treemap heat map of the EQS universe: size = market cap, colour = % change).
- Added `SECF` (fuzzy security finder; ISIN / CUSIP / SEDOL / FIGI lookup via OpenFIGI), `ECST` (World Bank / DBnomics indicator chart), `WECO` (G20 table, each cell with its own data year), `CENB` (policy rates and decision dates of eight banks), FOMC decisions in `ECO`, exchange holidays (`HOL` / `EARLY`) on the market lights.
- Added `NRG` (crude, gas, refined products, retail fuel from FRED's keyless CSV; prices only) and `WETR` (demand-city degree-day basket, place forecast from Open-Meteo, NWS alerts when `SEC_USER_AGENT` is set), `PRED` (Polymarket and Kalshi odds, labelled MARKET-IMPLIED PROBABILITY, NOT A FORECAST).
- Added crypto depth: `CDEP` (order book, Binance with OKX fallback on HTTP 451), `FUND` (funding annualised from each venue's interval, perp and quarterly basis, 30-print history), `LIQ` (latest OKX liquidations), `STBL` (stablecoin supply by coin and chain), `DEFI` (yield pools over US$1M TVL, filtered server side). `UNLK` is NOT BUILT: DefiLlama emissions are paid.
- Added India zero-key data: NSE archive end-of-day bars as the last `history` fallback for `.NS` at `1d` (built from daily bhavcopy files, kept in SQLite, labelled with the file count), and AMFI mutual fund NAV rows in `SECF` (`M`). `config.yaml`'s history order now includes `nse_archive`.
- New routes: `GET/PUT /api/drawings/{symbol}`, `GET /api/world/events`, `GET /api/world/ticks/{symbol}`. New Nasdaq `earnings-surprise` source. Bench 36/36 with five new chart-maths budgets.

## Phase 16: AI layer (in progress)
- Added `AI`: a chat panel over an agent that calls 14 read-only tools in-process (quotes, history, profile, financials, filings, news, screener, research tables, options chain, rates, macro, portfolio, backtest, quant jobs).
  Every answer lists its tool calls (source, age, STALE / FAILED / EMPTY), cites them as [T1], and carries `AI · model · time · MODEL OUTPUT, NOT DATA`; no tool data = `UNGROUNDED`, figures no tool returned = `UNSOURCED NUMBERS`.
  Loop guard (3 failed or empty calls in a row, or the same call twice), context budget, daily spend cap. No order tools exist. No key = `KEY REQUIRED`. `SETTINGS AI` picks the model.
- Added `AI BT <idea>` (drafts a BT rule, validated by the engine parser, shown with its command, never run by the AI), `AI CHART` (the newest GP chart to a vision model), five finance playbooks the agent loads on demand
  (valuation, earnings, options, risk, macro) and a `strategy_check` tool. AI BT drafts rule strings only; `SignalEngine` code drafts are not built.
- Added `AI DOC`: ask questions about one SEC filing (`AI DOC FILING AAPL 10-Q`) or an uploaded TXT / CSV / HTML / DOCX / XLSX / PDF. Local parsing (new dependency: pure-Python `pypdf`), keyword search over chunks,
  chunk citations, the same UNGROUNDED / UNSOURCED checks. Documents stay in memory (last 5). No OCR.
- Added `SWARM` (five preset desks of analyst roles plus a chair, each role with its own tools, one retry, stored runs that replay with no model call), `THESIS` (notes per ticker with status,
  invalidation rule and linked runs) and `AI AUTO` (hypothesis, backtest, evidence report; the evidence line comes from the backtest runs the server saw). New migration 13 (`ai_runs`, `theses`).
- Added `AUDIT`: a hash-chained ledger (migration 14, `ai_ledger`) of AI chat, AI BT, AI DOC, SWARM, AI AUTO and BT runs with a manifest (prompt, tool registry and skill hashes, app version, model) and metadata (question and answer hashes,
  tool calls with argument hashes, cost, grounding verdict). No prompt or answer text is stored. The panel verifies the chain and names the first broken entry.
- Recorded with the real OpenRouter key: one plain stream and a tool-call round (the pending Phase 11 recording is done).

## Phase 15: risk, quant library, alphas, Kite
- Added `RISK` (VaR / ES by history, normal and EVT, beta, drawdown, contributions, stress replays of 2008, 2020 and 2022 with COVERAGE, Kupiec / Christoffersen / Basel backtest),
  `PORT OPT` (EQVOL, RP, MV, MAXDIV, HRP, TURN preview; `A` saves `<NAME>.OPT`, never edits the original), `PORT ATTR` (Brinson-Fachler plus TWR / MWR / Dietz / XIRR from a stored valuation table),
  `FACT` (Fama-French 5 + momentum, keyless Ken French data), `QL` (GARCH, OU, cointegration, copula, microstructure, event study, deflated Sharpe), `ALPHA` (29-factor zoo scan: IC, IR, decay,
  alive / reversed / dead, lookahead sentinel test) and `CORR REGIME` (edge density, fused / diffuse episodes).
- The math is the new worker-only `quantlib` package ported from Vibe-Trading (MIT, `THIRD_PARTY.md`); every function runs as a job through `POST /api/quant/{fn}`. History accepts a `20Y` range of daily bars.
- Added `KITE` (Zerodha Kite Connect), READ-ONLY: daily `KITE LOGIN`, status, Indian bars, NFO / MCX chains with OI (`OMON NIFTY.NFO R= Q=`), ticker decoder. Inert without your own key; no order surface exists.
  Its fixtures are doc-shaped, NOT recordings.
- `ALPHA`: `Enter` on a factor shows its formula line (the ported module's docstring, inputs, warm-up). Bench 29 of 29. Checked in the real app: fixture smoke run of every Phase 15 function, and live keyless `FACT AAPL`, `RISK` and `ALPHA TOP100`.

## Phase 14: options, rates, futures
- Added `OMON` (chain with Greeks, OI, volume), `PCR`, `OV` (Black-Scholes, binomial, Heston, barrier, IV solver) and `OSA` (multi-leg payoff, scenario
  grid, Greeks by leg), `OVDV` / `SKEW` (implied-vol surface, quadratic smile never extrapolated), `HIVG` (realised vs implied; IV30 is built from LOCAL
  SNAPSHOTS, so history starts the day you first open it). Crypto options come from Deribit. Yahoo options are keyless; Tradier (`TRADIER_TOKEN`) is an optional fallback.
- Added `RATES` upgrade (EUR, GBP, CAD, JPY curves, Nelson-Siegel fit, FRED OAS credit spreads, Treasury auctions), `CT`, `WIRP`, `COT`, `FXFA`
  (labelled a CIP estimate), `YAS`, `SWPM`, `CDSW`. A missing input makes a model NOT RUNNABLE and lists the fields; nothing defaults silently.
- Quant library (`openterm/quant/`) ported from Vibe-Trading (MIT, `THIRD_PARTY.md`) and cross-checked against Vibe's own numbers. `BT` can run
  options structures from `OSA`, labelled MODEL-PRICED OPTIONS (BLACK-SCHOLES ON HISTORICAL VOL), NOT MARKET QUOTES. Migration 12 adds `iv_snapshots`.

## Phase 13: equity research gaps
- Added `EE` / `EEO` (estimates, revisions, EPS surprises), `ANR` (ratings, targets, rating changes), `MGMT` (officers, governance, proxies),
  `DVD` / `SPLT` / `CACS`, `IPO`, `SI` (short interest and FINRA short volume), `EVTS` (8-K items decoded), `ETF`, `MEMB` (constituents via the
  proxy ETF's N-PORT), `MGR` (13F, quarter over quarter) and `CN` (company news from every source, keyword-scored, NOT A MODEL).
  All work with zero keys (Yahoo `quoteSummary`, Nasdaq, FINRA, SEC); a key unlocks more.
- Added `DCF` / `WACC` / `RV` on the valuation engine ported from Vibe-Trading (MIT): a missing input makes the model NOT RUNNABLE and lists it; opinions
  (ERP, terminal growth, exit multiple) must be typed (`ERP=5.5 G=2.5 EXITX=14`).
- Added the keyed Finnhub and Alpaca sources (set in `APIKEYS`): their headlines join `N` and `CN`, Finnhub backs `ANR` / `EEO` when Yahoo is down, and
  Alpaca keys turn on real-time US last trades (IEX only), labelled `RT IEX`. Without keys nothing changes.
- Added `ALRT NEWS WORD [SYM]`: fires when a newer headline contains the word (checked on each news refresh, every 2 minutes while the app is open).

## Phase 12: backtester (Phase 11, keys and jobs, is on the same branch)
- Added `BT`: rule syntax (`BT AAPL SMA20>SMA50 1D 5Y`), Python strategies (`BT EDIT`, `@name`), saved rules, results with chart, metrics,
  trades and code views, every result labelled HISTORICAL SIMULATION, NOT A FORECAST with its sources, fees and slippage.
- Engines ported from Vibe-Trading (MIT, `THIRD_PARTY.md`): US, UK, Hong Kong, Canada, India, crypto perpetuals with funding, forex,
  global futures, composite baskets. China A, China futures, Korea, Vietnam and Brazil are not built.
- Added `BT MC` / `BT WF` (Monte Carlo trade shuffle, bootstrap Sharpe interval, walk-forward), `BT RUNS` (compare), `BT EXPORT` (CSV, Pine).
- Added `IMPORT` (your own daily bars, labelled LOCAL DATA) and the keyless `binance_klines` source (spot and USD-M candles with funding).
- Added `scripts/gates.mjs` (the five test gates in parallel) and faster test suites.

## After Phase 10: fixes and browser start
- Added `scripts/start.ps1` / `scripts/start`: build the frontend if stale, serve it from the backend on :8000, open the browser.
- Added `docs/COMMANDS.md`, a list of commands to try.
- Fixed: the panel tab named the last ticker on functions that do not use one (FRED, PORT, EQS, SETTINGS ...).
- Fixed: charts of series without volume (FRED) drew a flat line along the bottom.

## Phase 10: settings and packaging
- Added `SETTINGS` and `THEME`: themes (amber, green, white, light), number format, header clocks, chart defaults, poll intervals.
- Added opt-in vim mode for the command line and vim list keys (`g`, `G`, `Ctrl+D`, `Ctrl+U`).
- Added keybinding overrides with conflict and browser-reserved checks.
- Added `/api/settings` (validated, versioned, stored in SQLite `kv`).
- Added `OPENTERM_STATIC_DIR` static serving, `Dockerfile`, `docker-compose.yml`, `.dockerignore`.
- Added the Tauri scaffold in `desktop/` and `docs/DESKTOP.md`.

## Phase 9: research
- Added `EQS`, `CORR`, `COMP`, `HIST` and CSV export.

## Phase 8: portfolio and alerts
- Added `PORT` (CSV import/export) and `ALRT`.

## Phase 7: macro and calendars
- Added `MACRO`, `FRED`, `ECO`, `RATES`, `ERN`.

## Phase 6: filings and fundamentals
- Added `FA`, `FIL` / `SEC`, `HDS`, `OWN`.

## Phase 5: boards and lists
- Added `WL`, `N`, `MOV`, `CRYP`, `WEI`, `FX`, `FXC`, `CMDTY`; pytest-xdist; parallel Playwright.

## Phase 4: workspace
- Added named layouts and SQLite persistence for layouts and command history.

## Phase 3: first functions
- Added live streaming, `Q`, `QR`, `DES`, `GP`, canvas grid.

## Phase 2: data core
- Added Yahoo and Nasdaq adapters, router with fallback, SWR cache, `SOURCES`, `LOG`, fixture mode.

## Phase 1: scaffold
- Added shell UI, tiling workspace, command parser, autocomplete, keybindings, `PERF`, bench script, CI.
