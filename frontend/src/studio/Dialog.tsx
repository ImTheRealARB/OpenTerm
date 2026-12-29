import { useEffect, useRef, type ReactNode } from "react";
import { createStore } from "../state/store";
import { Icon } from "./icons";
import { outside } from "./Menu";

/** The window that is open over the shell (the chart's settings window belongs to its chart: `settingsFor` in state.ts). */
export const openDialog = createStore<{ kind: "indicators" } | { kind: "alert"; symbol?: string; price?: number } | null>(null);
export const closeDialog = (): void => openDialog.set(() => null);

/**
 * A window over the shell. It takes the focus when it opens (its `autofocus` element, else the first control), keeps Tab inside, closes on
 * Esc or a click beside it, and gives the focus back. Plain keys never reach the chart under it; Ctrl / Alt shortcuts still work.
 */
export function Dialog({ title, label, testid, small, onClose, children }: { title: string; label?: string; testid: string; small?: boolean; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef(document.activeElement as HTMLElement | null).current;
  const controls = () => [...box.current!.querySelectorAll<HTMLElement>("button, input, select")].filter((x) => x.offsetParent && x.tabIndex >= 0 && !(x as HTMLButtonElement).disabled);
  useEffect(() => {
    if (!box.current!.contains(document.activeElement)) (box.current!.querySelector<HTMLElement>("[data-autofocus], [role=tab]") ?? controls()[0])?.focus();
    return () => opener?.focus?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, []);
  return outside(
    <div
      className="st-dlg-bg"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        e.stopPropagation();
        if (e.key === "Escape") return onClose();
        if (e.key !== "Tab") return;
        const all = controls();
        const [from, to] = e.shiftKey ? [all[0], all[all.length - 1]] : [all[all.length - 1], all[0]];
        if (document.activeElement === from) {
          e.preventDefault();
          to.focus();
        }
      }}
    >
      <div ref={box} className={"st-dlg" + (small ? " small" : "")} role="dialog" aria-modal="true" aria-label={label ?? title} data-testid={testid}>
        <header><b>{title}</b><button type="button" className="st-i" aria-label="Close" onClick={onClose}><Icon name="close" size={24} /></button></header>
        {children}
      </div>
    </div>,
  );
}
