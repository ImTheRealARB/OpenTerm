/** The settings of the GUI shell: every setting in plain words, a list of parts beside them and a search over all. A change applies at once and is saved. */
import { useEffect, useState } from "react";
import { chartLook, DEFAULT_LOOK, setLook, type ChartLook } from "../../chart/look";
import { CHART_TYPE_LABELS } from "../../chart/chartTypes";
import { kite, refreshKite } from "../../net/kite";
import { kiteApi } from "../../net/kiteApi";
import { fontInstalled } from "../../settings/font";
import { findPreset, GUI_FONTS } from "../../settings/fontPresets";
import { CHART_RANGES, CHART_TYPES, DEFAULTS, MAX_CLOCKS, POLL_BOUNDS, REC_BOUNDS, ROW_NUMBERS, SHELLS, STARTUPS, type PollKey, type Settings } from "../../settings/schema";
import { THEMES } from "../../settings/themes";
import { useStore } from "../../state/store";
import { openSearch, run } from "../actions";
import { Icon, type IconName } from "../icons";
import { MODES, NUMBER_STYLES, numberStyle } from "../labels";
import { AiPart } from "./ai";
import { KeysPart, useKeys } from "./keys";
import { LoginsPart } from "./logins";
import { change, Check, Do, Frame, goPart, Line, openPart, PARTS, Pick, Row, same, State, useFits, useSettings, type Part } from "./parts";

const NAMES: Record<Part, [string, IconName]> = {
  setup: ["Set up", "home"], look: ["Look", "eye"], charts: ["Charts", "candles"], logins: ["Logins", "plug"], ai: ["AI", "spark"], keys: ["Keys", "key"], data: ["Data", "database"], keyboard: ["Keyboard", "keyboard"],
};
const themeColor = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const THEME_WORDS: Record<Settings["theme"], string> = { amber: "Dark", light: "Light", green: "Green on black", white: "High contrast" };
const POLLS: [PollKey, string][] = [["news", "News"], ["movers", "Biggest movers"], ["crypto", "Crypto prices"]];
const PLACES: [string, string][] = [["LOCAL", "My own time"], ["UTC", "UTC"], ["Asia/Kolkata", "India"], ["America/New_York", "New York"], ["Europe/London", "London"], ["Europe/Berlin", "Frankfurt"], ["Asia/Tokyo", "Tokyo"], ["Asia/Hong_Kong", "Hong Kong"], ["Asia/Singapore", "Singapore"], ["Asia/Dubai", "Dubai"], ["Australia/Sydney", "Sydney"]];

