/**
 * The small-print lines under a table (method, units, what is missing). Repeated lines print once. Terminal mode shows the first two and folds
 * the rest behind a button, because some panels have more than ten and they used to cover half the table; Keyboard only mode prints them all.
 */
import { useState } from "react";
import { useGuiShell } from "../settings/runtime";

const SHOWN = 2;

export function Notes({ lines }: { lines: readonly (string | null | undefined)[] }) {
  const gui = useGuiShell();
  const [open, setOpen] = useState(false);
  const all = [...new Set(lines.filter((l): l is string => !!l))];
  if (!all.length) return null;
  const folded = gui && !open && all.length > SHOWN + 1; // a button that hides a single line would take the room of that line
  return (
    <div className="notes dim" data-testid="notes">
      {(folded ? all.slice(0, SHOWN) : all).map((n) => (
        <div key={n} className="summary">{n}</div>
      ))}
      {gui && all.length > SHOWN + 1 && (
        <button type="button" className="notes-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show fewer notes" : `${all.length - SHOWN} more notes`}
        </button>
      )}
    </div>
  );
}
