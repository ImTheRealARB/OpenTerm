/** Plays a lesson on the real screen: a frame round one thing at a time and a card with the words. The screen under it stays usable. */
import "../prefs/prefs.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { loadJSON, saveJSON, createStore, useStore } from "../../state/store";
import { tour } from "../tour";
import { lessonOf } from "./lessons";
import { CARD as W, place, type Box } from "./place";

const DONE = "openterm.studio.lessons";
/** The lessons somebody has played to the end, by id. Kept in this browser. */
export const learned = createStore<string[]>((() => { const x = loadJSON<unknown>(DONE, []); return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []; })());
const finish = (lesson: string) => {
  learned.set((l) => (l.includes(lesson) ? l : [...l, lesson]));
  saveJSON(DONE, learned.get());
  tour.set(() => null);
};

const find = (at: string[] = []): Box | null => {
  for (const sel of at) {
    const r = document.querySelector(sel)?.getBoundingClientRect();
    if (r && r.width > 0 && r.height > 0) return { left: r.left, top: r.top, width: r.width, height: r.height };
  }
  return null;
};
export default function Tour() {
  const at = useStore(tour, (t) => t);
  const lesson = at ? lessonOf(at.lesson) : undefined;
  const step = at && lesson?.steps[at.step];
  const [box, setBox] = useState<Box | null>(null);
  const [h, setH] = useState(170);
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);

  // Each step first puts its thing on the screen. The thing may load, move or change size, so the frame keeps looking while the step is shown.
  useEffect(() => {
    if (!step) return;
    step.go?.();
    let last = "";
    const look = () => {
      const b = find(step.at);
      const now = JSON.stringify(b);
      if (now !== last) setBox(b);
      last = now;
    };
    look();
    const t = setInterval(look, 150);
    const focus = setTimeout(() => next.current?.focus(), 60); // after a command has given the focus to its panel
    return () => { clearInterval(t); clearTimeout(focus); };
  }, [step]);
  useLayoutEffect(() => setH(card.current?.offsetHeight ?? 170), [step]);
  // Esc ends it from anywhere but a field.
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (e.target as HTMLElement).closest?.("input, textarea, [role=dialog]:not(.st-tour)")) return;
      e.preventDefault();
      e.stopPropagation();
      tour.set(() => null);
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, []);

  if (!at || !lesson || !step) return null;
  const last = at.step === lesson.steps.length - 1;
  const go = (n: number) => tour.set(() => ({ lesson: at.lesson, step: n }));
  return (
    <>
      {box && <div className="st-ring" data-testid="tour-ring" style={{ left: box.left, top: box.top, width: box.width, height: box.height }} />}
      <div ref={card} className="st-tour" role="dialog" aria-label={lesson.title} data-testid="tour-card" style={{ ...place(box, h, window.innerWidth, window.innerHeight), width: W }}
        onKeyDown={(e) => { if (!(e.ctrlKey || e.altKey || e.metaKey)) e.stopPropagation(); }}>
        <b>{step.title}</b>
        <p>{step.text}</p>
        <div>
          <span>{at.step + 1} of {lesson.steps.length}</span>
          <button type="button" className="st-link" onClick={() => tour.set(() => null)}>Stop</button>
          {at.step > 0 && <button type="button" className="st-pill" onClick={() => go(at.step - 1)}>Back</button>}
          <button ref={next} type="button" className="st-pill main" onClick={() => (last ? finish(lesson.id) : go(at.step + 1))}>{last ? "Done" : "Next"}</button>
        </div>
      </div>
    </>
  );
}
