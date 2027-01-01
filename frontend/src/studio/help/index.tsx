/** The help of the GUI shell: where to start, lessons that play on the screen, every function, the shortcuts, words and problems. */
import { useState, type ReactNode } from "react";
import { FUNCTIONS, type FunctionProps } from "../../functions/registry";
import { GLOSSARY } from "../../gui/glossary";
import { ACTION_LABELS } from "../../keys/actionLabels";
import { effectiveBindings, type Action } from "../../keys/keys";
import { createStore, useStore } from "../../state/store";
import { openSearch, run } from "../actions";
import { fnOf, SCREENS } from "../families";
import { Icon, type IconName } from "../icons";
import { Do, Find, Frame, goPart, Line, State, useFits, useSettings } from "../prefs/parts";
import { startLesson } from "../tour";
import { GUIDE, type FnHelp } from "./guide";
import { LESSONS, tryIt, type Lesson } from "./lessons";
import { learned } from "./Tour";

const PARTS = ["start", "lessons", "functions", "keys", "words", "problems"] as const;
type Part = (typeof PARTS)[number];
const NAMES: Record<Part, [string, IconName]> = {
  start: ["Start here", "home"], lessons: ["Lessons", "flask"], functions: ["All functions", "grid"], keys: ["Shortcuts", "keyboard"], words: ["Words", "text"], problems: ["Problems", "help"],
};
const openPart = createStore<Part>("start");

