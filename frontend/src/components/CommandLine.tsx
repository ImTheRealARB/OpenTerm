import { splitHit } from "../command/hit";
import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { execute, statusMsg } from "../command/execute";
import { needsNatural } from "../command/nlRun";
import type { Suggestion, Ui } from "../command/cmdExtras";
import { fuzzyRank } from "../command/fuzzy";
import { defaultLimits, expand, groupSuggestions, moreLabel, sectorWord, type Group, type Limits } from "../command/groupSuggestions";
import { history } from "../command/history";
import { layoutList, refreshLayouts } from "../command/layouts";
import { refreshWatchlists, watchlistList } from "../command/watchlists";
import { matchSources, srcToken } from "../command/srcArg";
import { sources as sourcesStore } from "../net/sources";
import { TWINS } from "../functions/aliases";
import { FUNCTION_LIST, FUNCTIONS, loadModule } from "../functions/registry";
import { marketApi, prefetch } from "../net/marketApi";
import type { SearchHit } from "../net/types";
import { keyDown, keyEchoed } from "../perf/metrics";
import type { VimMode, VimState } from "../command/vim";
import { settingsStore, useGuiShell } from "../settings/runtime";
import { useStore } from "../state/store";


const SEARCH_DEBOUNCE_MS = 80;

// Vim editing is opt-in, so its key logic is a lazy chunk loaded when the setting is turned on.
const VIM_INSERT: VimState = { mode: "insert", pending: "" };
let vimMod: typeof import("../command/vim") | null = null;

type Extras = typeof import("../command/cmdExtras");
let extrasMod: Extras | null = null;

export const commandInputRef: { current: HTMLInputElement | null } = { current: null };
const prefillRef: { current: ((text: string) => void) | null } = { current: null };
const vimInsertRef: { current: (() => void) | null } = { current: null };

/** Vim mode: back to insert mode (the focus-command key calls it, also when the line is already focused in normal mode). */
export function vimInsertMode(): void {
  vimInsertRef.current?.();
}

/** Puts text in the command line, focuses it and shows its suggestions (Ctrl+O: "LAYOUT LOAD "). */
export function prefillCommand(text: string): void {
  prefillRef.current?.(text);
}

/** LAYOUT and its twins (MONITOR): the words that take a saved-layout name. Built from `TWINS` so a new twin needs no edit here. */
const LAYOUT_WORDS = ["LAYOUT", ...Object.keys(TWINS).filter((t) => TWINS[t] === "LAYOUT")].join("|");
/** `LAYOUT [SAVE|LOAD|DEL] <name>` (or MONITOR): the partial name, else null. */
const LAYOUT_ARG = new RegExp(String.raw`^\s*(?:[1-9]\s*:\s*)?(?:${LAYOUT_WORDS})\s+(?:(?:SAVE|LOAD|DEL|DELETE)\s+)?(\S*)$`, "i");

function layoutSuggestions(token: string): Suggestion[] {
  const names = layoutList.get() ?? [];
  const ranked = token ? fuzzyRank(token, names, (l) => l.name, 10) : names.slice(0, 10);
  return ranked.map((l) => ({ value: l.name, label: `${l.panels} PANELS`, kind: "LAYOUT" }));
}

/** `WL <name>` or `WL DEL <name>` (optionally after a security): the partial list name, else null. */
const WL_ARG = /^\s*(?:[1-9]\s*:\s*)?(?:\S+\s+)?WL\s+(?:(?:DEL|DELETE)\s+)?(\S*)$/i;

function watchlistSuggestions(token: string): Suggestion[] {
  const lists = watchlistList.get() ?? [];
  const ranked = token ? fuzzyRank(token, lists, (l) => l.name, 10) : lists.slice(0, 10);
  return ranked.map((l) => ({ value: l.name, label: `${l.count} SYMBOLS`, kind: "LIST" }));
}

