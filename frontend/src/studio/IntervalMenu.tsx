import { INTERVAL_CHOICES, withInterval } from "../functions/gpArgs";
import { replaceView } from "../state/workspace";
import type { ChartType } from "../chart/chartTypes";
import { INTERVAL_ROWS } from "./labels";
import { MenuButton } from "./Menu";

/**
 * The candle length: one row per unit, one small button per length, so all twenty fit in view without a long list.
 * The button shows the length in use, also when OpenTerm picked it ("Auto" on its own would not say what one is looking at).
 */
export function IntervalMenu({ id, chosen, label, defaults }: { id: number; chosen: string; label: string; defaults: { range: string; type: ChartType } }) {
  const button = (token: string, text: string, close: () => void) => {
    const name = INTERVAL_CHOICES.find((c) => c[1] === token)![0];
    return (
      <button
        key={token} type="button" role="menuitem" aria-label={name} title={name} className={"st-iv" + (token === chosen ? " on" : "")} data-autofocus={token === chosen || undefined}
        onClick={() => { close(); replaceView(id, (x) => ({ ...x, args: withInterval(x.args, token, defaults) })); }}
      >{text}</button>
    );
  };
  return (
    <MenuButton
      label="Candle length" className="st-b st-txt" testid="studio-interval" caret
      body={(close) => (
        <div className="st-ivs">
          {INTERVAL_ROWS.map(([unit, tokens]) => (
            <div key={unit}><b>{unit}</b>{tokens.map(([token, text]) => button(token, text, close))}</div>
          ))}
          <div><b>Auto</b>{button("", "Fits the dates shown", close)}</div>
        </div>
      )}
    >
      {label}
    </MenuButton>
  );
}
