/**
 * The terminal modes draw a bar in a table cell with letters: "####", "███", "#######... 70%", or a row of "▁▃▇" for a small chart.
 * GUI mode draws the same text as real bars. The text stays the one source, so the CSV file and the screen reader text do not change.
 */
export interface Bars {
  /** One entry per letter, 0 to 1 of the full height; a run of equal full letters is one solid bar. */
  heights: number[];
  solid: boolean;
  /** Letters of the empty rest of a progress bar ("..."). */
  rest: number;
  /** Text after the bar ("70%"). */
  tail: string;
}

/** The bars in a cell text, or null when it is ordinary text. Pure. */
export function readBars(text: string): Bars | null {
  const first = text.charCodeAt(0);
  if (first !== 35 && first !== 46 && !(first >= 0x2581 && first <= 0x2588)) return null; // not "#", "." or a block: the quick way out for every other cell
  const m = /^(?:(#+)(\.*)|(\.{10})|([\u2581-\u2588]+))(?:\s+(\S.*))?$/.exec(text.trimEnd());
  if (!m) return null;
  const tail = m[5] ?? "";
  if (m[3]) return { heights: [], solid: true, rest: 10, tail };
  if (m[1]) return { heights: Array.from(m[1], () => 1), solid: true, rest: m[2].length, tail };
  const heights = Array.from(m[4], (ch) => (ch.charCodeAt(0) - 0x2580) / 8);
  return { heights, solid: heights.every((h) => h === 1), rest: 0, tail };
}

/**
 * Draws `text` as bars in the colour set on `ctx`. False = not a bar, nothing drawn. `mid` is the middle of the row, `w` the room,
 * `chars` the width of the column in letters: one letter is as wide in every row, or a short bar would be drawn too long beside a full one.
 */
export function drawBars(ctx: CanvasRenderingContext2D, text: string, x: number, mid: number, w: number, right: boolean, chars: number): boolean {
  const b = readBars(text);
  if (!b) return false;
  const tailW = b.tail ? ctx.measureText(b.tail).width + 8 : 0;
  const n = b.heights.length + b.rest;
  const step = Math.min(9, w / Math.max(1, chars), (w - tailW) / n);
  const from = right ? x + w - step * n - tailW : x;
  if (b.solid) {
    const full = step * b.heights.length;
    if (b.rest) {
      const a = ctx.globalAlpha;
      ctx.globalAlpha = a * 0.2;
      ctx.fillRect(from + full, mid - 4, step * b.rest, 8);
      ctx.globalAlpha = a;
    }
    if (full) ctx.fillRect(from, mid - 4, full, 8);
  } else {
    b.heights.forEach((h, i) => ctx.fillRect(from + i * step, mid + 8 - h * 16, Math.max(1, step - 1), h * 16));
  }
  if (b.tail) ctx.fillText(b.tail, from + step * n + 8, mid + 1);
  return true;
}
