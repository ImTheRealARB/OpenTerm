/**
 * Canvas data grid. Virtualized (only visible rows are drawn), fixed character-width columns
 * (no text measuring in hot paths), imperative partial repaints for ticks. No DOM per cell.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { displayVersion, settingsStore } from "../settings/runtime";
import { registerPanelKeys } from "../keys/panelKeys";
import { buildNumbering, gutterChars, rowNumbersEffective } from "../keys/rowJump";
import { FUNCTIONS } from "../functions/registry";
import { usePanelId } from "../state/panelContext";
import { currentView, workspace } from "../state/workspace";
import type { TipCtx } from "../gui/gridTips";
import { bitClear, bitGrow, bitHas, bitSet } from "../state/bitset";
import { wheelTop } from "../state/gridScroll";
import { charWidth, fillColumns, fitHeadings, growColumns, tightenColumns } from "./gridWidths";
import { drawBars } from "./gridBars";
import { bandWords, cellWords } from "./plainCell";
import { plainHeading } from "./plainHeading";
import { symbolLinks } from "./symbolLinks";
import "./dataColors.css";

/** `val` is the data-value colour (white on the dark themes); uncoloured right-aligned cells use it. */
export type CellColor = "fg" | "dim" | "up" | "down" | "warn" | "err" | "acc" | "val";

export interface Column<R> {
  title: string;
  /** Width in characters. */
  width: number;
  align?: "left" | "right";
  text: (row: R) => string;
  color?: (row: R) => CellColor;
  /** Returns a colour when this cell changed in `frame` (one-frame tick highlight). */
  flash?: (row: R, frame: number) => CellColor | null;
  /**
   * Draw this cell yourself on the canvas instead of text (sparkline, change bar). `x`,`y`,`w`,`h` are the cell box in CSS px
   * (`w` includes the column padding); `colors` are the theme's CSS-token colours. Called per visible row on every repaint, so
   * keep it allocation-free. Use only fillRect / one stroked path with the default line width, and never leave other state set.
   */
  draw?: (ctx: CanvasRenderingContext2D, row: R, x: number, y: number, w: number, h: number, colors: Record<CellColor, string>) => void;
  /** The symbol this cell names. In GUI mode its text is then a link: a click opens the company, a right click its menu. Undefined = plain text. */
  link?: (row: R) => string | undefined;
  /** Helper column (graphic, status flag): left out of the screen-reader summary (`.sr`) and of CSV export. */
  aux?: boolean;
}

export interface GridHandle {
  redraw(): void;
  /**
   * Repaint the rows whose bit is set in `dirty` (a bitset, one bit per row position) that are on screen, then clear `dirty`.
   * `frame` enables the one-frame highlight for cells that changed in it.
   */
  redrawDirty(dirty: Uint32Array, frame: number): void;
  move(delta: number): void;
  moveTo(index: number): void;
  page(dir: 1 | -1): void;
  selected(): number;
}

interface Props<R> {
  columns: Column<R>[];
  rows: R[];
  initialSelected?: number;
  onSelect?: (index: number) => void;
  /** Rows drawn as a full-width section band (e.g. board section headers). */
  band?: (row: R) => boolean;
  /** A click on a column title (the GUI shell's screener sorts with it). Left out: titles do nothing. */
  onHeader?: (title: string) => void;
  /** The column the rows are sorted by: its title gets an arrow. */
  sorted?: { title: string; dir: 1 | -1 };
  /** A double click on a row, the mouse's way to press Enter on it. */
  onOpen?: (index: number) => void;
}

/** Keyboard only row height; the other modes raise it through the CSS variable `--row` (read into the theme, see `rowH`). */
const DEFAULT_ROW_H = 16;
const PAD = 6;
/** Shared empty numbering (gutter off): no allocation per grid. */
const NO_NUMBERS = new Int32Array(0);

interface Theme {
  bg: string;
  sel: string;
  /** Secondary text on the selected row (`dim` is too dark on the blue bar). */
  selDim: string;
  line: string;
  bar: string;
  hdr: string;
  hdrBg: string;
  rowRule: string;
  colRule: string;
  font: string;
  /** Row height in CSS px, from `--row` (Keyboard only 16, GUI 20). */
  rowH: number;
  /** Room left and right of a cell's text, from `--grid-pad`. */
  pad: number;
  /** Spare width per character, from `--grid-cw` (see `charWidth` in gridWidths.ts). */
  cwx: number;
  /** Ground of a section title, and of the row under the mouse ("" = it does not change). */
  bandBg: string;
  /** GUI mode: bars made of letters ("####", "███") are drawn as bars. */
  bars: boolean;
  hover: string;
  /** Colour of a name that opens its company (GUI mode). */
  link: string;
  /** Scroll bars: how thick, how far from the edge, and their colour. GUI mode has rounded ones in a quiet grey. */
  scroll: { size: number; gap: number; color: string };
  colors: Record<CellColor, string>;
}

