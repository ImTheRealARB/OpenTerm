import type { FunctionProps } from "../functions/registry";
import { openDialog } from "./Dialog";
import { Icon, type IconName } from "./icons";
import { openSide } from "./state";
import { keepKeys, openSearch, run } from "./actions";

/** What a new user does first, in the order it is useful. Every row does the thing it names, so nobody has to go and look for the button. */
const START: { icon: IconName; what: string; how: string; button: string; go: () => void }[] = [
  { icon: "search", what: "Open a company", how: "Start typing anywhere: a name, a ticker, or a question like “apple 5 years”.", button: "Search", go: () => openSearch() },
  { icon: "indicators", what: "Study the chart", how: "Add an average or another indicator, or draw on the chart with the tools on the left.", button: "Indicators", go: () => openDialog.set(() => ({ kind: "indicators" })) },
  { icon: "watchlist", what: "Follow prices", how: "A watchlist keeps the prices you care about beside the chart.", button: "Watchlist", go: () => openSide("watch") },
  { icon: "alert", what: "Be told when something happens", how: "Set an alert on a price, a daily move or a word in the news.", button: "New alert", go: () => openDialog.set(() => ({ kind: "alert" })) },
  { icon: "ticket", what: "Practise trading", how: "Buy and sell with simulated money. OpenTerm never sends a real order.", button: "Paper trading", go: () => run("ORD") },
  { icon: "spark", what: "Ask a question", how: "The AI looks up prices, filings and news, and shows where each number came from.", button: "Ask AI", go: () => run("AI") },
];

const KEYS: [string, string][] = [
  ["Ctrl+K", "Search for anything"], ["Ctrl+Z", "Undo on the chart"], ["Alt+W", "Close the tab or panel"], ["F5", "Load the data again"], ["Ctrl+S", "Save the layout"], ["Alt+G", "Change the interface mode"],
];

/** The words OpenTerm puts beside data, so that a reader knows how far to trust a number. */
const WORDS: [string, string][] = [
  ["Stale", "The source did not answer, so this is the last known number. Its age is beside it."],
  ["Key required", "This source needs a free or paid key of your own. Add it under API keys."],
  ["Test data", "Sample numbers, not the market. You see this only when OpenTerm was started for testing."],
  ["Ungrounded", "The AI answered without looking anything up. Do not rely on it."],
];

/** The help of the GUI shell. The full list of functions and the shortcuts are the tabs beside it. */
export function HelpPage(_: FunctionProps) {
  return (
    <div className="st-doc" data-testid="studio-help" onKeyDown={keepKeys}>
      <section>
        <h2>Start here</h2>
        {START.map((s) => (
          <div key={s.what} className="st-row">
            <Icon name={s.icon} size={24} />
            <div><b>{s.what}</b><span>{s.how}</span></div>
            <button type="button" className="st-pill" onClick={s.go}>{s.button}</button>
          </div>
        ))}
      </section>
      <section>
        <h2>Useful keys</h2>
        <div className="st-keys">{KEYS.map(([k, what]) => <div key={k}><kbd>{k}</kbd><span>{what}</span></div>)}</div>
      </section>
      <section>
        <h2>Words beside the numbers</h2>
        <dl>{WORDS.map(([w, what]) => <div key={w}><dt>{w}</dt><dd>{what}</dd></div>)}</dl>
      </section>
      <section>
        <h2>Codes</h2>
        <p>Every screen has a short code, shown in amber. Type it in the search to get there faster: <button type="button" className="st-link" onClick={() => run("AAPL FA")}>AAPL FA</button> opens Apple’s accounts, <button type="button" className="st-link" onClick={() => run("MOV")}>MOV</button> the biggest movers. You never need a code: every screen is also under All apps.</p>
        <p>Data may be delayed. Nothing here is investment advice.</p>
      </section>
    </div>
  );
}
