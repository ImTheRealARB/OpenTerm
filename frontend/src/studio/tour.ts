/** The guided tour's state, apart from the tour itself: the shell only loads the tour's code when one runs. */
import { createStore } from "../state/store";
import { readFlag, writeFlag } from "../gui/onboarding";

/** The lesson being shown on the screen and its step; null = none. */
export const tour = createStore<{ lesson: string; step: number } | null>(null);
/** Set when somebody took or refused the first tour, so the offer at the bottom goes away for good. */
const OFFERED = "openterm.studio.toured";
export const offerTour = createStore(!readFlag(OFFERED));
export function endOffer(): void {
  writeFlag(OFFERED);
  offerTour.set(() => false);
}
export function startLesson(lesson: string): void {
  endOffer();
  tour.set(() => ({ lesson, step: 0 }));
}
