import type { ReactNode } from "react";
import { CHART_TYPE_LABELS } from "../chart/chartTypes";
import { FONT_PRESETS } from "../settings/fontPresets";
import { settingsStore, updateSettings } from "../settings/runtime";
import { AI_MODEL_CHOICES, AI_PROVIDERS, CHART_RANGES, CHART_TYPES, POLL_BOUNDS, SHELLS, STARTUPS, type PollKey, type Settings } from "../settings/schema";
import { THEMES } from "../settings/themes";
import { useStore } from "../state/store";
import { keepKeys, openSearch, run } from "./actions";
import { MODES, NUMBER_STYLES, numberStyle } from "./labels";

const THEME_WORDS: Record<Settings["theme"], string> = { amber: "Amber on black", green: "Green on black", white: "White on black, high contrast", light: "Light" };
const POLLS: [PollKey, string][] = [["news", "News"], ["movers", "Biggest movers"], ["crypto", "Crypto prices"]];

/** One setting: its name, what it does when the name does not say it, and its control. */
function Row({ name, note, children }: { name: string; note?: string; children: ReactNode }) {
  return <label className="st-row"><div><b>{name}</b>{note && <span>{note}</span>}</div>{children}</label>;
}

/** A list of choices. A value that is not among them (typed as a command) is listed too, so the control never shows a wrong one. */
function Pick<T extends string>({ value, of, onPick }: { value: T; of: readonly (readonly [T, string])[]; onPick: (v: T) => void }) {
  return (
    <select value={value} onChange={(e) => onPick(e.target.value as T)}>
      {!of.some(([v]) => v === value) && <option value={value}>{value}</option>}
      {of.map(([v, word]) => <option key={v} value={v}>{word}</option>)}
    </select>
  );
}

/**
 * The settings of the GUI shell: the same settings as the SETTINGS panel of the other modes, in plain words, with a control for each.
 * `onKeys` shows that panel, because it also changes the keyboard shortcuts. A change applies at once and is saved.
 */
export function SettingsPage({ onKeys }: { onKeys: () => void }) {
  const s = useStore(settingsStore, (x) => x);
  const set = (patch: Partial<Settings>) => updateSettings((x) => ({ ...x, ...patch }));
  const same = <T extends string>(list: readonly T[]) => list.map((x) => [x, x] as const);
  const check = (on: boolean, change: (on: boolean) => void) => <input type="checkbox" checked={on} onChange={(e) => change(e.target.checked)} />;
  return (
    <div className="st-doc" data-testid="studio-settings" onKeyDown={keepKeys}>
      <section>
        <h2>Look</h2>
        <Row name="Theme"><Pick value={s.theme} of={THEMES.map((t) => [t, THEME_WORDS[t]] as const)} onPick={(theme) => set({ theme })} /></Row>
        <Row name="Font for numbers and codes"><Pick value={s.font} of={FONT_PRESETS.map((f) => [f.name, f.name ? f.label : "Standard (default)"] as const)} onPick={(font) => set({ font })} /></Row>
        <Row name="Number style"><Pick value={numberStyle(s.numberFormat)} of={NUMBER_STYLES.map((n) => [n.id, n.id] as const)} onPick={(id) => { const n = NUMBER_STYLES.find((x) => x.id === id); if (n) set({ numberFormat: n.format }); }} /></Row>
        <Row name="Interface" note="Terminal mode has windows and menus. Keyboard only has no buttons at all."><Pick value={s.shell} of={SHELLS.map((m) => [m, MODES[m]] as const)} onPick={(shell) => set({ shell })} /></Row>
      </section>
      <section>
        <h2>Start and charts</h2>
        <Row name="Open at the start"><Pick value={s.startup} of={STARTUPS.map((x) => [x, x === "home" ? "Home page" : "What was open last"] as const)} onPick={(startup) => set({ startup })} /></Row>
        <Row name="Dates shown on a new chart"><Pick value={s.chart.range} of={same(CHART_RANGES)} onPick={(range) => set({ chart: { ...s.chart, range } })} /></Row>
        <Row name="Type of a new chart"><Pick value={s.chart.type} of={CHART_TYPES.map((t) => [t, CHART_TYPE_LABELS[t]] as const)} onPick={(type) => set({ chart: { ...s.chart, type } })} /></Row>
      </section>
      <section>
        <h2>Data</h2>
        <Row name="Company data from the NSE website" note="Filings, holders, results dates and options of Indian companies.">{check(s.nse, (nse) => set({ nse }))}</Row>
        {POLLS.map(([k, name]) => {
          const [low, high] = POLL_BOUNDS[k];
          const steps = [...new Set([low, 30, 60, 120, 300, high, s.poll[k]])].filter((n) => n >= low).sort((a, b) => a - b);
          return <Row key={k} name={`${name}: load again every`}><Pick value={String(s.poll[k])} of={steps.map((n) => [String(n), n < 60 ? `${n} seconds` : n % 60 ? `${n} seconds` : n === 60 ? "1 minute" : `${n / 60} minutes`] as const)} onPick={(v) => set({ poll: { ...s.poll, [k]: Number(v) } })} /></Row>;
        })}
        <div className="st-row"><div><b>Keys for more data</b><span>OpenTerm works without any. A key of your own unlocks more sources.</span></div><button type="button" className="st-pill" onClick={() => run("APIKEYS")}>API keys</button></div>
      </section>
      <section>
        <h2>AI</h2>
        <Row name="Service"><Pick value={s.ai.provider} of={same(AI_PROVIDERS)} onPick={(provider) => set({ ai: { ...s.ai, provider } })} /></Row>
        <Row name="Model"><Pick value={s.ai.model} of={same(AI_MODEL_CHOICES as readonly string[])} onPick={(model) => set({ ai: { ...s.ai, model } })} /></Row>
        <Row name="Let it read web pages" note="Strangers write these pages and can mislead it.">{check(s.ai.web, (web) => set({ ai: { ...s.ai, web } }))}</Row>
        <Row name="Keep questions and answers" note="Only on this computer, with keys removed.">{check(s.ai.storeText, (storeText) => set({ ai: { ...s.ai, storeText } }))}</Row>
      </section>
      <section>
        <h2>Keyboard</h2>
        <div className="st-row"><div><b>Shortcuts</b><span>See them all and change them.</span></div><button type="button" className="st-pill" onClick={onKeys}>Change shortcuts</button></div>
        <div className="st-row"><div><b>Clocks</b><span>{s.clocks.join(", ")}</span></div><button type="button" className="st-pill" onClick={() => openSearch(`SETTINGS CLOCKS ${s.clocks.join(" ")}`)}>Change clocks</button></div>
      </section>
    </div>
  );
}
