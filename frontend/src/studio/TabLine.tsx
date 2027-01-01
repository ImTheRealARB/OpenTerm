/** One line of underlined tabs, whatever the width: those that do not fit are in a More menu at its end. */
import { useLayoutEffect, useRef, useState } from "react";
import { fitTabs } from "./fitTabs";
import { MenuButton } from "./Menu";

export interface Tab {
  label: string;
  on: boolean;
  run: () => void;
  disabled?: boolean;
  title?: string;
}

/** Room kept for the More button: its text, arrow and padding. */
const MORE = 76;

export function TabLine({ tabs, label, className, testid, moreTestid }: { tabs: Tab[]; label: string; className?: string; testid?: string; moreTestid?: string }) {
  const row = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState<boolean[]>([]);
  const on = tabs.findIndex((t) => t.on);
  const names = tabs.map((t) => t.label).join("\n"); // other names = other widths
  // Before the first paint, so no frame shows a tab that goes away again. A tab that is left out keeps its width (it is only invisible and
  // out of the flow, see .st-tl [data-out]), so it can be measured at any time without showing it.
  useLayoutEffect(() => {
    const el = row.current!;
    const measure = () => {
      const widths = Array.from(el.children, (c) => c.getBoundingClientRect().width);
      const next = fitTabs(widths, el.clientWidth, MORE, on);
      setFits((now) => (now.length === next.length && now.every((v, i) => v === next[i]) ? now : next));
    };
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    measure();
    return () => seen.disconnect();
  }, [names, on]);
  const rest = tabs.filter((_, i) => fits[i] === false);
  return (
    <div className={"st-tl" + (className ? " " + className : "")}>
      <div ref={row} className="st-tl-t" role="tablist" aria-label={label} data-testid={testid}>
        {tabs.map((t, i) => (
          <button key={t.label} type="button" role="tab" aria-selected={t.on} disabled={t.disabled} title={t.title} data-out={fits[i] === false || undefined} onClick={t.run}>{t.label}</button>
        ))}
      </div>
      {rest.length > 0 && (
        <MenuButton label={`More: ${label}`} className="st-tl-m" dense caret testid={moreTestid} sections={() => [{ items: rest.map((t) => ({ label: t.label, disabled: t.disabled, run: t.run })) }]}>
          More
        </MenuButton>
      )}
    </div>
  );
}
