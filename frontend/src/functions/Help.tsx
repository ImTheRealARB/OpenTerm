import { useGuiView } from "../chart/guiParts";
import { chromeKeyDown } from "../gui/chrome";
import { showWelcome, startTour } from "../gui/onboarding";
import { settingsStore } from "../settings/runtime";
import { useStore } from "../state/store";
import { FUNCTIONS, FUNCTION_LIST, type FunctionProps } from "./registry";

export default function Help({ panelId, args }: FunctionProps) {
  const Page = useGuiView("help"); // GUI mode has a page of its own
  const terminal = useStore(settingsStore, (s) => s.shell === "terminal"); // the tour and the welcome card explain that mode's frame
  const code = args[0]?.toUpperCase();
  if (code) {
    const def = FUNCTIONS.get(code);
    if (!def) return <div className="err">UNKNOWN FUNCTION: {code}</div>;
    return (
      <div>
        <h2>
          {def.code} — {def.title.toUpperCase()}
        </h2>
        <div>USAGE: {def.needsSecurity ? "<SECURITY> " : ""}{def.code} {def.argsSchema ?? ""}</div>
      </div>
    );
  }
  if (Page) return <Page panelId={panelId} args={args} />;
  return (
    <div>
      <h2>FUNCTIONS</h2>
      {terminal && (
        <div data-testid="help-gui-line" onKeyDown={chromeKeyDown}>
          TERMINAL MODE: <button type="button" className="gw-link" onClick={startTour}>Take the tour</button> ·{" "}
          <button type="button" className="gw-link" onClick={showWelcome}>Show welcome card</button> · ? ON A PANEL EXPLAINS IT (ALT+H)
        </div>
      )}
      <div className="dim">GRAMMAR: [N:] &lt;SECURITY&gt; [MARKET] &lt;FUNCTION&gt; [ARGS] | &lt;FUNCTION&gt; [ARGS]. SHIFT+ENTER = NEW PANEL. ? = SHORTCUTS.</div>
      <table className="t">
        <colgroup>
          <col style={{ width: 80 }} />
          <col />
        </colgroup>
        <tbody>
          {FUNCTION_LIST.map((f) => (
            <tr key={f.code}>
              <td className="acc">{f.code}</td>
              <td>{f.title.toUpperCase()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
