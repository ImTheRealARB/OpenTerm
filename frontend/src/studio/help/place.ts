/** Where the card of the tour goes (pure, so vitest can test it). */
export type Box = { left: number; top: number; width: number; height: number };
export const CARD = 340;
const W = CARD;
const GAP = 12;
/** Beside a tall thing, under or over a low one, inside one that fills the screen; always whole on the screen. */
export function place(b: Box | null, h: number, vw: number, vh: number): { left: number; top: number } {
  const clamp = (x: number, max: number) => Math.max(GAP, Math.min(x, max - GAP));
  if (!b) return { left: (vw - W) / 2, top: clamp(vh / 3, vh - h) };
  const top = clamp(b.top + b.height < vh - h - 2 * GAP ? b.top + b.height + GAP : b.top - h - GAP, vh - h);
  if (b.height < vh / 2) return { left: clamp(b.left, vw - W), top };
  const mid = clamp(b.top + b.height / 2 - h / 2, vh - h);
  if (b.left > W + 2 * GAP) return { left: b.left - W - GAP, top: mid };
  if (vw - b.left - b.width > W + 2 * GAP) return { left: b.left + b.width + GAP, top: mid };
  return { left: clamp(b.left + b.width - W - 90, vw - W), top: clamp(b.top + b.height - h - 50, vh - h) };
}
