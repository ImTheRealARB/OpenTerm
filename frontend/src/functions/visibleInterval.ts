/**
 * `setInterval` for data polls: it only runs while the page can be seen.
 *
 * Why: a panel poll goes to the OpenTerm server, which may call a data source (some are rate-limited). A tab left in the
 * background kept doing that for hours with nobody looking. While the page is hidden no timer runs at all. When it is shown
 * again, a poll that is overdue runs at once; one that is not yet due waits for the next normal tick (so flicking between
 * tabs never polls more often than before).
 *
 * Do NOT use this for a poll that builds history in the browser (LIQH) or that fires alerts (command/alerts.ts).
 */
import type { VisibilityDoc } from "./liveRowsCore";

export function startVisibleInterval(
  fn: () => void,
  ms: number,
  doc: VisibilityDoc | undefined = typeof document === "undefined" ? undefined : document,
): () => void {
  let wait: ReturnType<typeof setTimeout> | undefined; // the first tick after coming back, which may be shorter than `ms`
  let timer: ReturnType<typeof setInterval> | undefined;
  let last = Date.now(); // the caller has just loaded once itself (or is about to)
  const run = () => {
    last = Date.now();
    fn();
  };
  const stop = () => {
    clearTimeout(wait);
    clearInterval(timer);
  };
  // Start polling so that the next poll comes `ms` after the previous one (at once if that moment has passed).
  const start = () => {
    stop();
    const due = Math.max(0, last + ms - Date.now());
    const tick = () => {
      run();
      timer = setInterval(run, ms);
    };
    if (due === 0) tick();
    else wait = setTimeout(tick, due);
  };
  const onVis = () => (doc?.hidden ? stop() : start());
  if (!doc?.hidden) start();
  doc?.addEventListener("visibilitychange", onVis);
  return () => {
    stop();
    doc?.removeEventListener("visibilitychange", onVis);
  };
}
