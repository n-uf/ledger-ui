// The top bar's search: a fixed-width trigger and a palette over every layer, group, part and exploration. ⌘K or
// Ctrl+K anywhere, or / outside a text field, opens it; arrows move the highlight, Enter goes there, Escape closes it
// and gives focus back to where it was.

import { usePopup } from "@n-uf/ledger-ui/controls";
import {
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type LibrarySearchEntry, librarySearchEntries, searchLibrary } from "./catalogue.ts";
import { navigate } from "./lab.ts";

const KIND_LABEL: Readonly<Record<LibrarySearchEntry["kind"], string>> = {
  page: "Page",
  layer: "Layer",
  group: "Group",
  part: "Part",
  exploration: "Exploration",
};

function isMac(): boolean {
  if (typeof navigator === "undefined") return false;
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
    navigator.platform ??
    navigator.userAgent;
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/** Whether a key press belongs to a field the person is typing in, so `/` must stay a character there. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/** The title with each query word's first match marked. */
function highlight(title: string, query: string): ReactNode {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return title;
  const lower = title.toLocaleLowerCase();
  const marks: [number, number][] = [];
  for (const word of words) {
    const at = lower.indexOf(word);
    if (at >= 0) marks.push([at, at + word.length]);
  }
  marks.sort((a, b) => a[0] - b[0]);
  const out: ReactNode[] = [];
  let from = 0;
  for (const [start, end] of marks) {
    if (start < from) continue;
    if (start > from) out.push(title.slice(from, start));
    out.push(<mark key={start}>{title.slice(start, end)}</mark>);
    from = end;
  }
  if (from < title.length) out.push(title.slice(from));
  return out;
}

export function LibrarySearch(): ReactElement {
  const entries = useMemo(() => librarySearchEntries(), []);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const palette = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const wantFocus = useRef(false);
  const listId = useId();
  const optionId = (index: number): string => `${listId}-o${index}`;
  const mac = useMemo(isMac, []);
  const results = useMemo(() => searchLibrary(entries, query), [entries, query]);

  const popup = usePopup({
    open,
    onClose: () => setOpen(false),
    anchorRef: trigger,
    popupRef: palette,
    focusReturnRef: returnTo,
    closeOnTab: true,
  });

  const show = (): void => {
    const current = document.activeElement;
    returnTo.current = current instanceof HTMLElement && current !== document.body ? current : trigger.current;
    setQuery("");
    setActive(0);
    wantFocus.current = true;
    setOpen(true);
  };

  // ⌘K / Ctrl+K toggles from anywhere; / opens unless the person is typing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: show reads refs only; open is the dependency
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing) return;
      const k = event.key.toLowerCase();
      if (k === "k" && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        if (open) setOpen(false);
        else show();
      } else if (
        event.key === "/" &&
        !open &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !isTypingTarget(event.target)
      ) {
        event.preventDefault();
        show();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // The field takes focus as the palette opens: once the palette is placed and shown (a hidden field takes no focus),
  // and only once, so typing elsewhere later is left alone.
  useLayoutEffect(() => {
    const el = input.current;
    const pop = palette.current;
    if (!open || !wantFocus.current || !el || !pop || pop.style.visibility === "hidden") return;
    el.focus({ preventScroll: true });
    if (document.activeElement === el) wantFocus.current = false;
  });

  // Keep the highlighted result in view.
  useEffect(() => {
    if (!open) return;
    palette.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  const go = (entry: LibrarySearchEntry | undefined): void => {
    if (!entry) return;
    // Focus goes to the page, not back to the trigger: the person asked to be somewhere else.
    returnTo.current = null;
    setOpen(false);
    navigate(entry.href);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    const n = results.length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (n === 0) return;
      setActive((current) => (current + (event.key === "ArrowDown" ? 1 : -1) + n) % n);
    } else if (event.key === "Home" && event.ctrlKey) {
      event.preventDefault();
      setActive(0);
    } else if (event.key === "End" && event.ctrlKey) {
      event.preventDefault();
      setActive(Math.max(0, n - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(results[active]);
    }
  };

  const empty = query.trim() === "";
  const shortcut = mac ? "⌘K" : "Ctrl K";

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="lab-search-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popup.mounted ? `${listId}-dialog` : undefined}
        aria-keyshortcuts={mac ? "Meta+K /" : "Control+K /"}
        aria-label="Search the library"
        title={`Search the library (${shortcut} or /)`}
        data-state={open ? "open" : "closed"}
        onClick={() => (open ? setOpen(false) : show())}
      >
        <SearchIcon />
        <span className="lab-search-text">Search…</span>
        <span className="lab-search-kbd" aria-hidden="true">
          <span>{shortcut}</span>
          <span className="lab-search-kbd-reserve">{mac ? "Ctrl K" : "⌘K"}</span>
        </span>
      </button>
      {popup.portal(
        <div
          ref={palette}
          id={`${listId}-dialog`}
          role="dialog"
          aria-modal="false"
          aria-label="Search the library"
          className="lu-pop lab-search-pop"
          data-state={popup.state}
          data-side={popup.side}
          aria-hidden={popup.state === "closing" || undefined}
          style={popup.style}
        >
          <div className="lab-search-field">
            <SearchIcon />
            <input
              ref={input}
              className="lab-search-input"
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={results.length > 0 ? optionId(active) : undefined}
              aria-label="Search layers, parts and explorations"
              placeholder="Search layers, parts, explorations…"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(event) => {
                setQuery(event.currentTarget.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
            />
            <span className="lab-search-esc" aria-hidden="true">
              Esc
            </span>
          </div>
          <div className="lab-search-head lu-lbl" aria-live="polite">
            {empty
              ? "Quick jump"
              : results.length === 0
                ? `No matches for “${query.trim()}”`
                : `${results.length} ${results.length === 1 ? "match" : "matches"}`}
          </div>
          <div id={listId} role="listbox" aria-label="Results" className="lab-search-list">
            {results.map((entry, index) => (
              // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the field (aria-activedescendant)
              // biome-ignore lint/a11y/useKeyWithClickEvents: the field handles the keys for every result
              <div
                key={entry.id}
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                className="lab-search-opt"
                data-index={index}
                data-kind={entry.kind}
                data-active={index === active ? "" : undefined}
                onPointerMove={() => {
                  if (index !== active) setActive(index);
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => go(entry)}
              >
                <span className="lab-search-opt-main">
                  <span className="lab-search-opt-title">{highlight(entry.title, query)}</span>
                  <span className="lab-search-opt-lede">{entry.lede}</span>
                </span>
                <span className="lab-search-opt-meta">
                  <span className="lab-search-opt-context">{entry.context}</span>
                  <span className="lu-chip">{KIND_LABEL[entry.kind]}</span>
                </span>
              </div>
            ))}
          </div>
          <div className="lab-search-foot" aria-hidden="true">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd> move
            </span>
            <span>
              <kbd>↵</kbd> open
            </span>
            <span>
              <kbd>Esc</kbd> close
            </span>
          </div>
        </div>,
      )}
    </>
  );
}

function SearchIcon(): ReactElement {
  return (
    <svg className="lab-search-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <circle cx="7" cy="7" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="m10.25 10.25 3.25 3.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
