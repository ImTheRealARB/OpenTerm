import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { splitTip } from "./labels";

interface Tip { text: string; keys: string; el: HTMLElement }

/**
 * One tooltip for the whole shell. Icons need names, and the browser's own tooltip takes a second to appear and cannot show a key.
 * Every button keeps its ordinary `title`, so a new button needs nothing extra: while the pointer is on it, the title is taken away (else the
 * browser would draw its own tooltip too) and given back when the pointer leaves.
 */
export function Tips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let el: HTMLElement | null = null;
    let text = "";
    let timer = 0;
    let used: HTMLElement | null = null; // pressed or typed over: its name was read, so it stays quiet until the pointer has left it
    let closed = 0; // when the last one went away: moving along a toolbar shows the next name at once
    const hide = () => {
      clearTimeout(timer);
      if (el && !el.title) el.title = text; // not when React has set a new one meanwhile
      el = null;
      setTip((t) => {
        if (t) closed = Date.now();
        return null;
      });
    };
    const done = () => {
      used = el ?? used;
      hide();
    };
    const over = (e: PointerEvent) => {
      const at = e.target as Element;
      if (used?.contains(at)) return;
      used = null;
      if (el?.contains(at)) return;
      hide();
      const to = at.closest?.<HTMLElement>("[title]");
      if (!to?.title || e.pointerType === "touch" || !to.closest(".st, .st-menu")) return;
      [el, text] = [to, to.title];
      to.title = "";
      timer = window.setTimeout(() => setTip({ ...splitTip(text), el: to }), Date.now() - closed < 300 ? 0 : 350);
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerdown", done, true);
    document.addEventListener("keydown", done, true);
    document.addEventListener("wheel", hide, { capture: true, passive: true });
    return () => {
      hide();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerdown", done, true);
      document.removeEventListener("keydown", done, true);
      document.removeEventListener("wheel", hide, true);
    };
  }, []);
  // Placed once its size is known, written straight into the element: no second render.
  useLayoutEffect(() => {
    if (!tip || !box.current) return;
    const [a, b] = [tip.el.getBoundingClientRect(), box.current.getBoundingClientRect()];
    const side = tip.el.closest(".st-rail") ? "left" : tip.el.closest(".st-left") ? "right" : "below";
    const x = side === "left" ? a.left - b.width - 6 : side === "right" ? a.right + 6 : a.left + (a.width - b.width) / 2;
    const y = side !== "below" ? a.top + (a.height - b.height) / 2 : a.bottom + 6 + b.height > innerHeight ? a.top - b.height - 6 : a.bottom + 6;
    box.current.style.left = `${Math.max(4, Math.min(x, innerWidth - b.width - 4))}px`;
    box.current.style.top = `${Math.max(4, y)}px`;
  }, [tip]);
  // Hidden from screen readers: they read the button's own name.
  return tip && <div ref={box} className="st-hover" aria-hidden="true" data-testid="studio-tip">{tip.text}{tip.keys && <kbd>{tip.keys}</kbd>}</div>;
}
