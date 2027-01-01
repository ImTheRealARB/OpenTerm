/**
 * Which tabs of a row fit next to each other, when the rest goes into a "More" menu. Pure, so vitest runs it.
 * A tab is shown whole or not at all: half a word at the edge looks broken and says nothing. The open tab always stays.
 * @param widths   width of every tab in px, in the order of the row
 * @param room     width of the row
 * @param more     width of the More button, only needed when something is left out
 * @param selected index of the open tab, -1 when none is
 * @returns one flag for each tab, true = shown
 */
export function fitTabs(widths: number[], room: number, more: number, selected: number): boolean[] {
  const all = widths.reduce((a, b) => a + b, 0);
  if (all <= room) return widths.map(() => true);
  let left = room - more - (selected >= 0 ? widths[selected] : 0);
  let full = false; // after the first tab that does not fit no later, shorter one jumps the queue
  return widths.map((w, i) => {
    if (i === selected) return true;
    if (full || w > left) {
      full = true;
      return false;
    }
    left -= w;
    return true;
  });
}
