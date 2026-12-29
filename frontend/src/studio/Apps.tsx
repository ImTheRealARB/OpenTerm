import { useMemo, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent } from "react";
import { FUNCTIONS } from "../functions/registry";
import { useStore } from "../state/store";
import { currentView, workspace } from "../state/workspace";
import { run } from "./actions";
import { APP_GROUPS, COMMANDS, findScreens, fnOf, type FamilyTab, type Found } from "./families";
import { Icon } from "./icons";
import { useMainId } from "./state";

/** Longer words about a function, for the search only. */
const about = (fn: string): string => FUNCTIONS.get(fn)?.title ?? "";

/** The button in `all` the arrow key leads to: left / right follow the reading order, up / down go to the nearest one in that direction. */
function next(all: HTMLElement[], from: HTMLElement, key: string): HTMLElement | undefined {
  const i = all.indexOf(from);
  if (key === "ArrowRight") return all[i + 1];
  if (key === "ArrowLeft") return all[i - 1];
  const a = from.getBoundingClientRect();
  const down = key === "ArrowDown";
  // Rows further away count far more than columns, so the nearest row wins and then the closest column in it.
  const far = (b: DOMRect) => (down ? b.top - a.top : a.top - b.top) * 1000 + Math.abs(b.left + b.width / 2 - a.left - a.width / 2);
  return all
    .map((el) => [el, el.getBoundingClientRect()] as const)
    .filter(([, b]) => (down ? b.top >= a.bottom - 2 : b.bottom <= a.top + 2))
    .sort((x, y) => far(x[1]) - far(y[1]))[0]?.[0];
}

/** A tile for each app, in groups: the apps window and the new-tab page. */
export function AppTiles({ button }: { button: (x: FamilyTab) => ButtonHTMLAttributes<HTMLButtonElement> }) {
  return APP_GROUPS.map((g) => (
    <section key={g.name} aria-label={g.name}>
      <div className="st-sec-t">{g.name}</div>
      <div className="st-app-row">{g.apps.map((a) => <button key={a.name} {...button(a.tabs[0])} className="st-app" data-app={a.name}><Icon name={a.icon} size={30} />{a.name}</button>)}</div>
    </section>
  ));
}

/** What a button for a screen needs. A screen about one security needs a chart of one first. */
export const screenButton = (x: FamilyTab, symbol: string | undefined, open: (x: FamilyTab) => void) => ({
  type: "button" as const,
  "data-code": fnOf(x),
  disabled: x.needsSymbol && !symbol,
  title: x.needsSymbol && !symbol ? "Open a chart of a company first" : about(fnOf(x)),
  onClick: () => open(x),
});

/** The apps window: a tile for each app, every screen by name, or the screens that fit what is typed. */
export function Apps({ close }: { close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  const main = useMainId();
  const symbol = useStore(workspace, (s) => currentView(s.panels[main]).security?.symbol);
  const found = useMemo(() => findScreens(text, about), [text]);
  const open = (x: FamilyTab) => {
    close();
    run(x.run);
  };
  const link = (x: FamilyTab) => ({ ...screenButton(x, symbol, open), role: "menuitem" });
  const row = (x: Found | FamilyTab) => (
    <button key={("app" in x ? x.app : "") + x.run} {...link(x)} className="st-mi">
      {"icon" in x && <Icon name={x.icon} />}
      <span>{x.label}</span>
      {"app" in x && x.app !== x.label && <span className="st-dim">{x.app}</span>}
      <i className="st-hint st-code">{fnOf(x)}</i>
    </button>
  );
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const at = e.target as HTMLElement;
    const input = box.current!.querySelector("input")!;
    if (e.key.startsWith("Arrow")) {
      if (at === input && !/Up|Down/.test(e.key)) return; // left / right move the caret
      const buttons = [...box.current!.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)")];
      const to = at === input ? buttons[0] : next(buttons, at, e.key);
      e.preventDefault();
      e.stopPropagation(); // the menu has simpler arrows of its own
      (to ?? (/Up|Left/.test(e.key) ? input : at)).focus();
    } else if (e.key === "Enter" && at === input) {
      const first = found.find((x) => !x.needsSymbol || symbol);
      if (first) open(first);
    } else if (at !== input && e.key.length === 1 && e.key !== " ") input.focus(); // typing on a tile goes on in the search field
  };
  return (
    <div ref={box} className="st-all" data-testid="studio-all" onKeyDown={onKeyDown}>
      <header>
        <label className="st-find"><Icon name="search" size={24} /><input data-autofocus aria-label="Find a screen" placeholder="Find a screen" value={text} onChange={(e) => setText(e.target.value)} /></label>
        <span className="st-fill" />
        <div className="st-seg" role="group" aria-label="Show">
          <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>Apps</button>
          <button type="button" aria-pressed={all} onClick={() => setAll(true)}>All screens</button>
        </div>
      </header>
      {text.trim() ? (
        <div className="st-found">{found.map(row)}{!found.length && <p className="st-dim">Nothing is called “{text.trim()}”.</p>}</div>
      ) : all ? (
        <div className="st-screens">
          {APP_GROUPS.flatMap((g) => g.apps).concat({ name: "Commands", icon: "panel", tabs: COMMANDS }).map((a) => (
            <div key={a.name} className="st-all-g"><div className="st-sec-t">{a.name}</div>{a.tabs.map(row)}</div>
          ))}
        </div>
      ) : (
        <div><AppTiles button={link} /></div>
      )}
    </div>
  );
}
