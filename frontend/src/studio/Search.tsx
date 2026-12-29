import { useMemo, useState } from "react";
import { commandInputRef, CommandLine, type SearchLook } from "../components/CommandLine";
import type { Suggestion } from "../command/cmdExtras";
import { FUNCTIONS } from "../functions/registry";
import { currentView, workspace } from "../state/workspace";
import { run } from "./actions";
import { findScreens, fnOf } from "./families";
import { Icon, type IconName } from "./icons";
import { mainId } from "./state";
import { KINDS, kindOf, shows, type Kind } from "./searchKinds";

/** The screens for the last word typed, by their plain names. After a company ("AAPL fin") only screens about one company; those need one otherwise. */
function screens(token: string): Suggestion[] {
  const [first, second] = (commandInputRef.current?.value ?? "").trim().split(/\s+/);
  const after = !!second && !/^[1-9]:$/.test(first);
  const symbol = after || !!currentView(workspace.get().panels[mainId()]).security;
  return findScreens(token, (fn) => FUNCTIONS.get(fn)?.title ?? "")
    .filter((s) => (after ? s.needsSymbol : !s.needsSymbol || symbol))
    .slice(0, 24)
    .map((s) => ({ value: s.run, label: s.label === (s.part ?? s.app) ? s.label : `${s.label} · ${s.part ?? s.app}`, kind: "FUNC" as const, icon: s.icon }));
}

/** What the empty box offers before there are recent companies: one click each, and an example of what can be typed. */
const STARTERS: [string, string, IconName][] = [
  ["AAPL GP", "Chart of Apple", "candles"], ["RELIANCE.NS GP", "Chart of Reliance, India", "candles"], ["AAPL GP 5Y VS MSFT", "Apple against Microsoft, 5 years", "trend"],
  ["MOV", "Biggest movers today", "indicators"], ["EQS", "Find stocks by rules", "radar"], ["N TOP", "Top news", "news"],
];

/** The search box: the ordinary command line, with a choice of kinds and richer rows. Alt+Left / Alt+Right change the kind from the keyboard. */
export function Search() {
  const [kind, setKind] = useState<Kind>("All");
  const look = useMemo<SearchLook>(
    () => ({
      limits: { FUNCTIONS: kind === "Screens" ? 8 : 4, SECURITIES: kind === "All" ? 8 : 30 },
      only: (s) => shows(kind, s),
      screens,
      words: { FUNCTIONS: "Screens", SECURITIES: "Companies and markets" },
      row: (s, bold) => {
        const sec = s.kind === "SEC" || s.kind === "RECENT";
        return (
          <>
            {sec ? <span className="st-ac-i"><Icon name="candles" size={22} /></span> : <span className="st-ac-i"><Icon name={(s.icon as IconName | undefined) ?? "search"} size={22} /></span>}
            <span className="st-ac-c">{bold(fnOf({ label: "", run: s.value }))}</span>
            <span className="st-ac-n">{s.kind === "NL" ? "Press Enter to open this" : bold(s.hit ? (s.hit.name ?? "") : s.label)}</span>
            <span className="st-ac-x">{s.kind === "FUNC" ? "Screen" : s.kind === "RECENT" ? "Recent" : s.hit ? [kindOf(s.hit.type)?.replace(/s$/, "").replace("Indice", "Index") ?? s.hit.type, s.hit.exchange].filter(Boolean).join(" · ") : ""}</span>
          </>
        );
      },
    }),
    [kind],
  );
  return (
    <div
      className="st-search-b"
      onBlur={() => setKind("All")} // every search starts with everything; a hidden "Funds" from last time would look like missing results
      onKeyDown={(e) => {
        if (!e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
        e.preventDefault(); // Alt+Left is also the browser's "back"
        e.stopPropagation();
        setKind(KINDS[(KINDS.indexOf(kind) + (e.key === "ArrowRight" ? 1 : KINDS.length - 1)) % KINDS.length]);
      }}
    >
      <div className="st-search-i"><Icon name="search" size={24} /><CommandLine look={look} /></div>
      <div className="st-kinds" role="group" aria-label="Kind (Alt+Left, Alt+Right)">
        {KINDS.map((k) => (
          // mousedown, not click: the box shows only while its input has the focus, and a click would take the focus away.
          <button key={k} type="button" tabIndex={-1} aria-pressed={k === kind} onMouseDown={(e) => { e.preventDefault(); setKind(k); commandInputRef.current?.focus(); }}>{k}</button>
        ))}
      </div>
      <p className="st-run st-dim">Press Enter to run this.</p>{/* only while something is typed that no row fits (studio.css) */}
      {/* Shown by the stylesheet while the field is empty and there is no list (studio.css, .st-try). */}
      <div className="st-try">
        {STARTERS.map(([cmd, text, icon]) => (
          <button key={cmd} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { commandInputRef.current?.blur(); run(cmd); }}><Icon name={icon} size={22} /><span>{text}</span><i className="st-code">{cmd}</i></button>
        ))}
      </div>
    </div>
  );
}
