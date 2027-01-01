import "./prefs.css";
import { createContext, useContext, useRef, type ReactNode } from "react";
import { settingsStore, updateSettings } from "../../settings/runtime";
import type { Settings } from "../../settings/schema";
import { createStore, useStore } from "../../state/store";
import { keepKeys } from "../actions";
import { Icon, type IconName } from "../icons";

/** The part of the settings on show. A store, so that other screens can open the page at the right place. */
export const PARTS = ["setup", "look", "charts", "logins", "ai", "keys", "data", "keyboard"] as const;
export type Part = (typeof PARTS)[number];
export const openPart = createStore<Part>("setup");
export const goPart = (p: Part): void => openPart.set(() => p);

/** What is typed in the page's search box, in small letters. "" = no search: the page shows one part. */
export const Find = createContext("");
export const useFits = (...text: (string | undefined)[]): boolean => {
  const q = useContext(Find);
  return !q || text.join(" ").toLowerCase().includes(q);
};

/** One setting: its name, what it does when the name does not say it, and its control. */
export function Row({ name, note, words, children }: { name: string; note?: ReactNode; /** Other words a search should find it by. */ words?: string; children: ReactNode }) {
  if (!useFits(name, typeof note === "string" ? note : "", words)) return null;
  return <label className="st-row"><div><b>{name}</b>{note && <span>{note}</span>}</div>{children}</label>;
}
/** The same for a button or several controls: a label would pass a click on the words to the first of them. */
export function Line({ name, note, words, children }: { name: string; note?: ReactNode; words?: string; children?: ReactNode }) {
  if (!useFits(name, typeof note === "string" ? note : "", words)) return null;
  return <div className="st-row"><div><b>{name}</b>{note && <span>{note}</span>}</div>{children}</div>;
}

/** A list of choices. A value that is not among them (typed as a command) is listed too, so the control never shows a wrong one. */
export function Pick<T extends string>({ value, of, onPick }: { value: T; of: readonly (readonly [T, string])[]; onPick: (v: T) => void }) {
  return (
    <select value={value} onChange={(e) => onPick(e.target.value as T)}>
      {!of.some(([v]) => v === value) && <option value={value}>{value}</option>}
      {of.map(([v, word]) => <option key={v} value={v}>{word}</option>)}
    </select>
  );
}
export const Check = ({ on, set }: { on: boolean; set: (on: boolean) => void }) => <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />;
/** A button in the words of what it does; `main` is the one a beginner should press. */
export const Do = ({ main, onClick, children, disabled }: { main?: boolean; onClick?: () => void; children: ReactNode; disabled?: boolean }) =>
  <button type={onClick ? "button" : "submit"} className={"st-pill" + (main ? " main" : "")} disabled={disabled} onClick={onClick}>{children}</button>;
export const State = ({ kind, children }: { kind: "ok" | "bad" | "wait" | ""; children: ReactNode }) => <span className={`st-state ${kind}`}>{children}</span>;

export const useSettings = (): Settings => useStore(settingsStore, (s) => s);
export const change = (patch: Partial<Settings>): void => void updateSettings((s) => ({ ...s, ...patch }));
export const same = <T extends string>(list: readonly T[]) => list.map((x) => [x, x] as const);

export interface FrameProps<P extends string> {
  testid: string;
  label: string;
  search: string;
  none: string;
  names: Record<P, [string, IconName]>;
  part: P;
  onPart: (p: P) => void;
  find: string;
  onFind: (text: string) => void;
  /** The parts a search looks through. */
  hits: readonly P[];
  body: (p: P) => ReactNode;
}
/** The frame of the settings and of the help: a list of parts with a search over all of them, and the part on show beside it. */
export function Frame<P extends string>({ testid, label, search, none, names, part, onPart, find, onFind, hits, body }: FrameProps<P>) {
  const box = useRef<HTMLDivElement>(null);
  const q = find.trim().toLowerCase();
  const go = (p: P) => {
    onFind("");
    onPart(p);
    box.current?.closest(".pb")?.scrollTo(0, 0); // the panel scrolls, not this page: a part starts at its top
  };
  return (
    <div ref={box} className="st-prefs" data-testid={testid} onKeyDown={keepKeys}>
      <nav aria-label={label}>
        <input type="search" aria-label={`Search the ${label.toLowerCase()}`} placeholder={search} value={find} onChange={(e) => onFind(e.target.value)} />
        {(Object.keys(names) as P[]).map((p) => <button key={p} type="button" aria-current={!q && p === part ? "page" : undefined} onClick={() => go(p)}><Icon name={names[p][1]} size={18} />{names[p][0]}</button>)}
      </nav>
      <div className="st-doc" key={q ? "find" : part}>
        <Find.Provider value={q}>{q ? hits.map((p) => <div key={p} className="st-hits">{body(p)}</div>) : body(part)}</Find.Provider>
        {q && <p className="st-none">{none} “{find.trim()}”.</p>}
      </div>
    </div>
  );
}