/** GUI mode's font: a list, and a field for any other font on this computer. A name that is not there is refused, not silently replaced. */
function FontRows() {
  const { guiFont } = useSettings();
  const known = findPreset(guiFont, GUI_FONTS);
  const own = guiFont !== "" && !known;
  const [asked, setAsked] = useState(false);
  const [missing, setMissing] = useState("");
  const use = (typed: string) => {
    const name = typed.trim();
    if (!name || name === guiFont) return setMissing("");
    const listed = findPreset(name, GUI_FONTS);
    if (!listed && !fontInstalled(name)) return setMissing(name);
    setMissing("");
    if (listed) setAsked(false);
    change({ guiFont: listed ? listed.name : name });
  };
  const note = missing ? <span className="err" role="alert">There is no font called {missing} on this computer. Check the name, or install it and open OpenTerm again.</span> : "The name of any font installed on this computer, for example Calibri.";
  return (
    <>
      <Row name="Font" words="text letters typeface" note={guiFont === "DM Sans" ? "Its digits are not equally wide, so figures in a column do not line up exactly." : undefined}>
        <Pick value={own || asked ? "*" : (known?.name ?? "")} of={[...GUI_FONTS.map((f) => [f.name, f.label] as const), ["*", "Another font"] as const]}
          onPick={(v) => { setMissing(""); setAsked(v === "*"); if (v !== "*") change({ guiFont: v }); }} />
      </Row>
      {(own || asked) && <Row name="Name of the font" words="font own custom installed" note={note}>
        <input key={guiFont} type="text" defaultValue={own ? guiFont : ""} maxLength={60} spellCheck={false} data-testid="own-font" onBlur={(e) => use(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") use(e.currentTarget.value); }} />
      </Row>}
    </>
  );
}

/** What is worth setting up, and how far it is. Each line leads to its part. */
function Setup() {
  const s = useSettings();
  const keys = useKeys().data?.keys;
  const has = (name: string) => keys?.find((k) => k.name === name);
  const ok = (name: string) => has(name)?.state === "OK" || has(name)?.state === "UNTESTED";
  const ai = s.ai.provider === "ollama" || ok(s.ai.provider);
  const more = keys?.filter((k) => k.present && ["finnhub", "fred", "alpaca", "marketaux"].includes(k.name)).length ?? 0;
  // A key or a switch alone gives no prices: only a login that works counts.
  const connect = useStore(kite, (k) => k?.state === "OK");
  const [cli, setCli] = useState(false);
  useEffect(() => {
    void refreshKite();
    if (s.kiteCli) void kiteApi.cli(true).then((x) => setCli(x.state === "OK"), () => setCli(false));
  }, [s.kiteCli]);
  const zerodha = connect || (s.kiteCli && cli);
  const phone = ok("telegram") || ok("smtp") || ok("webhook");
  const step = (name: string, note: string, done: boolean, part: Part) => <Line name={name} note={note}>{done && <State kind="ok">Done</State>}<Do onClick={() => goPart(part)}>{done ? "Change" : "Set up"}</Do></Line>;
  return (
    <section>
      <h2>Everything here is optional</h2>
      <p>OpenTerm works as it is. These five things make it better, the most useful first.</p>
      {step("Make it look the way you like", "Dark or light, and the font.", s.theme !== DEFAULTS.theme || s.guiFont !== DEFAULTS.guiFont, "look")}
      {step("Indian prices from Zerodha", "Live prices and options with your normal Zerodha login.", zerodha, "logins")}
      {step("Ask the AI questions", "Choose which AI answers and paste its key. There are free ones.", ai, "ai")}
      {step("More data", "Free keys add analyst estimates, economic figures and more news.", more > 0, "keys")}
      {step("Alerts on your phone", "By Telegram, email, Slack or Discord.", phone, "keys")}
    </section>
  );
}

function Themes() {
  const theme = useSettings().theme;
  if (!useFits("theme colour dark light green high contrast", ...Object.values(THEME_WORDS))) return null;
  return (
    <div className="st-themes" role="radiogroup" aria-label="Theme">
      {[...THEMES].sort((a, b) => Object.keys(THEME_WORDS).indexOf(a) - Object.keys(THEME_WORDS).indexOf(b)).map((t) => (
        <button key={t} type="button" role="radio" aria-checked={t === theme} onClick={() => change({ theme: t })}>
          <span className={`st-swatch ${t}`} aria-hidden="true"><i /><i /><i /><i /><i /></span>{THEME_WORDS[t]}
        </button>
      ))}
    </div>
  );
}

function Look() {
  const s = useSettings();
  return (
    <section>
      <h2>Look</h2>
      <Themes />
      <FontRows />
      <Line name="Size of everything" words="text zoom bigger smaller" note={<>Hold <kbd>Ctrl</kbd> and press <kbd>+</kbd> or <kbd>−</kbd>. <kbd>Ctrl</kbd> and <kbd>0</kbd> sets it back.</>} />
      <Row name="Number style" words="comma point decimal thousands"><Pick value={numberStyle(s.numberFormat)} of={NUMBER_STYLES.map((n) => [n.id, n.id] as const)} onPick={(id) => { const n = NUMBER_STYLES.find((x) => x.id === id); if (n) change({ numberFormat: n.format }); }} /></Row>
      <Row name="Open at the start" words="home startup"><Pick value={s.startup} of={STARTUPS.map((x) => [x, x === "home" ? "Home page" : "What was open last"] as const)} onPick={(startup) => change({ startup })} /></Row>
      <Line name="Clocks" words="time zone" note={`Shown at the bottom in the other two interface modes. At most ${MAX_CLOCKS}.`}>
        <div className="st-chips">
          {s.clocks.map((c) => <button key={c} type="button" disabled={s.clocks.length === 1} title="Remove" aria-label={`Remove the clock ${c}`} onClick={() => change({ clocks: s.clocks.filter((x) => x !== c) })}>{PLACES.find(([z]) => z === c)?.[1] ?? c}<Icon name="close" size={14} /></button>)}
          {s.clocks.length < MAX_CLOCKS && <select aria-label="Add a clock" value="" onChange={(e) => change({ clocks: [...s.clocks, e.target.value] })}><option value="">Add…</option>{PLACES.filter(([z]) => !s.clocks.includes(z)).map(([z, n]) => <option key={z} value={z}>{n}</option>)}</select>}
        </div>
      </Line>
      <Row name="Interface" words="mode terminal keyboard gui" note="Terminal mode has windows and menus. Keyboard only has no buttons at all. Alt+G changes it back."><Pick value={s.shell} of={SHELLS.map((m) => [m, MODES[m]] as const)} onPick={(shell) => change({ shell })} /></Row>
    </section>
  );
}

function Charts() {
  const s = useSettings();
  const look = useStore(chartLook, (l) => l);
  const set = (patch: Partial<ChartLook>) => setLook({ ...look, ...patch });
  const colour = (key: "up" | "down" | "background", token: string) => <>{look[key] && <Do onClick={() => set({ [key]: "" })}>Standard</Do>}<input type="color" value={look[key] || themeColor(token)} onChange={(e) => set({ [key]: e.target.value })} /></>;
  return (
    <>
      <section>
        <h2>A new chart</h2>
        <Row name="Time shown"><Pick value={s.chart.range} of={same(CHART_RANGES)} onPick={(range) => change({ chart: { ...s.chart, range } })} /></Row>
        <Row name="Type" words="candle line area"><Pick value={s.chart.type} of={CHART_TYPES.map((t) => [t, CHART_TYPE_LABELS[t]] as const)} onPick={(type) => change({ chart: { ...s.chart, type } })} /></Row>
      </section>
      <section>
        <h2>Every chart</h2>
        <Row name="Colour when the price rises" words="candle up green">{colour("up", "--chart-up")}</Row>
        <Row name="Colour when the price falls" words="candle down red">{colour("down", "--chart-down")}</Row>
        <Row name="Background" words="colour">{colour("background", "--bg")}</Row>
        <Row name="Volume bars"><Check on={look.volume} set={(volume) => set({ volume })} /></Row>
        <Row name="Lines across" words="grid"><Check on={look.gridH} set={(gridH) => set({ gridH })} /></Row>
        <Row name="Lines down" words="grid"><Check on={look.gridV} set={(gridV) => set({ gridV })} /></Row>
        <Row name="Price scale on the left"><Check on={look.leftScale} set={(leftScale) => set({ leftScale })} /></Row>
        <Row name="Buy and Sell buttons" note="For practice with simulated money."><Check on={look.trade} set={(trade) => set({ trade })} /></Row>
        <Line name="Standard look" note="Puts every chart colour and line back."><Do onClick={() => setLook(DEFAULT_LOOK)}>Reset charts</Do></Line>
      </section>
      <section>
        <h2>Charts side by side</h2>
        <Row name="Move the cross together" words="link crosshair"><Check on={s.link.crosshair} set={(crosshair) => change({ link: { ...s.link, crosshair } })} /></Row>
        <Row name="Show the same dates" words="link range"><Check on={s.link.range} set={(range) => change({ link: { ...s.link, range } })} /></Row>
        <Row name="Use the same candle length" words="link interval"><Check on={s.link.interval} set={(interval) => change({ link: { ...s.link, interval } })} /></Row>
      </section>
    </>
  );
}

const every = (n: number) => (n < 60 || n % 60 ? `${n} seconds` : n === 60 ? "1 minute" : `${n / 60} minutes`);
function Data() {
  const s = useSettings();
  const limit = (key: "capMb" | "retentionDays") => <input type="number" className="short" min={REC_BOUNDS[key][0]} max={REC_BOUNDS[key][1]} defaultValue={s.recorder[key]} onBlur={(e) => { const n = e.target.valueAsNumber; if (Number.isInteger(n) && n >= REC_BOUNDS[key][0] && n <= REC_BOUNDS[key][1]) change({ recorder: { ...s.recorder, [key]: n } }); else e.target.value = String(s.recorder[key]); }} />;
  return (
    <>
      <section>
        <h2>Where data comes from</h2>
        <Row name="Company data from the NSE website" words="india" note="Filings, holders, results dates and options of Indian companies."><Check on={s.nse} set={(nse) => change({ nse })} /></Row>
        <Line name="Is everything working?" words="sources status provider" note="Shows each source, and why one does not answer."><Do onClick={() => run("SOURCES")}>Data sources</Do></Line>
      </section>
      <section>
        <h2>Load again every</h2>
        {POLLS.map(([k, name]) => {
          const [low, high] = POLL_BOUNDS[k];
          const steps = [...new Set([low, 30, 60, 120, 300, high, s.poll[k]])].filter((n) => n >= low).sort((a, b) => a - b);
          return <Row key={k} name={name} words="refresh load again"><Pick value={String(s.poll[k])} of={steps.map((n) => [String(n), every(n)] as const)} onPick={(v) => change({ poll: { ...s.poll, [k]: Number(v) } })} /></Row>;
        })}
      </section>
      <section>
        <h2>Recorded trades</h2>
        <Row name="Most disk space" words="recorder" note="Megabytes. OpenTerm records only what you ask it to.">{limit("capMb")}</Row>
        <Row name="Keep for" words="recorder" note="Days.">{limit("retentionDays")}</Row>
      </section>
    </>
  );
}

function Keyboard({ onKeys }: { onKeys: () => void }) {
  const s = useSettings();
  const [sure, setSure] = useState(false);
  return (
    <>
      <section>
        <h2>Keyboard</h2>
        <Line name="Shortcuts" words="keys bindings" note="See them all and change them."><Do onClick={onKeys}>Change shortcuts</Do></Line>
        <Row name="Row numbers in price tables" note="Type a number and press Enter to open that row."><Pick value={s.rowNumbers} of={ROW_NUMBERS.map((r) => [r, { auto: "Only in Keyboard only mode", on: "Always", off: "Never" }[r]] as const)} onPick={(rowNumbers) => change({ rowNumbers })} /></Row>
        <Row name="Vim keys" note="For people who use the Vim editor. Leave it off if you do not know it."><Check on={s.vim} set={(vim) => change({ vim })} /></Row>
      </section>
      <section>
        <h2>Start over</h2>
        <Line name="Put every setting back" words="reset default" note="Your keys, lists, portfolio and alerts stay."><Do onClick={() => { if (sure) change({ ...DEFAULTS, shell: s.shell }); setSure(!sure); }}>{sure ? "Yes, put them back" : "Reset settings"}</Do></Line>
        <Line name="Help" words="guide learn"><Do onClick={() => run("HELP")}>Open the guide</Do></Line>
      </section>
    </>
  );
}

export interface SettingsPageProps {
  onKeys?: () => void;
  /** Opened from another screen: the part to show, the key it asked for, and whether to start the Zerodha login. */
  part?: Part;
  want?: string;
  login?: boolean;
}
export function SettingsPage({ onKeys, part: fixed, want, login }: SettingsPageProps) {
  const chosen = useStore(openPart, (p) => p);
  const [moved, setMoved] = useState(false);
  const part = fixed && !moved ? fixed : chosen;
  const [find, setFind] = useState("");
  const body = (p: Part) => {
    switch (p) {
      case "setup": return <Setup />;
      case "look": return <Look />;
      case "charts": return <Charts />;
      case "logins": return <LoginsPart now={login && !moved} />;
      case "ai": return <AiPart />;
      case "keys": return <KeysPart want={want} />;
      case "data": return <Data />;
      case "keyboard": return <Keyboard onKeys={onKeys ?? (() => openSearch("SETTINGS"))} />;
    }
  };
  return (
    <Frame testid="studio-settings" label="Settings" search="Search settings" none="No setting fits" names={NAMES} part={part} find={find} onFind={setFind} hits={PARTS.filter((p) => p !== "setup")} body={body}
      onPart={(p) => { setMoved(true); goPart(p); }} />
  );
}
export default SettingsPage;
