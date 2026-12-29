import { useMemo, useState } from "react";
import { commandInputRef, CommandLine, type SearchLook } from "../components/CommandLine";
import { Icon } from "./icons";
import { KINDS, kindOf, shows, type Kind } from "./searchKinds";

/** The search box: the ordinary command line, with a choice of kinds and richer rows. Alt+Left / Alt+Right change the kind from the keyboard. */
export function Search() {
  const [kind, setKind] = useState<Kind>("All");
  const look = useMemo<SearchLook>(
    () => ({
      limits: { FUNCTIONS: kind === "Screens" ? 8 : 4, SECURITIES: kind === "All" ? 8 : 30 },
      only: (s) => shows(kind, s),
      row: (s, bold) => {
        const sec = s.kind === "SEC" || s.kind === "RECENT";
        return (
          <>
            {sec ? <i className="st-logo">{s.value.replace(/[^A-Z0-9]/gi, "").slice(0, 1)}</i> : <span className="st-ac-i"><Icon name={s.kind === "FUNC" ? "grid" : "search"} size={22} /></span>}
            <span className="st-ac-c">{bold(s.value)}</span>
            <span className="st-ac-n">{bold(s.hit ? (s.hit.name ?? "") : s.label)}</span>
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
    </div>
  );
}
