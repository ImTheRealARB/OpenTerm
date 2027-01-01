import { useStudio } from "../settings/runtime";
import { plainHeading } from "./plainHeading";

/**
 * The row of numbered tabs inside a panel ("1 GAINERS  2 LOSERS"). One look and one behaviour for every panel that has views:
 * the number is the key that opens the tab, and a click does the same (these rows used to be plain text the mouse could not use).
 * GUI mode draws the words alone and names the key in the tip.
 */
export function TabRow<K extends string>({ tabs, active, onPick, extra, testId }: {
  tabs: readonly (readonly [K, string])[];
  active: K | undefined;
  onPick: (id: K) => void;
  /** A one-off tab that has no number (FIL: a form typed by hand). Always shown as the active one. */
  extra?: string;
  testId?: string;
}) {
  const words = useStudio();
  return (
    <div className="tabs" role="tablist" data-testid={testId}>
      {tabs.map(([id, label], i) => (
        <span
          key={id}
          role="tab"
          title={words ? `Key ${i + 1}` : undefined}
          aria-selected={id === active}
          className={id === active ? "on" : undefined}
          onMouseDown={(e) => e.preventDefault()} // keep the keyboard focus where it is, so the panel's keys go on working
          onClick={() => onPick(id)}
        >
          {words ? plainHeading(label) : <><i>{i + 1}</i> {label}</>}
        </span>
      ))}
      {extra && <span role="tab" aria-selected className="on">{extra}</span>}
    </div>
  );
}
