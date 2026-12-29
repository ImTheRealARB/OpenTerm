import type { TesterProps } from "../chart/guiParts";
import { fmtMetric } from "../bt/metricsFormat";
import { termProps } from "../gui/term";
import { dispatchPanelKey } from "../keys/panelKeys";
import { focusPanel } from "../state/workspace";
import { keepKeys } from "./actions";
import { Icon } from "./icons";
import { MenuButton } from "./Menu";

const VIEW: Record<string, string> = { CHART: "Overview", METRICS: "All figures", TRADES: "List of trades", CODE: "The rule", MC: "Monte Carlo", WF: "Walk-forward" };
/** [figure, name, glossary word, coloured by its sign]. */
const TILES: [string, string, string, boolean][] = [
  ["total_return", "Total return", "TOTAL RETURN", true], ["annual_return", "Return per year", "ANNUAL RETURN", true], ["max_drawdown", "Worst drop", "MAX DRAWDOWN", true],
  ["trade_count", "Trades", "TRADES", false], ["win_rate", "Winning trades", "WIN RATE", false], ["profit_factor", "Profit factor", "PROFIT FACTOR", false],
  ["sharpe", "Sharpe", "SHARPE", false], ["excess_return", "Against the benchmark", "VS BENCHMARK", true],
];

/** The head of an open backtest: its views as tabs, the numbers one looks at first, and what can be done with it. BT draws the view itself. */
export function Tester({ panelId, run, views, view, onView }: TesterProps) {
  const m = run.metrics;
  // Each button presses the panel's own key, so mouse and keyboard can never do different things.
  const key = (k: string) => () => {
    focusPanel(panelId);
    dispatchPanelKey(panelId, new KeyboardEvent("keydown", { key: k }));
  };
  return (
    <div className="st-bt" data-testid="tester-head" onKeyDown={keepKeys}>
      <div className="st-sub" role="tablist" aria-label="Backtest views">
        {views.map((v) => <button key={v} type="button" role="tab" aria-selected={v === view} onClick={() => onView(v)}>{VIEW[v] ?? v}</button>)}
        <span className="st-fill" />
        <button type="button" className="st-link" title="Shuffles the order of the trades many times, to see how much of the result was luck" onClick={key("m")}>Monte Carlo test</button>
        <button type="button" className="st-link" title="Splits the time into windows, to see if the rule worked in each" onClick={key("w")}>Walk-forward test</button>
        <button type="button" className="st-link" title="Runs the same command again with new prices" onClick={key("r")}>Run again</button>
        <MenuButton label="Save as a file" className="st-name" dense sections={() => [{ items: [
          { label: "This table (CSV)", run: key("e") }, { label: "Report (PDF)", run: key("d") }, { label: "Workbook (Excel)", run: key("b") },
          ...(run.rule ? [{ label: "Pine script", run: key("p") }, { label: "MQL5 script", run: key("q") }] : []),
        ] }]}>
          Save as <Icon name="caret" size={16} />
        </MenuButton>
      </div>
      {view === "CHART" && (
        <div className="st-tiles">
          {TILES.map(([k, name, term, signed]) => (
            <div key={k} data-metric={k}><span {...termProps(term, true)}>{name}</span><b className={signed && m[k] ? (m[k]! > 0 ? "up" : "down") : ""}>{fmtMetric(k, m[k])}</b></div>
          ))}
        </div>
      )}
    </div>
  );
}
