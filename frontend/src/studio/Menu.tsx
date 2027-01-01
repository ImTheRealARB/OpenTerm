import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { moveFocus } from "../gui/chrome";
import { Icon, type IconName } from "./icons";

/** Draws `node` directly under the shell's root. Panels clip what is inside them (`contain: strict`), so menus and windows opened from a chart must live outside it. */
export const outside = (node: ReactNode) => createPortal(node, document.querySelector(".st") ?? document.body);

export interface MenuItem {
  label: string;
  run: () => void;
  icon?: IconName;
  /** A colour square instead of an icon. */
  swatch?: string;
  /** Shown grey on the right: a shortcut or a short note. */
  hint?: string;
  on?: boolean;
  disabled?: boolean;
}
export interface MenuSection {
  title?: string;
  items: MenuItem[];
}

/**
 * A pop-up menu hung from a button. It places itself: under the button, or beside it (`side`), and is moved back inside the window
 * when it would stick out. Keys: arrows move, Enter picks, Esc closes and gives the focus back to the button.
 */
export function Menu({ anchor, at, side, sections, onClose, dense, children }: {
  /** The button it hangs from, or `at`: a point of the window (right-click menus). */
  anchor?: HTMLElement; at?: { x: number; y: number }; side?: "right" | "left"; sections?: MenuSection[]; onClose: () => void; dense?: boolean; children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const a = anchor?.getBoundingClientRect() ?? new DOMRect(at?.x ?? 0, at?.y ?? 0, 0, 0);
    const m = box.current!.getBoundingClientRect();
    const left = side === "right" ? a.right + 4 : side === "left" ? a.left - m.width - 4 : a.left;
    const top = side ? a.top : a.bottom;
    setPos({ left: Math.max(4, Math.min(left, innerWidth - m.width - 4)), top: Math.max(4, Math.min(top, innerHeight - m.height - 4)) });
  }, [anchor, at, side]);
  // Focus the element that asks for it, the current choice, else the first item. Only once the menu is placed: a hidden element cannot take the focus.
  useEffect(() => {
    if (pos) (box.current?.querySelector<HTMLElement>("[data-autofocus]") ?? box.current?.querySelector<HTMLElement>(".st-mi.on") ?? box.current?.querySelector<HTMLElement>("button:not(:disabled)"))?.focus();
  }, [pos]);
  useEffect(() => {
    // `pointerdown`, before the click: a click on the menu's own button must reach it as "close", not close and open again.
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node) && !anchor?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [anchor, onClose]);
  return outside(
    <div
      ref={box}
      className={"st-menu" + (dense ? " dense" : "")}
      role="menu"
      data-testid="studio-menu"
      style={pos ?? { left: 0, top: 0, visibility: "hidden" }}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.altKey || e.metaKey) return; // global shortcuts keep working
        e.stopPropagation();
        if (e.key === "Escape") {
          onClose();
          anchor?.focus();
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          moveFocus(box.current!, "button:not(:disabled)", e.key === "ArrowDown" ? 1 : -1);
        }
      }}
    >
      {children}
      {sections?.map((s, i) => (
        <div key={s.title ?? i} className="st-sec">
          {s.title && <div className="st-sec-t">{s.title}</div>}
          {s.items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className={"st-mi" + (it.on ? " on" : "")}
              disabled={it.disabled}
              onClick={() => {
                onClose();
                it.run();
              }}
            >
              {it.icon && <Icon name={it.icon} size={20} />}
              {it.swatch && <i className="st-sw" style={{ background: it.swatch }} />}
              <span>{it.label}</span>
              {it.hint && <span className="st-hint">{it.hint}</span>}
            </button>
          ))}
        </div>
      ))}
    </div>,
  );
}

/** A toolbar button that opens a menu. `label` is its name for screen readers and its tooltip. */
/** `caret` draws the small arrow that says "there is a list here". */
export function MenuButton({ label, className, side, dense, sections, body, children, testid, caret }: {
  label: string; className?: string; side?: "right" | "left"; dense?: boolean; testid?: string; caret?: boolean; children: ReactNode;
  sections?: () => MenuSection[]; body?: (close: () => void) => ReactNode;
}) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  const close = useRef(() => setAt(null)).current;
  return (
    <>
      <button type="button" className={(className ?? "st-b") + (at ? " open" : "")} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={!!at} data-testid={testid} onClick={(e) => setAt(at ? null : e.currentTarget)}>
        {children}
        {caret && <Icon name="caret" size={14} />}
      </button>
      {at && (
        <Menu anchor={at} side={side} dense={dense} sections={sections?.()} onClose={close}>
          {body?.(close)}
        </Menu>
      )}
    </>
  );
}
