# OpenTerm design system

How the screen should look and behave. Read this before changing anything visible. Three people open every screen: the
user, the developer and the agent that edits it next; a change has to serve all three.

## Principles
- **Speed over looks.** No shadows, gradients, transitions or web fonts (bundled font presets excepted, loaded only when chosen). Corners are 3 px at most, and only in Terminal mode. GUI mode has its own limits (see its section).
- **Colour carries meaning, never decoration.** See the roles below; do not reuse a colour for another job.
- **Never fake data.** A failure says `STALE`, `ERR` or `PROVIDER DOWN` with the source and its age. Test data is labelled.
- **Simple first (Terminal mode).** Every panel says what it is in plain words, every button says what it does, and a code always sits next to a plain description. Remove any text or button that only explains the layout or repeats another control.
- **Long lists are grouped.** More than about 8 items gets plain-word sections or a second level (menus open a side flyout); no single list should need scrolling to understand.
- **Keyboard first.** Every action works from the keyboard; the mouse is optional.

## Three modes
- **Keyboard only mode:** command line, tiled panels, dense 12 px text and 16 px rows, red menu band on each panel.
- **Terminal mode**: the same app with a menu bar, sidebar, panel toolbars and plain labels. Every GUI rule is scoped to `:root:not([data-shell="keyboard"])` in `frontend/src/gui/gui.css`, so Keyboard only mode never changes by accident.
- **GUI mode** (`frontend/src/studio/`, default for new users): one chart with toolbars, and a drawer beside it for every other screen. The drawer never covers the chart. It is arranged like a
  charting app but has a look of its own, see "GUI mode look" below. Every tab, screen header, search row and app row shows its
  function code (`.st-code`). A button in the right rail has its word under its icon. A button with only an icon needs a `title`, which `studio/Tips.tsx` shows as
  the tooltip (`"Undo (Ctrl+Z)"` becomes a name and a key). Section titles are in sentence case. An empty panel says what it is for and has a button that fills it. Icons are our own drawings (`studio/icons.tsx`). The frame has speed budgets in `scripts/bench.mjs`.

## GUI mode look
All of it is in `frontend/src/studio/studio.css` (and `prefs/prefs.css` for Settings and Help). The tokens are at the top of the file.
- **A frame and wells.** The tabs, the toolbars, the right rail and the bottom bar are one grey ground (`--st-frame`) without lines between them. The chart, the lists and the screens are darker wells (`--bg`) in it, 6 px apart, with four round corners. The figures are the brightest thing on the screen.
- **Chosen = raised, not coloured.** Bright text on a lighter grey: `--st-raise` on the frame, `--st-pill` in a well. A second level of tabs (`.st-sub`) is words only, so two rows of pills never stand on each other.
- **Amber has three jobs:** function codes, the icon of the open item in the rail and in the settings list, and the ONE main button of a place (`--st-inv`). A button that every row of a list repeats is grey.
- **A button is a ground without a line (`--st-fill`). A line (`--st-edge`) means a field you type in (`--st-field`).** A card is a lighter ground (`--st-card`), also without a line.
- **Size says what matters:** the price is 32 px, the name of a screen 20 to 22 px, text 13 px, notes 11 to 12 px. Large text has tighter letters (-0.02em to -0.03em). Titles are 600, not bolder.
- **Left edges line up.** The room inside a tab or a button hangs out to the left, so its first letter stands under the title.
- Corners are 6, 8 or 10 px. One soft shadow (`--st-shadow`) under what floats. No gradient, blur, transition or animation: a button answers in the frame in which it is pressed. `css.test.ts` checks these and the contrast of the text.

