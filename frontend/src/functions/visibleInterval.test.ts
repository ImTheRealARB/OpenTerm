import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VisibilityDoc } from "./liveRowsCore";
import { startVisibleInterval } from "./visibleInterval";

/** A stand-in for `document` whose visibility the test flips. */
function fakeDoc() {
  const listeners = new Set<() => void>();
  const doc: VisibilityDoc & { hidden: boolean } = {
    hidden: false,
    addEventListener: (_: "visibilitychange", fn: () => void) => void listeners.add(fn),
    removeEventListener: (_: "visibilitychange", fn: () => void) => void listeners.delete(fn),
  };
  const show = (visible: boolean) => {
    doc.hidden = !visible;
    listeners.forEach((fn) => fn());
  };
  return { doc, show, listeners };
}

describe("startVisibleInterval", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("polls while visible, not at all while hidden, and once at once on return", () => {
    const fn = vi.fn();
    const { doc, show } = fakeDoc();
    startVisibleInterval(fn, 3000, doc);
    vi.advanceTimersByTime(60_000);
    expect(fn).toHaveBeenCalledTimes(20);
    show(false);
    vi.advanceTimersByTime(3_600_000); // an hour in the background
    expect(fn).toHaveBeenCalledTimes(20);
    show(true);
    expect(fn).toHaveBeenCalledTimes(21); // overdue: at once
    vi.advanceTimersByTime(3000);
    expect(fn).toHaveBeenCalledTimes(22);
  });

  it("does not poll extra when the page is hidden for less than one period", () => {
    const fn = vi.fn();
    const { doc, show } = fakeDoc();
    startVisibleInterval(fn, 60_000, doc);
    for (let i = 0; i < 10; i++) {
      show(false);
      vi.advanceTimersByTime(1000);
      show(true);
    }
    expect(fn).toHaveBeenCalledTimes(0);
    vi.advanceTimersByTime(50_000); // 60 s after the start: the flicks did not push the poll back
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("starts no timer in a hidden page, and the returned function removes the listener", () => {
    const fn = vi.fn();
    const { doc, listeners } = fakeDoc();
    doc.hidden = true;
    const stop = startVisibleInterval(fn, 1000, doc);
    vi.advanceTimersByTime(10_000);
    expect(fn).not.toHaveBeenCalled();
    stop();
    expect(listeners.size).toBe(0);
  });
});