/** `SRC=<partial>`: provider names from /api/sources (polled by the status bar), so the pin can be picked, not remembered. */
function sourceSuggestions(partial: string): Suggestion[] {
  const all = (sourcesStore.get()?.providers ?? []).map((p) => ({ name: p.name, label: p.label || p.name }));
  return matchSources(partial, all).map((s) => ({ value: `SRC=${s.name.toUpperCase()}`, label: s.label, kind: "ARG" }));
}

/** The token under the cursor (always the last one) and whether it sits in the security slot. */
function lastToken(text: string): { token: string; securitySlot: boolean } {
  const tokens = text.trimStart().split(/\s+/);
  const token = tokens[tokens.length - 1] ?? "";
  const securitySlot = tokens.length === 1 || (tokens.length === 2 && /^[1-9]:$/.test(tokens[0]));
  return { token: /^[1-9]:$/.test(token) ? "" : token, securitySlot };
}

function functionSuggestions(token: string): Suggestion[] {
  return fuzzyRank(token, FUNCTION_LIST, (f) => `${f.code} ${f.title}`, 8).map((f) => ({
    value: f.code,
    label: f.title,
    kind: "FUNC",
  }));
}

/** Merges the three sources. Short tokens that prefix a function code list functions first. */
function merge(token: string, securitySlot: boolean, hits: SearchHit[] = [], most = 6, screens = functionSuggestions): Suggestion[] {
  if (!token) return [];
  const fns = screens(token);
  if (!securitySlot) return fns;
  const recent = fuzzyRank(token, history.recentSecurities(), (s) => s, 4).map<Suggestion>((s) => ({
    value: s,
    label: "recent",
    kind: "RECENT",
  }));
  const seen = new Set(recent.map((r) => r.value));
  const secs = hits
    .filter((h) => !seen.has(h.symbol))
    .slice(0, most)
    .map<Suggestion>((h) => ({
      value: h.symbol,
      label: `${h.name ?? ""}  ${h.exchange ?? ""} ${h.type ?? ""}`.trim(),
      kind: "SEC",
      hit: h,
    }));
  const fnFirst = token.length <= 4 && fns.some((f) => f.value.startsWith(token.toUpperCase()));
  // Up to 8 functions + 4 recent + 6 securities (18). The list on screen shows 4 per group (`GROUP_CAP` in
  // command/groupSuggestions.ts); the rest is the "More Functions..." / "More Securities..." page, so it is kept here.
  return fnFirst ? [...fns, ...recent, ...secs] : [...recent, ...secs, ...fns];
}

/** How the GUI shell's search box shows the suggestions. The other shells pass none and look as they always did. */
export interface SearchLook {
  /** The kind chosen above the list: only these suggestions are listed. */
  only: (s: Suggestion) => boolean;
  row: (s: Suggestion, bold: (t: string) => ReactNode) => ReactNode;
  limits: Limits;
  /** Its own search over the screens (plain names, best match first) in place of the fuzzy one over codes and long titles. */
  screens: (token: string) => Suggestion[];
  /** Its names for the two groups. */
  words: Record<Group, string>;
}