function readTheme(el: Element): Theme {
  const cs = getComputedStyle(el);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return {
    bg: v("--bg"),
    sel: v("--grid-sel") || v("--sel"),
    selDim: v("--hdr") || v("--fg"),
    line: v("--line"),
    bar: v("--bar") || v("--sel"),
    hdr: v("--grid-hdr-fg") || v("--hdr") || v("--fg-dim"),
    hdrBg: v("--grid-hdr-bg") || v("--bar") || v("--sel"),
    rowRule: v("--grid-row-rule") || v("--line"),
    colRule: v("--grid-col-rule") || v("--line"),
    font: `${v("--fs") || "12px"} ${v("--font")}`,
    rowH: parseFloat(v("--row")) || DEFAULT_ROW_H,
    pad: parseFloat(v("--grid-pad")) || PAD,
    cwx: parseFloat(v("--grid-cw")) || 1,
    bars: v("--grid-band-bg") !== "",
    bandBg: v("--grid-band-bg") || v("--grid-hdr-bg") || v("--bar") || v("--sel"),
    hover: v("--grid-hover"),
    link: v("--accent"),
    scroll: v("--grid-thumb") ? { size: 6, gap: 2, color: v("--grid-thumb") } : { size: 3, gap: 0, color: v("--fg-dim") },
    colors: { fg: v("--fg"), dim: v("--fg-dim"), up: v("--up"), down: v("--down"), warn: v("--warn"), err: v("--err"), acc: v("--grid-link") || v("--accent"), val: v("--val") || v("--fg") },
  };
}

function clip(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, Math.max(0, n - 1)) + "…";
}