/** `code` in a text of the guide. */
const words = (s: string): ReactNode[] => s.split(/(`[^`]+`)/).map((x, i) => (x.startsWith("`") ? <code key={i}>{x.slice(1, -1)}</code> : x.replace(/\*\*/g, "")));

function Start() {
  const settings = (part: Parameters<typeof goPart>[0]) => { goPart(part); run("SETTINGS"); };
  return (
    <>
      <section className="st-hello">
        <h2>Welcome to OpenTerm</h2>
        <p>OpenTerm shows prices, company accounts, news and the economy in one place. It is free, and you cannot break anything: it never sends a real order.</p>
        <Do main onClick={() => startLesson("tour")}>Show me around</Do>
      </section>
      <section>
        <h2>Three things to know</h2>
        <ol>
          <li><b>Type to go anywhere.</b> Press <kbd>Ctrl</kbd> <kbd>K</kbd> or just start typing: a company, a screen or a question. <button type="button" className="st-link" onClick={() => tryIt("apple 5 years")}>Try “apple 5 years”</button></li>
          <li><b>Names are links.</b> Click a company in any table to open it. Right-click it for its chart, accounts and an alert.</li>
          <li><b>Every screen has a code.</b> You never need one, but codes are quick: <button type="button" className="st-link" onClick={() => tryIt("TCS.NS FA")}>TCS.NS FA</button> opens the accounts of TCS.</li>
        </ol>
      </section>
      <section>
        <h2>What do you want to do?</h2>
        <Lessons only={["company", "chart", "watch", "alert", "paper", "ai"]} />
      </section>
      <section>
        <h2>Make it yours</h2>
        <Line name="Set up OpenTerm" note="Dark or light, your Zerodha login, which AI answers, and alerts on your phone."><Do onClick={() => settings("setup")}>Settings</Do></Line>
      </section>
    </>
  );
}

function LessonCard({ l }: { l: Lesson }) {
  const [open, setOpen] = useState(false);
  const done = useStore(learned, (x) => x.includes(l.id));
  if (!useFits(l.title, l.learn, ...l.steps.flatMap((s) => [s.title, s.text]))) return null;
  return (
    <div className="st-key" data-lesson={l.id}>
      <div className="st-row">
        <Icon name={l.icon} size={24} />
        <div><b>{l.title}</b><span>{l.learn}</span></div>
        {done && <State kind="ok">Done</State>}
        <Do onClick={() => setOpen(!open)}>{open ? "Close" : "Read"}</Do>
        <Do main onClick={() => startLesson(l.id)}>Show me</Do>
      </div>
      {open && <ol>{l.steps.map((s) => <li key={s.title}><b>{s.title}.</b> {s.text}</li>)}</ol>}
    </div>
  );
}
const Lessons = ({ only }: { only?: string[] }) => <>{LESSONS.filter((l) => !only || only.includes(l.id)).map((l) => <LessonCard key={l.id} l={l} />)}</>;

/** The name its app gives a screen, with the app when the name alone says too little ("Stocks" of Screeners), as in the search. */
function nameOf(code: string): string {
  const s = SCREENS.find((x) => fnOf(x) === code);
  if (!s) return FUNCTIONS.get(code)?.title.split(/[:(,]/)[0] ?? code;
  return s.label === s.app || s.app === "Commands" || s.part ? s.label : `${s.label} · ${s.app}`;
}
function FnRow({ f, open: start }: { f: FnHelp; open: boolean }) {
  const [open, setOpen] = useState(start);
  const name = nameOf(f.code);
  if (!useFits(name, f.code, f.what, f.group, f.area)) return null;
  const screen = SCREENS.find((s) => fnOf(s) === f.code);
  const adds = FUNCTIONS.get(f.code)?.argsSchema;
  return (
    <div className="st-key" data-help={f.code}>
      <div className="st-row">
        <div><b>{name}<i className="st-code">{f.code}</i></b><span>{words(f.what)}</span></div>
        <button type="button" className="st-pill" aria-expanded={open} aria-label={`How to use ${name}`} onClick={() => setOpen(!open)}>How</button>
        {screen && <button type="button" className="st-pill" aria-label={`Open ${name}`} onClick={() => run(screen.run)}>Open</button>}
      </div>
      {open && (
        <ul>
          <li>Type this, then press Enter: <button type="button" className="st-link" onClick={() => tryIt(f.eg)}>{f.eg}</button></li>
          {FUNCTIONS.get(f.code)?.needsSecurity && <li>It is about one company. Without a name before the code it takes the one on your chart.</li>}
          {adds && <li>What can follow the code: <code>{adds}</code>. Words in [ ] are optional, and | means “or”.</li>}
        </ul>
      )}
    </div>
  );
}
function Functions({ code }: { code?: string }) {
  const groups = [...new Set(GUIDE.map((g) => `${g.area}: ${g.group}`))];
  return <>{groups.map((g) => <section key={g}><h2>{g.replace(/^(.+): \1$/, "$1")}</h2>{GUIDE.filter((f) => `${f.area}: ${f.group}` === g).map((f) => <FnRow key={f.code} f={f} open={f.code === code} />)}</section>)}</>;
}

/** The shortcuts most people want, in plain words; the rest follow under "More" with the words of the shortcut editor. */
const KEYS: [string, [Action, string][]][] = [
  ["Everywhere", [["focusCommand", "Search for anything"], ["escape", "Close what is open"], ["refresh", "Load the data again"], ["historyBack", "Go back"], ["historyForward", "Go forward"], ["closePanel", "Close the tab or panel"], ["maximize", "Make it fill the window, and back"], ["toggleMode", "Change the interface mode"]]],
  ["Save and share", [["saveWorkspace", "Save the layout"], ["openWorkspace", "Open a saved layout"], ["exportCsv", "Save the table as a file for Excel"], ["grabPanel", "Copy a picture of the screen"]]],
  ["On a chart", [["undo", "Undo"], ["redo", "Do it again"]]],
];
/** Keys of a chart and of a table that cannot be changed. */
const FIXED: Record<string, [string, string][]> = {
  "On a chart": [["1 to 9", "Type a candle length, such as 15 for 15 minutes"], ["I", "Indicators"], ["C", "Next type of chart"], ["L", "Logarithmic scale on or off"], ["← →", "Move through time"], ["+ −", "Zoom"], ["Shift + drag", "Measure how much the price changed"]],
  "In a table": [["↑ ↓", "Move"], ["Enter", "Open the line"], ["S", "Sort"], ["E", "Save as a file for Excel"], ["Shift + ← →", "Scroll sideways"]],
};
function Key({ keys, what }: { keys: string[]; what: string }) {
  if (!useFits(what, keys.join(" "), "shortcut key")) return null;
  return <div className="st-row st-k"><div><span>{what}</span></div>{keys.map((k) => <kbd key={k}>{k}</kbd>)}</div>;
}
function Keys() {
  const s = useSettings(); // a changed shortcut shows at once
  void s.keys;
  const now = effectiveBindings();
  const told = new Set(KEYS.flatMap(([, list]) => list.map(([a]) => a)));
  const more = (Object.keys(now) as Action[]).filter((a) => !told.has(a) && now[a].length);
  return (
    <>
      {[...new Set([...KEYS.map(([g]) => g), ...Object.keys(FIXED)])].map((g) => (
        <section key={g}>
          <h2>{g}</h2>
          {KEYS.find(([x]) => x === g)?.[1].map(([a, what]) => <Key key={a} keys={now[a]} what={what} />)}
          {FIXED[g]?.map(([k, what]) => <Key key={k} keys={[k]} what={what} />)}
        </section>
      ))}
      <section><h2>More</h2>{more.map((a) => <Key key={a} keys={now[a]} what={ACTION_LABELS[a]} />)}</section>
      <section><Line name="Another key suits you better?" words="change shortcut"><Do onClick={() => { goPart("keyboard"); run("SETTINGS"); }}>Change shortcuts</Do></Line></section>
    </>
  );
}

const MARKS: [string, string][] = [
  ["Stale", "The source did not answer, so this is the last known number. Its age is beside it."],
  ["Key required", "This source needs a key of your own, often a free one. Settings, Keys tells you where to get it."],
  ["Test data", "Sample numbers, not the market. You see this only when OpenTerm was started for testing."],
  ["UNGROUNDED", "The AI answered without looking anything up. Do not rely on it."],
  ["HISTORICAL SIMULATION, NOT A FORECAST", "What a rule would have done in the past. It says nothing certain about the future."],
];
const Words = () => (
  <>
    <section><h2>Marks beside the numbers</h2>{MARKS.map(([w, what]) => <Line key={w} name={w} note={what} />)}</section>
    <section><h2>Market words</h2>{Object.entries(GLOSSARY).sort((a, b) => a[0].localeCompare(b[0])).map(([w, what]) => <Line key={w} name={w} note={what} />)}</section>
  </>
);

const PROBLEMS: [string, string, string?, (() => void)?][] = [
  ["I cannot find a company", "Type a part of its name and wait a moment. Companies in India end in .NS or .BO: choose that line.", "Search", () => openSearch()],
  ["A number is marked Stale", "A free source is busy or down. OpenTerm shows the last number it has. Wait a minute, then press F5.", "Data sources", () => run("SOURCES")],
  ["A price differs from my broker's", "Free prices can be up to 15 minutes late. For live Indian prices, sign in to Zerodha.", "Logins", () => { goPart("logins"); run("SETTINGS"); }],
  ["Zerodha asks me to log in again", "Zerodha ends every login once a day. Sign in again under Logins.", "Logins", () => { goPart("logins"); run("SETTINGS"); }],
  ["A screen says Key required", "Get the key on the website it names, then paste it under Keys. Most are free.", "Keys", () => { goPart("keys"); run("SETTINGS"); }],
  ["The AI does not answer", "Check that its key works and that a model is chosen. The daily limit may be reached too.", "AI", () => { goPart("ai"); run("SETTINGS"); }],
  ["No alert arrives", "Alerts work only while OpenTerm is running. To get them on your phone, set up Telegram or email under Keys.", "Alerts", () => run("ALRT")],
  ["A letter does something on the chart instead of typing", "Some letters are shortcuts there. Press Ctrl+K first, then type."],
  ["It says Backend offline at the bottom", "The part of OpenTerm that fetches data has stopped. Start OpenTerm again, then reload this page."],
  ["I changed too much", "Put every setting back. Your keys, lists and alerts stay.", "Start over", () => { goPart("keyboard"); run("SETTINGS"); }],
];
const Problems = () => <section><h2>When something is not right</h2>{PROBLEMS.map(([name, note, button, go]) => <Line key={name} name={name} note={note}>{button && go && <Do onClick={go}>{button}</Do>}</Line>)}</section>;

export default function HelpPage({ args, part: first }: FunctionProps & { part?: Part }) {
  const code = args[0]?.toUpperCase();
  const known = !!code && GUIDE.some((g) => g.code === code);
  const last = useStore(openPart, (p) => p);
  const [own, setOwn] = useState(first);
  const part = own ?? last;
  const [find, setFind] = useState(code ?? "");
  const body = (p: Part) => {
    switch (p) {
      case "start": return <Start />;
      case "lessons": return <section><h2>Lessons</h2><Lessons /></section>;
      case "functions": return known && find === code ? <Find.Provider value=""><section>{GUIDE.filter((g) => g.code === code).map((f) => <FnRow key={f.code} f={f} open />)}</section></Find.Provider> : <Functions code={code} />;
      case "keys": return <Keys />;
      case "words": return <Words />;
      case "problems": return <Problems />;
    }
  };
  return (
    <Frame testid="studio-help" label="Help" search="Search the help" none="Nothing in the help fits" names={NAMES} part={part} onPart={(p) => { setOwn(undefined); openPart.set(() => p); }} find={find} onFind={setFind}
      // `HELP GP` is about that function alone.
      hits={known && find === code ? ["functions"] : ["lessons", "problems", "functions", "keys", "words"]} body={body} />
  );
}
