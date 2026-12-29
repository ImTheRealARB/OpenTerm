import { useEffect } from "react";
import { onboarding, readFlag, showWelcome, WELCOMED_KEY } from "./onboarding";
import { LazyTour as Tour, LazyWelcome as Welcome } from "./LazyGui";

/**
 * Everything Terminal mode lays over the app: the first-run welcome card and the tour. Rendered only in Terminal mode, so mounting
 * it is also the moment to decide whether this is the first run.
 */
export function GuiOverlays() {
  useEffect(() => {
    if (!readFlag(WELCOMED_KEY)) {
      showWelcome();
      // A new user also gets a starter layout (quotes, a chart, top news) instead of an empty grid. Loaded on demand:
      // it is only needed once per user.
      void import("./starterLayout").then((m) => m.applyStarterLayoutIfNew());
    }
    // Leaving Terminal mode unmounts this: close anything still open so it is not waiting when Terminal mode returns.
    return () => onboarding.set(() => ({ welcome: false, tour: null }));
  }, []);
  // The glossary tooltip (hover/focus on any [data-term]) is loaded after startup with import(), and removed when Terminal mode ends.
  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    void import("./glossaryTip").then((m) => {
      if (gone) return;
      stop = m.installGlossaryTip();
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
  return (
    <>
      <Welcome />
      <Tour />
    </>
  );
}