export function CommandLine({ look }: { look?: SearchLook }) {
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Suggestion[]>([]);
  // `sel` is a position among the rows you can land on, in ON-SCREEN order (headers skipped; see `selectable` below),
  // not an index into `items`: grouping can reorder the pipeline's list.
  const [sel, setSel] = useState(-1);
  // How many rows each group (FUNCTIONS / SECURITIES) shows; "More ..." raises one. Reset whenever the typed text changes.
  const [limits, setLimits] = useState<Limits>(defaultLimits);
  const [focused, setFocused] = useState(false);
  const [, startTransition] = useTransition();
  const searchSeq = useRef(0);
  const searchTimer = useRef(0);
  /** The plain-English reading of the typed text ("-> AAPL GP"); always listed first. */
  const nlItems = useRef<Suggestion[]>([]);
  const [hint, setHintState] = useState<ReactNode>(null);
  // A ref too: Esc right after Enter must see that the hint is already gone (the render has not happened yet).
  const hintOn = useRef(false);
  const setHint = (h: ReactNode) => {
    hintOn.current = !!h;
    setHintState(h);
  };
  // Phase 10: opt-in vim editing (SETTINGS). Off by default; the default path is one boolean check.
  const vimOn = useStore(settingsStore, (st) => st.vim);
  // Terminal mode asks in plain words (companies, codes and questions); Keyboard only keeps its short command hint.
  const gui = useGuiShell();
  const vim = useRef(VIM_INSERT);
  const [vimMode, setVimMode] = useState<VimMode>("insert");
  const setVim = (mode: VimMode) => {
    vim.current = mode === "insert" ? VIM_INSERT : { mode, pending: "" };
    setVimMode(mode);
  };
  useEffect(() => {
    if (!vimOn) setVim("insert");
    else if (!vimMod) void import("../command/vim").then((m) => (vimMod = m));
  }, [vimOn]);

  // The rows to draw (headers, items, "More ..." rows) and the subset the keyboard can land on. One linear pass over <= ~12 items.
  const { rows, selectable } = useMemo(() => (look ? groupSuggestions(items.filter(look.only), { FUNCTIONS: Math.max(look.limits.FUNCTIONS, limits.FUNCTIONS), SECURITIES: Math.max(look.limits.SECURITIES, limits.SECURITIES) }) : groupSuggestions(items, limits)), [items, limits, look]);
  /** The suggestion highlighted on screen, or undefined for none / a "More ..." row. */
  const picked = (() => {
    const r = selectable[sel];
    return r?.type === "item" ? r.s : undefined;
  })();
  /** "More Functions..." / "More Securities...": show the next page of that group. Cancels a pending typing preview like UP/DOWN does. */
  const showMore = (g: Group) => {
    extrasMod?.cancelPreview();
    setLimits((l) => expand(l, g));
  };

  // Predictive prefetch: a highlighted security will most likely be charted or quoted next.
  useEffect(() => {
    if (picked && (picked.kind === "RECENT" || picked.kind === "SEC")) prefetch(picked.value);
  }, [picked]);

  const searchSecurities = (text: string, token: string) => {
    clearTimeout(searchTimer.current);
    const seq = ++searchSeq.current;
    if (!/^[A-Za-z0-9.^=-]{1,20}$/.test(token)) return;
    searchTimer.current = window.setTimeout(() => {
      marketApi
        .search(token)
        .then((env) => {
          // Drop replies for text the user has already changed.
          if (seq !== searchSeq.current || input.current?.value !== text) return;
          startTransition(() => setItems([...nlItems.current, ...merge(token, true, env.data, look ? 30 : 6, look?.screens)]));
        })
        // Ignored on purpose: only as-you-type suggestions; running the command reports any failure.
        .catch(() => {});
    }, SEARCH_DEBOUNCE_MS);
  };

  const setValue = (v: string) => {
    const el = input.current!;
    el.value = v;
    el.setSelectionRange(v.length, v.length);
  };

  const accept = (s: Suggestion) => {
    const el = input.current!;
    // A plain-English reading replaces the whole text with the command it stands for.
    const v = s.kind === "NL" || s.kind === "MEAN" ? s.value : el.value.replace(/\S*$/, s.value) + " ";
    setValue(v);
    setItems([]);
    setSel(-1);
    setLimits(defaultLimits());
    nlItems.current = [];
    extras((m) => m.updateHint(v, ui));
  };

  const finish = () => {
    setValue("");
    setItems([]);
    setSel(-1);
    setLimits(defaultLimits());
    setHint(null);
    nlItems.current = [];
    if (vimOn) setVim("insert");
    if (settingsStore.get().shell === "gui") input.current?.blur(); // the search box closes once the command ran
  };

  // The plain-English and syntax-hint logic is a lazy chunk (command/cmdExtras.ts); `ui` hands it this component's state.
  const ui: Ui = {
    value: () => input.current?.value ?? "",
    // The GUI shell's search box keeps the screens and companies that fit a single word below its plain-English reading ("financials" is more than FA).
    setItems: look ? (first) => setItems((old) => (/\s/.test(input.current?.value.trim() ?? "") ? first : [...first, ...old.filter((s) => s.kind === "FUNC" || s.kind === "SEC" || s.kind === "RECENT")])) : setItems,
    setSel,
    setHint,
    nl: nlItems,
  };
  const extras = (f: (m: Extras) => void) => (extrasMod ? f(extrasMod) : void import("../command/cmdExtras").then((m) => f((extrasMod = m))));
  // `gui` is passed as `keepFn` on every path that runs typed text: in Terminal mode a bare ticker ("MSFT", or "apple" once
  // plain English turns it into AAPL) keeps the panel's chart instead of opening DES. Keyboard only mode passes false = as before.
  const runNl = (command: string, typed: string, newPanel: boolean) => extras((m) => m.runNl(command, typed, newPanel, gui, finish));
  const viaNatural = (text: string, newPanel: boolean) => extras((m) => void m.viaNatural(text, newPanel, gui, ui, finish));

  /** What Enter does with the line, also run by the GO button (GUI): a picked reading, plain English, or a plain command. */
  const submit = (newPanel: boolean) => {
    const text = input.current?.value ?? "";
    const row = selectable[sel];
    if (row?.type === "more") showMore(row.group); // Enter on a "More ..." row opens it; it never runs the typed text
    else if (picked && (picked.kind === "NL" || picked.kind === "MEAN")) runNl(picked.value, text, newPanel);
    // GUI shell: Enter on a highlighted row opens that row, like a click on it does.
    else if (look && picked && (picked.kind === "SEC" || picked.kind === "RECENT" || picked.kind === "FUNC")) {
      if (execute(text.replace(/\S*$/, picked.value), { newPanel, keepFn: true })) finish();
    }
    else if (needsNatural(text)) viaNatural(text, newPanel);
    else if (execute(text, { newPanel, keepFn: gui })) finish();
  };

  /** Vim normal-mode keys (and Esc from insert mode). Returns true when the key was consumed. */
  const vimHandle = (e: React.KeyboardEvent<HTMLInputElement>): boolean => {
    if (e.ctrlKey || e.altKey || e.metaKey) return false;
    if (vim.current.mode === "insert" && (e.key !== "Escape" || items.length)) return false; // Esc closes suggestions first
    const el = e.currentTarget;
    if (!vimMod) return false;
    const r = vimMod.vimKey(vim.current, e.key, el.value, el.selectionStart ?? el.value.length);
    if (!r.handled) return false;
    e.preventDefault();
    e.stopPropagation();
    let { text, cursor } = r;
    if (r.action) {
      text = history.step(r.action === "historyPrev" ? -1 : 1) ?? "";
      cursor = Math.max(0, text.length - 1);
    }
    if (text !== el.value) el.value = text;
    vim.current = r.state;
    setItems([]);
    setSel(-1);
    // Normal mode shows a block cursor by selecting the character under it.
    if (r.state.mode === "normal" && text) el.setSelectionRange(cursor, cursor + 1);
    else el.setSelectionRange(cursor, cursor);
    if (r.state.mode !== vimMode) setVimMode(r.state.mode);
    return true;
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    keyDown(e.timeStamp);
    if (vimOn && vimHandle(e)) return;
    const el = e.currentTarget;
    if (e.key === "Enter") {
      e.preventDefault();
      submit(e.shiftKey);
    } else if (e.key === "Tab" && !e.shiftKey && selectable.length) {
      e.preventDefault();
      const row = selectable[Math.max(0, sel)];
      if (row.type === "more") showMore(row.group);
      else accept(row.s);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const dir = e.key === "ArrowDown" ? 1 : -1;
      if (selectable.length && (sel >= 0 || dir === 1) && (el.value || look)) {
        // The user is picking from the list they see: a typing preview that answers after this would replace the list and
        // reset the highlight, so Enter would run nothing picked (CI run 42317373717, natural.spec "ambiguous name").
        // No extras chunk yet means no preview can be pending, so there is nothing to cancel and nothing to load.
        extrasMod?.cancelPreview();
        setSel((i) => Math.min(selectable.length - 1, Math.max(-1, i + dir)));
      } else {
        const h = history.step(dir === 1 ? 1 : -1);
        setValue(h ?? "");
        setItems([]);
      }
    } else if (e.key === "Escape") {
      if (items.length) {
        e.stopPropagation();
        setItems([]);
        setSel(-1);
      } else if (hintOn.current) {
        e.stopPropagation();
        setHint(null);
      }
    }
  };

  const suggest = (v: string) => {
    // Intent-based prefetch: a heavy chunk that is skipped at idle (GP's chart, BT's equity curve) is fetched the moment its code
    // appears in the command line, not after Enter. Which codes do this is the registry's `prefetchOnType` flag; only the first match loads.
    const typed = v.split(/\s+/).find((w) => FUNCTIONS.get(w.toUpperCase())?.prefetchOnType);
    // Ignored on purpose: best-effort chunk prefetch; pressing Enter loads the chunk again and reports a failure then.
    if (typed) void loadModule(typed.toUpperCase()).catch(() => {});
    const layoutArg = LAYOUT_ARG.exec(v);
    const wlArg = layoutArg ? null : WL_ARG.exec(v);
    if (layoutArg || wlArg) {
      searchSeq.current++;
      nlItems.current = [];
      setHint(null);
      const show = () => {
        if (input.current?.value !== v) return;
        startTransition(() => {
          setItems(layoutArg ? layoutSuggestions(layoutArg[1]) : watchlistSuggestions(wlArg![1]));
          setSel(-1);
        });
      };
      show();
      void (layoutArg ? refreshLayouts(5000) : refreshWatchlists(5000)).then(show, () => {});
      return;
    }
    const src = srcToken(v);
    if (src !== null) {
      nlItems.current = [];
      setHint(null);
      startTransition(() => {
        setItems(sourceSuggestions(src));
        setSel(-1);
      });
      return;
    }
    const { token, securitySlot } = lastToken(v);
    nlItems.current = [];
    setLimits(defaultLimits());
    startTransition(() => {
      setItems(merge(token, securitySlot, [], 6, look?.screens));
      setSel(-1);
    });
    extras((m) => {
      m.previewNl(v, ui);
      m.updateHint(v, ui);
    });
    if (securitySlot && token) searchSecurities(v, token);
    else searchSeq.current++;
  };

  const onInput = (e: React.FormEvent<HTMLInputElement>) => {
    keyEchoed();
    if (statusMsg.get()) statusMsg.set(() => null);
    history.resetCursor();
    // Suggestion work is low priority: the native input echo never waits on it.
    suggest(e.currentTarget.value);
  };

  vimInsertRef.current = () => {
    if (vimOn) setVim("insert");
  };
  prefillRef.current = (text: string) => {
    const el = input.current;
    if (!el) return;
    el.focus();
    setValue(text);
    suggest(text);
  };

  /** The letters the user typed are printed bold in each suggestion, so the eye finds the match. */
  const bold = (t: string) => {
    const p = splitHit(t, input.current?.value ?? "");
    return p ? <>{p[0]}<b>{p[1]}</b>{p[2]}</> : t;
  };

  return (
    <div className={"cmd" + (focused ? " focus" : "")} data-vim={vimOn ? vimMode : undefined}>
      <span className="cmd-pr" aria-hidden="true">&gt;</span>
      <input
        ref={(el) => {
          input.current = el;
          commandInputRef.current = el;
        }}
        id="cmdline"
        aria-label="Command line"
        autoComplete="off"
        spellCheck={false}
        placeholder={gui ? "Type a company, a code or a question, e.g. apple 5 years" : "TYPE A COMMAND  e.g. AAPL GP  |  HELP  |  ? FOR SHORTCUTS"}
        onKeyDown={onKeyDown}
        onInput={onInput}
        onFocus={() => {
          setFocused(true);
          if (vimOn) setVim("insert");
          // GUI shell: an empty search box starts with the securities used last.
          if (look && !input.current?.value) setItems(history.recentSecurities().slice(0, 8).map((s) => ({ value: s, label: "", kind: "RECENT" })));
        }}
        onBlur={() => {
          setFocused(false);
          setItems([]);
          setHint(null);
        }}
      />
      {gui ? (
        // GUI: GO is a real button. preventDefault on mousedown keeps the focus in the input (a click would blur it and
        // close the suggestions). tabIndex -1: the keyboard already has Enter.
        <button
          type="button"
          className="cmd-go"
          tabIndex={-1}
          aria-label="Run the typed command"
          onMouseDown={(e) => {
            e.preventDefault();
            submit(false);
          }}
        >
          GO
        </button>
      ) : (
        <span className="cmd-go" aria-hidden="true">GO</span>
      )}
      {vimOn && focused && <span className="vim">{vimMode === "normal" ? "-- NORMAL --" : "-- INSERT --"}</span>}
      {focused && items.length === 0 && hint}
      {focused && items.length > 0 && (
        <div className="ac" role="listbox">
          {rows.map((r) => {
            // Group title: not an option, so keys skip it and screen readers do not count it as a choice.
            if (r.type === "header")
              return (
                <div key={"h" + r.label} className="ac-h" role="presentation">
                  {look ? look.words[r.label] : r.label}
                </div>
              );
            // "More Functions..." / "More Securities...": a dim, selectable row; choosing it shows the group's next page.
            if (r.type === "more")
              return (
                <div
                  key={"m" + r.group}
                  className={"ac-more" + (r.pos === sel ? " on" : "")}
                  role="option"
                  aria-selected={r.pos === sel}
                  onMouseDown={(e) => {
                    e.preventDefault(); // keep the focus in the command line
                    showMore(r.group);
                  }}
                >
                  <span>{look ? `Show ${r.hidden} more` : moreLabel(r.group)}</span>
                </div>
              );
            const s = r.s;
            const isSec = s.kind === "SEC" || s.kind === "RECENT";
            // Functions: code white, title amber, no kind tag. Securities: symbol white, name amber, dim market-sector word.
            const cls = (r.pos === sel ? "on " : "") + (s.kind === "FUNC" ? "ac-fn" : isSec ? "ac-sec" : "");
            return (
              <div
                key={s.kind + s.value}
                className={cls.trim()}
                role="option"
                aria-selected={r.pos === sel}
                onMouseDown={(e) => {
                  e.preventDefault(); // keep the focus in the command line
                  if (s.kind === "NL" || s.kind === "MEAN") runNl(s.value, input.current?.value ?? "", false);
                  else if (gui && (isSec || (look && s.kind === "FUNC"))) {
                    // GUI: clicking a company runs it (the typed text with its last word swapped for the symbol), like
                    // Enter would. Keyboard only mode only fills the line so the user can add a function code before Enter.
                    if (execute((input.current?.value ?? "").replace(/\S*$/, s.value), { keepFn: true })) finish();
                  } else accept(s);
                }}
              >
                {look ? look.row(s, bold) : <>
                <span>{bold(s.value)}</span>
                <span className={s.kind === "FUNC" || isSec ? undefined : "dim"}>{bold(s.label)}</span>
                {isSec ? <span className="k">{sectorWord(s.value)}</span> : s.kind === "FUNC" ? null : <span className="k">{s.kind}</span>}
                </>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