function GridInner<R>({ columns, rows, initialSelected = 0, onSelect, band, onHeader, sorted, onOpen }: Props<R>, ref: React.Ref<GridHandle>) {
  const panelId = usePanelId();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const sr = useRef<HTMLDivElement>(null);
  const st = useRef({ top: 0, sel: initialSelected, w: 0, h: 0, cw: 7, theme: null as Theme | null, ctx: null as CanvasRenderingContext2D | null, xs: [] as number[], cols: columns, natural: [] as number[], left: 0, maxLeft: 0, rn: false, nums: NO_NUMBERS as Int32Array, gutter: 0 });
  // Current row height. A function, not a constant: the theme (and so the height) is re-read when the display settings change.
  const ROW_H_NOW = () => st.current.theme?.rowH ?? DEFAULT_ROW_H;
  const pad = () => st.current.theme?.pad ?? PAD;
  /** Right-aligned text ends at `x`. Asked of the canvas, not counted in characters: letters may differ in width. */
  const textRight = (ctx: CanvasRenderingContext2D, t: string, x: number, y: number) => {
    ctx.textAlign = "right";
    ctx.fillText(t, x, y);
    ctx.textAlign = "left";
  };
  const data = useRef({ columns, rows, band });
  data.current = { columns, rows, band };
  // The mount-once effect below keeps the first render's moveTo alive, so a changed onSelect prop must be read through a ref.
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const extra = useRef({ onHeader, sorted, onOpen });
  extra.current = { onHeader, sorted, onOpen };

  // Rows currently painted with the one-frame highlight, as a bitset (`bits`); `end` = 1 + highest row that may be set.
  const flash = useRef({ bits: new Uint32Array(0) as Uint32Array, end: 0, scheduled: false });
  /** The place on screen (not the row number, so it stays right while scrolling) under the mouse; -1 = none. */
  const hover = useRef(-1);
  const setHover = (vis: number) => {
    const was = hover.current;
    if (vis === was || !st.current.theme?.hover) return;
    hover.current = vis;
    for (const at of [was, vis]) if (at >= 0) drawRow(st.current.top + at, -1); // two rows, not the table
    drawScrollbar();
  };
  /** The cell whose link the mouse is on: its text is underlined. */
  const linked = useRef({ row: -1, col: -1 });
  /** Prebuilt once (no closure per frame): repaints every highlighted row plain and clears the bitset. */
  const unflash = useRef<() => void>(() => undefined);
  unflash.current = () => {
    const fl = flash.current;
    fl.scheduled = false;
    for (let i = 0; i < fl.end; i++) {
      if (!bitHas(fl.bits, i)) continue;
      bitClear(fl.bits, i);
      drawRow(i, -1);
    }
    fl.end = 0;
  };

  /** Room the scroll bars take at the right and bottom edge. */
  const barRoom = () => { const b = st.current.theme?.scroll; return b ? b.size + b.gap : 3; };
  // In GUI mode the sideways bar has a strip of its own, so it never lies on the last row. The thin one of the other modes may.
  const visibleCount = () => Math.max(1, Math.floor((st.current.h - ROW_H_NOW() - (st.current.maxLeft > 0 && st.current.theme?.scroll.gap ? barRoom() : 0)) / ROW_H_NOW()));

  const layout = () => {
    const s = st.current;
    // Row-number gutter: only for functions that declare `rowNumbers` in the registry (not GP, not MOV: their digits are keys), and only
    // when the setting says so (auto = Keyboard only on, GUI off). Numbers are rebuilt here (rows changed), never per paint.
    const view = workspace.get().panels[panelId];
    const fn = view ? currentView(view).fn : undefined;
    const set = settingsStore.get();
    s.rn = !!fn && !!FUNCTIONS.get(fn)?.rowNumbers && rowNumbersEffective(set.rowNumbers, set.shell);
    const { rows: rs, band: isBand } = data.current;
    s.nums = s.rn ? buildNumbering(rs.length, (i) => !!isBand && rs[i] !== undefined && isBand(rs[i])) : NO_NUMBERS;
    const gc = s.rn ? gutterChars(s.nums) : 0;
    s.gutter = gc ? gc * s.cw + pad() * 2 : 0;
    box.current?.setAttribute("data-gutter", String(gc)); // characters the row-number gutter uses (0 = off): canvas is invisible to the DOM, so tests read this
    // Free room on the right goes to the columns whose text is cut (see gridWidths.ts), less the scroll bar.
    const base = s.theme?.bars ? fitHeadings(data.current.columns) : data.current.columns;
    const room = (cols: Column<R>[]) => (s.w - barRoom() - cols.reduce((w, c) => w + c.width * s.cw + pad() * 2, s.gutter)) / s.cw;
    s.cols = growColumns(base, rs, room(base), isBand);
    // GUI mode: a table that is nearly too wide is made to fit, and what is left over makes every column wider.
    if (s.theme?.bars) s.cols = room(s.cols) < 0 ? tightenColumns(s.cols, rs, -room(s.cols), isBand) : fillColumns(s.cols, room(s.cols));
    let x = s.gutter;
    s.natural = s.cols.map((c) => {
      const at = x;
      x += c.width * s.cw + pad() * 2;
      return at;
    });
    // Wider than the panel: the table scrolls sideways (see scrollX).
    s.maxLeft = Math.max(0, Math.ceil(x + barRoom() - s.w));
    placeColumns();
  };

  /** Column positions for the current sideways scroll. The first column (the row's name) and the row numbers never move. */
  const placeColumns = () => {
    const s = st.current;
    s.left = Math.max(0, Math.min(s.left, s.maxLeft));
    s.xs = s.natural.map((at, c) => (c === 0 ? at : at - s.left));
  };

  const drawRow = (i: number, frame: number) => {
    const s = st.current;
    const ctx = s.ctx;
    const th = s.theme;
    if (!ctx || !th) return;
    const vis = i - s.top;
    if (vis < 0 || vis >= visibleCount()) return;
    const y = ROW_H_NOW() + vis * ROW_H_NOW();
    const { rows: rs, band: isBand } = data.current;
    const cols = s.cols;
    const row = rs[i];
    const banded = row !== undefined && !!isBand?.(row);
    ctx.fillStyle = i === s.sel ? th.sel : banded ? th.bandBg : vis === hover.current && th.hover ? th.hover : th.bg;
    ctx.fillRect(0, y, s.w, ROW_H_NOW());
    if (row === undefined) return;
    if (i !== s.sel && !banded) {
      // Thin gray rules: under the row and between columns (no per-cell allocation, plain rects).
      ctx.fillStyle = th.rowRule;
      ctx.fillRect(0, y + ROW_H_NOW() - 1, s.w, 1);
      ctx.fillStyle = th.colRule;
      for (let c = 1; c < cols.length; c++) ctx.fillRect(s.xs[c] - 1, y, 1, ROW_H_NOW());
    }
    if (banded) {
      // A section band ("Economic and official data") is one title across the whole row: draw the first column's text
      // clipped to the row width, not to the first column (which cut it to "Economic a…"). Band users put text in column 0 only.
      ctx.fillStyle = th.colors.val;
      const title = cols[0]?.text(row) ?? "";
      ctx.fillText(clip(th.bars ? bandWords(title) : title, Math.max(1, Math.floor((s.w - pad() * 2) / s.cw))), (s.xs[0] ?? 0) + pad(), y + ROW_H_NOW() / 2 + 1);
      return;
    }
    // Right to left, so the first column is painted last: when the table is scrolled sideways it covers what slid under it.
    for (let c = cols.length - 1; c >= 0; c--) {
      if (c === 0 && s.left > 0) {
        ctx.fillStyle = i === s.sel ? th.sel : vis === hover.current && th.hover ? th.hover : th.bg;
        ctx.fillRect(0, y, s.xs[0] + cols[0].width * s.cw + pad() * 2, ROW_H_NOW());
      }
      drawCell(ctx, th, row, i, c, y, frame);
    }
    if (s.gutter > 0) {
      // Row number "12)" right-aligned in the gutter; header rows (number 0) get none and do not use one up.
      const n = s.nums[i];
      if (n > 0) {
        const t = `${n})`;
        ctx.fillStyle = th.colors.dim;
        textRight(ctx, t, s.gutter - pad(), y + ROW_H_NOW() / 2 + 1);
      }
    }
  };

  /** One cell: its own drawing (sparkline, bar) or its text, with the one-frame tick highlight behind it. */
  const drawCell = (ctx: CanvasRenderingContext2D, th: Theme, row: R, i: number, c: number, y: number, frame: number) => {
    const s = st.current;
    const col = s.cols[c];
    const x = s.xs[c];
    const cwPx = col.width * s.cw + pad() * 2;
    if (x > s.w || x + cwPx < 0) return; // scrolled out of the panel
    if (col.draw) {
      col.draw(ctx, row, x, y, cwPx, ROW_H_NOW(), th.colors);
      return;
    }
    const hl = frame >= 0 && col.flash ? col.flash(row, frame) : null;
    if (hl) {
      ctx.fillStyle = th.colors[hl];
      ctx.fillRect(x + 1, y + 1, cwPx - 2, ROW_H_NOW() - 2);
    }
    const text = clip(th.bars ? cellWords(col.title, col.text(row)) : col.text(row), col.width);
    const color = col.color?.(row) ?? (col.align === "right" ? "val" : "fg");
    // The first name of a row is in the colour of a link; a second one (the long name beside the ticker) stays quiet.
    const link = col.link && symbolLinks.get() ? col.link(row) : undefined;
    const blue = !!link && !hl && color !== "err" && c === s.cols.findIndex((k) => k.link);
    // On the selected row the blue and grey text would sink into the blue bar: blue turns white, grey turns light grey.
    ctx.fillStyle = blue ? th.link : hl ? th.bg : i === s.sel && color === "acc" ? th.colors.val : i === s.sel && color === "dim" ? th.selDim : th.colors[color];
    // GUI mode draws every bar made of letters as a real bar. The other modes do it for "███" only: set as text, the blocks of all rows run together into one slab.
    if ((th.bars || text.charCodeAt(0) === 0x2588) && drawBars(ctx, text, x + pad(), y + ROW_H_NOW() / 2, cwPx - pad() * 2, col.align === "right", col.width)) return;
    if (col.align === "right") textRight(ctx, text, x + cwPx - pad(), y + ROW_H_NOW() / 2 + 1);
    else if (link && linked.current.row === i && linked.current.col === c) {
      ctx.fillText(text, x + pad(), y + ROW_H_NOW() / 2 + 1, cwPx - pad());
      ctx.fillRect(x + pad(), Math.round(y + ROW_H_NOW() / 2 + 8), Math.min(ctx.measureText(text).width, cwPx - pad()), 1);
    } else ctx.fillText(text, x + pad(), y + ROW_H_NOW() / 2 + 1, cwPx - pad()); // the last value: wide capitals are pressed together before they touch the next column
  };

  /** Canvas is invisible to screen readers: mirror the selected row as text (on selection change only). */
  const describe = () => {
    const el = sr.current;
    const row = data.current.rows[st.current.sel];
    if (!el) return;
    const text = row === undefined ? "" : data.current.columns.filter((c) => !c.aux).map((c) => `${c.title} ${c.text(row)}`.trim()).join(" · ");
    if (el.textContent !== text) el.textContent = text; // identical text would still re-announce in the live region
  };

  /** Where the two bars stand now: start and length of the thumb along its edge, null when everything fits. */
  const thumbs = () => {
    const s = st.current;
    const n = data.current.rows.length;
    const vc = visibleCount();
    const track = s.h - ROW_H_NOW() - (s.maxLeft > 0 && s.theme?.scroll.gap ? barRoom() : 0);
    const min = s.theme?.scroll.gap ? 28 : 8; // long enough to take hold of with the mouse
    const tall = Math.max(min, (vc / n) * track);
    const wide = Math.max(min, 24, (s.w / (s.w + s.maxLeft)) * s.w);
    return {
      v: n > vc ? { at: ROW_H_NOW() + (s.top / (n - vc)) * (track - tall), size: tall, free: track - tall } : null,
      h: s.maxLeft > 0 ? { at: (s.left / s.maxLeft) * (s.w - wide), size: wide, free: s.w - wide } : null,
    };
  };

  const drawScrollbar = () => {
    const s = st.current;
    const ctx = s.ctx;
    if (!ctx || !s.theme) return;
    const { size, gap, color } = s.theme.scroll;
    const { v, h } = thumbs();
    const thumb = (x: number, y: number, w: number, t: number) => {
      ctx.fillStyle = color;
      if (!gap) return ctx.fillRect(x, y, w, t);
      ctx.beginPath();
      ctx.roundRect(x, y, w, t, size / 2);
      ctx.fill();
    };
    if (h) {
      // The sideways bar along the bottom edge: also the sign that there are more columns to the right.
      ctx.fillStyle = s.theme.bg;
      ctx.fillRect(0, s.h - size - gap, s.w, size + gap);
      thumb(h.at, s.h - size - (gap ? 1 : 0), h.size, size);
    }
    if (!v) return;
    ctx.fillStyle = s.theme.bg;
    ctx.fillRect(s.w - size - gap, ROW_H_NOW(), size + gap, s.h - ROW_H_NOW() - (h && gap ? size + gap : 0));
    thumb(s.w - size - (gap ? 1 : 0), v.at, size, v.size);
  };

  const redraw = () => {
    const s = st.current;
    const ctx = s.ctx;
    const th = s.theme;
    if (!ctx || !th) return;
    ctx.fillStyle = th.bg;
    ctx.fillRect(0, 0, s.w, s.h);
    const cols = s.cols;
    if (!cols.length) return; // no table yet (still loading, or it failed): an empty header band would only look broken
    ctx.fillStyle = th.hdrBg;
    ctx.fillRect(0, 0, s.w, ROW_H_NOW() - 1);
    ctx.fillStyle = th.hdr;
    const name = settingsStore.get().shell === "gui" ? plainHeading : (t: string) => t;
    for (let c = cols.length - 1; c >= 0; c--) {
      const col = cols[c];
      if (c === 0 && s.left > 0) {
        // Same order as the rows: the fixed first column goes on top of the titles that slid under it.
        ctx.fillStyle = th.hdrBg;
        ctx.fillRect(0, 0, s.xs[0] + col.width * s.cw + pad() * 2, ROW_H_NOW() - 1);
        ctx.fillStyle = th.hdr;
      }
      const by = extra.current.sorted;
      const t = by?.title === col.title ? clip(name(col.title), col.width - 1) + (by.dir > 0 ? "↑" : "↓") : clip(name(col.title), col.width);
      if (col.align === "right") textRight(ctx, t, s.xs[c] + pad() + col.width * s.cw, ROW_H_NOW() / 2 + 1);
      else ctx.fillText(t, s.xs[c] + pad(), ROW_H_NOW() / 2 + 1, col.width * s.cw + pad());
    }
    ctx.fillStyle = th.line;
    ctx.fillRect(0, ROW_H_NOW() - 1, s.w, 1);
    const end = Math.min(data.current.rows.length, s.top + visibleCount());
    for (let i = s.top; i < end; i++) drawRow(i, -1);
    drawScrollbar();
  };

  /** Scrolls sideways by `dx` px (wheel or Shift + arrows). False when nothing moved: the table fits, or it is at the edge. */
  const scrollX = (dx: number): boolean => {
    const s = st.current;
    const was = s.left;
    s.left += dx;
    placeColumns();
    if (s.left === was) return false;
    redraw();
    return true;
  };
  // Read through a ref: the listeners below are attached once and must call the latest version.
  const sideways = useRef(scrollX);
  sideways.current = scrollX;

  const clampTop = () => {
    const s = st.current;
    const n = data.current.rows.length;
    const vc = visibleCount();
    if (s.sel < s.top) s.top = s.sel;
    if (s.sel >= s.top + vc) s.top = s.sel - vc + 1;
    s.top = Math.max(0, Math.min(s.top, Math.max(0, n - vc)));
  };

  const moveTo = (i: number) => {
    const s = st.current;
    const n = data.current.rows.length;
    if (!n) return;
    const next = Math.max(0, Math.min(n - 1, i));
    if (next === s.sel) return;
    const prevTop = s.top;
    const prevSel = s.sel;
    s.sel = next;
    clampTop();
    if (s.top !== prevTop) redraw();
    else {
      drawRow(prevSel, -1);
      drawRow(next, -1);
    }
    describe();
    onSelectRef.current?.(next);
  };

  useImperativeHandle(ref, () => ({
    redraw,
    redrawDirty(dirty, frame) {
      const s = st.current;
      const end = Math.min(data.current.rows.length, s.top + visibleCount());
      // Only the visible rows can be painted, so only they are tested. Off-screen dirty bits are simply dropped.
      const fl = flash.current;
      fl.bits = bitGrow(fl.bits, end);
      let any = false;
      for (let i = s.top; i < end; i++) {
        if (!bitHas(dirty, i)) continue;
        drawRow(i, frame);
        any = true;
        if (frame >= 0) {
          bitSet(fl.bits, i);
          fl.end = Math.max(fl.end, i + 1);
        }
      }
      dirty.fill(0);
      // One-frame highlight: repaint plain on the next frame. ONE prebuilt callback, scheduled at most once.
      if (any && frame >= 0 && !fl.scheduled) {
        fl.scheduled = true;
        requestAnimationFrame(unflash.current);
      }
    },
    move: (d) => moveTo(st.current.sel + d),
    moveTo,
    page: (dir) => moveTo(st.current.sel + dir * visibleCount()),
    selected: () => st.current.sel,
  }));

  useEffect(() => {
    const el = box.current!;
    const cv = canvas.current!;
    const s = st.current;
    s.theme = readTheme(el);
    s.ctx = cv.getContext("2d", { alpha: false });
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      s.w = el.clientWidth;
      s.h = el.clientHeight;
      cv.width = Math.max(1, Math.floor(s.w * dpr));
      cv.height = Math.max(1, Math.floor(s.h * dpr));
      cv.style.width = `${s.w}px`;
      cv.style.height = `${s.h}px`;
      const ctx = s.ctx!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = s.theme!.font;
      ctx.textBaseline = "middle";
      s.cw = charWidth(ctx, !!s.theme?.bars) * (s.theme?.cwx ?? 1); // once per resize, never per cell
      layout();
      // A panel can mount tiny (one row tall) and grow a frame later. clampTop() then scrolled down to keep the
      // selection visible and nothing scrolled back, so a board starting on row 1 hid its first section band
      // (WEI "Americas"). When the selection fits on screen from the very top, show the top.
      if (s.sel < visibleCount()) s.top = 0;
      clampTop();
      redraw();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Sideways: a trackpad's horizontal swipe, or Shift + wheel on a mouse.
      const dx = e.shiftKey ? e.deltaY || e.deltaX : Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0;
      if (dx !== 0) return void sideways.current(dx);
      const top = wheelTop(s.top, e.deltaY, data.current.rows.length, visibleCount());
      if (top === s.top) return; // at either end, or a horizontal wheel: nothing moved, nothing to repaint
      s.top = top;
      redraw();
    };
    /**
     * A press on a scroll bar takes hold of it, and the table follows the mouse until the button is let go, also outside the panel.
     * A press beside the thumb brings the thumb to the mouse first. False = the press was not on a bar.
     */
    const grabBar = (e: MouseEvent, r: DOMRect): boolean => {
      const reach = barRoom() + 2; // a little more than what is drawn: a thin bar is hard to hit
      const t = thumbs();
      const [x, y] = [e.clientX - r.left, e.clientY - r.top];
      const side = t.h && y > s.h - reach ? "h" : t.v && x > s.w - reach && y > ROW_H_NOW() ? "v" : null;
      if (e.button !== 0 || !side) return false;
      e.preventDefault(); // no text gets selected on the way
      const bar = t[side]!;
      const at = side === "h" ? x : y;
      const grip = at >= bar.at && at <= bar.at + bar.size ? at - bar.at : bar.size / 2; // the thumb stays under the point where it was taken
      const follow = (m: MouseEvent) => {
        if (side === "h") return void sideways.current(((m.clientX - r.left - grip) / Math.max(1, bar.free)) * s.maxLeft - s.left);
        const hidden = data.current.rows.length - visibleCount();
        const top = Math.max(0, Math.min(hidden, Math.round(((m.clientY - r.top - ROW_H_NOW() - grip) / Math.max(1, bar.free)) * hidden)));
        if (top === s.top) return;
        s.top = top;
        redraw();
      };
      const stop = () => {
        window.removeEventListener("mousemove", follow);
        window.removeEventListener("mouseup", stop);
      };
      window.addEventListener("mousemove", follow);
      window.addEventListener("mouseup", stop);
      follow(e);
      return true;
    };
    const onDown = (e: MouseEvent) => {
      const r = cv.getBoundingClientRect();
      if (grabBar(e, r)) return;
      const i = s.top + Math.floor((e.clientY - r.top - ROW_H_NOW()) / ROW_H_NOW());
      if (e.clientY - r.top > ROW_H_NOW()) return moveTo(i);
      if (!extra.current.onHeader) return;
      const x = e.clientX - r.left;
      const s0 = st.current;
      const under = (c: number) => x >= s0.xs[c] && x < s0.xs[c] + s0.cols[c].width * s0.cw + pad() * 2;
      const c = s0.cols.findIndex((_, k) => under(k)); // the fixed first column is asked first: it lies on top
      if (c >= 0) extra.current.onHeader(s0.cols[c].title);
    };
    /** The link under the mouse: on the words themselves, so the empty rest of a wide cell still only selects its row. */
    const linkAt = (e: MouseEvent): { row: number; col: number; symbol: string } | null => {
      const links = symbolLinks.get();
      const r = cv.getBoundingClientRect();
      const vis = Math.floor((e.clientY - r.top) / ROW_H_NOW()) - 1;
      const i = s.top + vis;
      const row = data.current.rows[i];
      if (!links || vis < 0 || vis >= visibleCount() || row === undefined || data.current.band?.(row)) return null;
      const x = e.clientX - r.left;
      const c = s.cols.findIndex((k, n) => x >= s.xs[n] && x < s.xs[n] + k.width * s.cw + pad() * 2); // the fixed first column is asked first: it lies on top
      const symbol = s.cols[c]?.link?.(row);
      if (!symbol) return null;
      const end = s.xs[c] + pad() + s.ctx!.measureText(clip(s.cols[c].text(row), s.cols[c].width)).width;
      return x >= s.xs[c] + pad() - 2 && x <= end + 2 ? { row: i, col: c, symbol } : null;
    };
    // GUI mode: a text that ends in "…" can be read in full by resting the mouse on it.
    const tipCut = (e: MouseEvent, vis: number) => {
      const row = vis >= 0 && vis < visibleCount() ? data.current.rows[s.top + vis] : undefined;
      const x = e.clientX - cv.getBoundingClientRect().left;
      const c = s.cols.findIndex((k, n) => x >= s.xs[n] && x < s.xs[n] + k.width * s.cw + pad() * 2);
      const text = row === undefined || c < 0 || data.current.band?.(row) ? "" : cellWords(s.cols[c].title, s.cols[c].text(row));
      const full = c >= 0 && text.length > s.cols[c].width ? text : "";
      if (cv.title !== full) cv.title = full;
    };
    const markLink = (at: { row: number; col: number } | null) => {
      const was = linked.current;
      const now = at ?? { row: -1, col: -1 };
      if (was.row === now.row && was.col === now.col) return;
      linked.current = { row: now.row, col: now.col };
      cv.style.cursor = at ? "pointer" : "";
      for (const i of new Set([was.row, now.row])) if (i >= 0) drawRow(i, -1);
      drawScrollbar();
    };
    const onClick = (e: MouseEvent) => {
      const at = linkAt(e);
      if (at && e.detail < 2) symbolLinks.get()!.open(at.symbol); // the second click of a double click would do it again
    };
    const onMenu = (e: MouseEvent) => {
      const at = linkAt(e);
      if (!at) return;
      e.preventDefault();
      e.stopPropagation();
      symbolLinks.get()!.menu(at.symbol, e.clientX, e.clientY);
    };
    const onDouble = (e: MouseEvent) => {
      if (linkAt(e)) return; // its first click opened it
      const r = cv.getBoundingClientRect();
      const i = st.current.top + Math.floor((e.clientY - r.top - ROW_H_NOW()) / ROW_H_NOW());
      if (e.clientY - r.top > ROW_H_NOW() && i < data.current.rows.length) extra.current.onOpen?.(i);
    };
    // Terminal mode only: header hover shows the glossary tip (lazy chunk, which owns the logic). Keyboard only mode returns on the first line.
    const tip = { at: -1, i: -1, hasTips: null as boolean | null };
    const tipCtx = (): TipCtx => ({ tip, cv, xs: s.xs, cw: s.cw, pad: pad(), rowH: ROW_H_NOW(), cols: s.cols, panel: box.current?.closest(".panel") ?? null });
    const onMove = (e: MouseEvent) => {
      const at = Math.floor((e.clientY - cv.getBoundingClientRect().top) / ROW_H_NOW()) - 1;
      setHover(at >= 0 && at < visibleCount() ? at : -1);
      if (symbolLinks.get()) markLink(linkAt(e));
      if (s.theme?.bars) tipCut(e, at);
      // Only the heading has tips. Over the rows there is nothing to ask for, unless a tip is still open and has to go.
      if ((at < 0 || tip.at >= 0) && document.documentElement.dataset.shell !== "keyboard") void import("../gui/gridTips").then((m) => m.headerMove(e, tipCtx()));
    };
    const onLeave = () => {
      setHover(-1);
      markLink(null);
      if (tip.at >= 0) void import("../gui/gridTips").then((m) => m.headerLeave(tipCtx()));
    };
    cv.addEventListener("wheel", onWheel, { passive: false });
    cv.addEventListener("mousedown", onDown);
    cv.addEventListener("dblclick", onDouble);
    cv.addEventListener("click", onClick);
    cv.addEventListener("contextmenu", onMenu);
    cv.addEventListener("mousemove", onMove);
    cv.addEventListener("mouseleave", onLeave);
    return () => {
      cv.removeEventListener("mousemove", onMove);
      cv.removeEventListener("mouseleave", onLeave);
      ro.disconnect();
      cv.removeEventListener("wheel", onWheel);
      cv.removeEventListener("mousedown", onDown);
      cv.removeEventListener("dblclick", onDouble);
      cv.removeEventListener("click", onClick);
      cv.removeEventListener("contextmenu", onMenu);
    };
  // Mount-once setup (canvas, observers, listeners). The helpers it calls read only refs, so the first render's copies stay correct;
  // the one prop they use (onSelect) is read through onSelectRef (see top).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-once setup; helpers read only refs
  }, []);

  // Shift + Left/Right: the keyboard's way to scroll a wide table sideways, about one column (10 characters) per press.
  // The panel's own keys are asked first, so a panel that uses the arrows for something else keeps them.
  useEffect(
    () =>
      registerPanelKeys(panelId, (e) => {
        if (!e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return false;
        return sideways.current((e.key === "ArrowLeft" ? -10 : 10) * st.current.cw);
      }),
    [panelId],
  );

  // Terminal mode: Shift+T steps through the columns that have a glossary line and shows each one's tip (Esc hides it).
  // `hasTips` is unknown until the lazy chunk has run once; after that a grid with no glossary column lets T fall through.
  const tipKeys = useRef({ at: -1, i: -1, hasTips: null as boolean | null });
  useEffect(() => {
    const tip = tipKeys.current;
    return registerPanelKeys(panelId, (e) => {
      if (e.key !== "T" || e.ctrlKey || e.altKey || e.metaKey || document.documentElement.dataset.shell === "keyboard" || tip.hasTips === false) return false;
      const s = st.current;
      void import("../gui/gridTips").then((m) =>
        m.nextTip({ tip, cv: canvas.current!, xs: s.xs, cw: s.cw, pad: pad(), rowH: ROW_H_NOW(), cols: s.cols, panel: box.current?.closest(".panel") ?? null }),
      );
      return true;
    });
  }, [panelId]);

  // Phase 10: theme or number format changed. Re-read the CSS variables once and repaint (never per frame).
  useEffect(
    () =>
      displayVersion.subscribe(() => {
        const s = st.current;
        if (!box.current || !s.ctx) return;
        s.theme = readTheme(box.current);
        s.ctx.font = s.theme.font;
        s.cw = charWidth(s.ctx, s.theme.bars) * s.theme.cwx;
        layout();
        clampTop();
        redraw();
      }),
    // Subscribe once; layout/clampTop/redraw read only refs, so the first render's copies stay correct.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- helpers read only refs; subscribe once per mount
    [],
  );

  // New rows or columns from React: relayout and repaint once.
  useEffect(() => {
    const s = st.current;
    if (s.sel >= rows.length) s.sel = Math.max(0, rows.length - 1);
    layout();
    clampTop();
    redraw();
    describe();
  // layout/clampTop/redraw are re-created every render but read only refs (st, data): never stale, and re-running per render would repaint the canvas.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- helpers read only refs; effect must run only when rows/columns change
  }, [rows, columns]);

  // The canvas is invisible to the DOM: publish the header words so tests (and agents) can see which columns a grid has.
  const colTitles = columns.map((c) => c.title).join(",");
  return (
    <div ref={box} className="grid" data-rows={rows.length} data-cols={colTitles}>
      <canvas ref={canvas} aria-hidden="true" />
      <div ref={sr} className="sr" role="status" aria-live="polite" />
    </div>
  );
}

export const Grid = forwardRef(GridInner) as <R>(p: Props<R> & { ref?: React.Ref<GridHandle> }) => React.ReactElement;
