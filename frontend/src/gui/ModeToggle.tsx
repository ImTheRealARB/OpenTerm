import { Fragment } from "react";
import { setShell, settingsStore } from "../settings/runtime";
import { SHELL_LABELS, SHELLS, type Shell } from "../settings/schema";
import { useStore } from "../state/store";
import { chromeKeyDown, focusCommandLine } from "./chrome";

/**
 * "KEYBOARD ONLY | TERMINAL" control in the status bar: the current shell is highlighted, clicking the other one switches
 * and saves it like any setting (`setShell` -> settings store -> localStorage mirror -> server). Keyboard users
 * have the `toggleMode` binding (Alt+G) and `SETTINGS MODE KEYBOARD|TERMINAL`; the buttons also work with Tab + Enter in Terminal mode.
 */
export function ModeToggle() {
  const shell = useStore(settingsStore, (s) => s.shell);
  const button = (m: Shell) => (
    <button
      type="button"
      data-testid={`mode-${m}`}
      className={"mt-btn" + (shell === m ? " on" : "")}
      aria-pressed={shell === m}
      onClick={() => {
        if (shell !== m) setShell(m);
        focusCommandLine();
      }}
    >
      {SHELL_LABELS[m]}
    </button>
  );
  return (
    <span className="mode-toggle" role="group" aria-label="Interface mode" onKeyDown={chromeKeyDown}>
      {SHELLS.map((m, i) => (
        <Fragment key={m}>
          {i > 0 && <span className="dim">|</span>}
          {button(m)}
        </Fragment>
      ))}
    </span>
  );
}