## Colour roles (Terminal mode, default amber theme)
| Token | Value | Use it for |
|---|---|---|
| `--bg` | `#000000` | the ground |
| `--fg` | `#ffa028` | labels, function codes, the brand |
| `--val` | `#ffffff` | data values and body text |
| `--fg-dim` | `#a8a8a8` | secondary text, descriptions |
| `--up` / `--down` | green / `#ff3b52` | price moved up / down. Nothing else |
| `--err` | `#ff3b52` | errors only |
| `--accent` | `#4aa3ff` | links, and codes you can open |
| `--sel` | `#0052b4` | the active choice: a view chip, a chart range |
| `--row-sel` | `#143e64` | the selected row in tables, menus and suggestions. Text keeps its own colour on it |
| `--menu` / `--menu-fg` | `#7e001e` / white | the function band (panel toolbar) |
| `--field` / `--field-fg` | amber / black | anything you type into or pick from (inputs, dropdowns) |
| `--go` / `--go-fg` | green / black | the run key (GO) |
| `--bar` / `--bar-hi` / `--line` | `#1a1a1a` / `#2b2b2b` / `#333333` | window bars, the focused bar, rules, tile header strips |
| `--chrome-bg` / `--chrome-fg` / `--chrome-line` | `#e6e6e6` / `#1a1a1a` / `#bdbdbd` | Terminal mode only: the light-grey tab strip above the dark workspace |
| `--warn` | yellow | the `?` help button on every panel header |

Themes (`THEME AMBER|GREEN|WHITE|LIGHT`) redefine every token; a new token must get a value in every theme.

## Type and spacing
One monospace family from `--font` (never hard-code a family). Terminal and GUI mode: 13 px text, 20 px rows (`--fs`, `--row`). Keyboard only:
12 px and 16 px. Canvas grids and charts read these variables, so change them in CSS, not in code.

## Screen anatomy (Terminal mode, top to bottom)
1. Tab strip (optional): light-grey chrome, one tab per panel (code, then the ticker or a short name). The active tab is dark and joins the command bar.
2. Command bar: brand, command line (takes companies, codes and plain-English questions), GO, HELP, market clocks.
3. Sidebar, with the Sidebar and Tabs/Tiles buttons on top. When it is hidden, a menu bar takes its place: categories; each dropdown shows plain-word groups that open a side flyout of `CODE  description` rows.
4. Panel title bar: `1  AAPL | GP · Price chart` (number, security, code, plain title), then Related functions, OPTIONS and the one `?`.
5. Function band: the panel's buttons on the dark red band, each prefixed with its key (`A) Add`); CSV, refresh and close on the right.
   Directly under it (no gap), only when the panel has settings: the control row with the orange fields (dropdowns, the ask box) and checkboxes for on/off toggles (GP `Log`).
6. Quote strip (panels about one security): ticker, name, price, change, open, high, low, volume, source and time.
7. The panel body: view chips (`components/TabRow.tsx`, number key or click), the table, then the notes (`components/Notes.tsx`).

## Tables, chips, notes
- A table has a grey header band with light labels, thin column rules and no row rules. Labels are amber, values white, links blue.
- A table wider than its panel scrolls sideways (Shift + Left/Right, Shift + wheel, or a trackpad swipe). The first column and the row numbers stay in place.
- Spare width goes to columns whose text is cut, never evenly to all.
- A plus sign means a change. A level (a volatility, a weight, a probability) has none (`isLevel` in `research/tablePayload.ts`).
- Notes print once each. Terminal and GUI mode show two and folds the rest behind `N more notes`.
- A failed or empty panel shows one boxed note with the reason and a button for the next step, and no empty table under it.
- A stale answer is asked again by `useStaleFollowUp` (`functions/panelRefresh.ts`). `useEnvelope` and `EnvStatus` already call it.

## Adding something visible
- A new function needs a category and subgroup (`functions/categories.ts`) and, if it has buttons, an entry in `gui/toolbars.ts` that presses the panel's own keys.
- A new component of one mode loads lazily so the startup bundle does not grow.
- Look at it in all three modes at 1280 and 1440 px wide before calling it done.
- One text box per screen: the command line. Do not add a second search or symbol box; a bare ticker typed there keeps the panel's current function.
  Two deliberate exceptions (owner decision 2026-11-10): the `ORD` order ticket (typing the symbol again is the live-order
  safety confirm) and the `JRNL` import box (a pasted CSV cannot go through the command line). Do not add others.
- The function band stays one row. Full width at 1280 px every button shows (5 px side padding, short plain labels: `Price alert`, not `Alert at price`). A narrower panel compacts the band before it would wrap: first the CSV / Refresh / Max / Close buttons go (the title bar's OPTIONS menu has them), then GP's range buttons become one dropdown (`gui/PanelToolbar.tsx`, `data-fit` = the level).
- Flyouts flip to the left when they would run off the right edge of the screen.
- An empty-state note in Terminal and GUI mode shows only its first sentence when a hint or button already says the rest (`NO WATCHLISTS.`).
