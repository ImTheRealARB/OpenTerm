import type { ReactNode } from "react";
import { useGuiShell, useStudio } from "../settings/runtime";
import { sourceOf } from "./plainSource";

/**
 * One consistent look for a panel that has no rows to show yet (both modes).
 *
 *   loading  waiting for the first answer          "LOADING AAPL 1Y…"
 *   empty    the answer came back with nothing     "NO HEADLINES"  + a hint saying what to do next
 *   error    the request failed                    "ERR: …"        (keep the source and age in the text: never fake data)
 *   stale    data shown is old                     "STALE: …"
 *
 * `hint` is the next step for the user, e.g. "Add one: WL ADD AAPL" or "Press F5 to retry". It is plain text
 * so it reads the same in Keyboard only and Terminal mode. Rendering only: it fetches nothing and holds no state.
 *
 * Terminal mode only (Keyboard only output is unchanged): an error / stale note also gets
 *   - one plain-English line under the exact message (`plain` overrides the automatic one), and
 *   - buttons: `actions` (e.g. "Try AAPL") and, when the panel passes `onRetry`, a "Retry" button.
 * The exact error text, source and age always stay as given.
 */
export type NoteKind = "loading" | "empty" | "error" | "stale";

export interface NoteAction {
  label: string;
  onClick: () => void;
}

/** Text of a message that is made of strings only (anything with elements gives ""). */
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return "";
}

/**
 * One plain sentence for an ERR / STALE note, from its exact text. Pure, and deliberately general: it names the
 * source when the text does, and says whether the app will try again by itself.
 */
export function plainLine(kind: NoteKind, text: string): string | null {
  if (kind !== "error" && kind !== "stale") return null;
  const t = text.toUpperCase();
  if (t.includes("KEY REQUIRED")) return "This needs a free API key. Open API keys to add one; everything else works without it.";
  if (t.includes("NO DATA") || t.includes("NOT FOUND")) return "The data source returned nothing for that. It may not carry it, or there is a gap right now: press Retry, or try another name or range.";
  const source = /\b(YAHOO|NASDAQ|SEC|FRED|COINGECKO|BINANCE|BING|GDELT|TREASURY|BLS|BEA|STOOQ|OPENROUTER)\w*/i.exec(text)?.[0];
  const who = source ? (sourceOf(source) ?? source[0].toUpperCase() + source.slice(1).toLowerCase()) : "The data source";
  const age = /(\d+\s*(?:s|sec|m|min|h|hr|d)\b)\s*OLD/i.exec(text)?.[1];
  if (kind === "stale") return `${who} is slow to answer. ${age ? `Data shown is ${age} old. ` : "Data shown is out of date. "}It retries on its own.`;
  // "AAPL: THESE BARS CARRY NO OPEN INTEREST" or "USAGE: ..." is an answer, and waiting does not change it. Only a real failure gets this line.
  if (!/DOWN|TIMED|TIMEOUT|UNAVAILABLE|FAILED|FAILURE|HTTP|CONNECT|NETWORK|BLOCKED|REACH|REFUSED|LIMIT|BUSY|\b(403|429|5\d\d)\b/.test(t)) return null;
  return `${who} isn't answering right now. ${age ? `Data shown is ${age} old. ` : ""}It retries on its own.`;
}

/**
 * GUI, "empty" note with a hint: the message keeps only its first sentence ("NO WATCHLISTS."), because the rest repeats the
 * hint below it ("WL NAME ADD AAPL MSFT CREATES ONE." next to "Create one: WL TECH ADD ..."). Null = show the message as is.
 */
export function emptyHeadline(text: string): string | null {
  const first = /^[^.]+\./.exec(text.trim())?.[0];
  return first && first.length < text.trim().length ? first : null;
}

/**
 * GUI mode: a hint without the sentences that only tell a command to type or a key to press ("Create it: WL TECH ADD AAPL, or press A."),
 * because that mode has a button for it. A hint that is nothing but a command stays when the note has no button: a dead end helps nobody.
 */
export function withoutCommands(hint: string, hasButton: boolean): string {
  const rest = hint.split(/(?<=\.)\s+/).filter((s) => !/\bTerminal mode\b|\b(Create|Add|Start|Run|Save|Type|Fix)\b[^.]*[A-Z]{2,} [A-Z]{2,}|\bpress [A-Z]\b|^ALRT /.test(s)).join(" ");
  return rest || (hasButton ? "" : hint);
}

export function PanelNote({
  kind,
  children,
  hint,
  plain,
  actions,
  onRetry,
  compact,
}: {
  kind: NoteKind;
  children: ReactNode;
  hint?: ReactNode;
  plain?: ReactNode;
  actions?: NoteAction[];
  onRetry?: () => void;
  /** One line above a table that is there: only a part of it failed (GUI mode; the other modes draw every note the same). */
  compact?: boolean;
}) {
  const gui = useGuiShell();
  const studio = useStudio();
  const line = gui ? (plain ?? plainLine(kind, textOf(children))) : null;
  // GUI: every panel has a Refresh button, so a hint that only says "press F5" is a key legend, not help. Keyboard only keeps it.
  const typed = studio && typeof hint === "string" ? withoutCommands(hint, !!actions?.length) : hint;
  const shownHint = gui && typeof typed === "string" ? typed.split(/(?<=\.)\s+/).filter((sentence) => !/\bF5\b/i.test(sentence)).join(" ") : typed;
  const buttons: NoteAction[] = gui ? [...(actions ?? []), ...(onRetry && (kind === "error" || kind === "stale") ? [{ label: "Retry", onClick: onRetry }] : [])] : [];
  const headline = gui && kind === "empty" && shownHint ? emptyHeadline(textOf(children)) : null;
  return (
    // role=status lets screen readers announce the change; data-kind lets e2e tests assert the state without
    // depending on the wording.
    <div className={`pnote pnote-${kind}${compact ? " pnote-row" : ""}`} role="status" data-kind={kind}>
      <div className="pnote-msg">{headline ?? children}</div>
      {shownHint != null && shownHint !== "" && <div className="pnote-hint">{shownHint}</div>}
      {line && <div className="pnote-plain">{line}</div>}
      {buttons.length > 0 && (
        <div className="pnote-actions">
          {buttons.map((a) => (
            <button key={a.label} type="button" data-testid="note-action" onClick={a.onClick}>
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
