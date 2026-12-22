"use client";

import { type KeyboardEvent, type ReactElement, type Ref, useId, useLayoutEffect, useRef, useState } from "react";
import {
  currentMonthLocal,
  formatIsoMonth,
  isValidIsoDate,
  isValidIsoMonth,
  MONTHS_SHORT,
  monthGrid,
  shiftIsoDate,
  splitIsoDate,
  splitIsoMonth,
  todayIsoLocal,
} from "../dates/index.ts";
import {
  PICKER_MAX_YEAR,
  PICKER_MIN_YEAR,
  resolveDateGridFocus,
  resolveMonthGridFocus,
  syncDateFocusToMonth,
  syncMonthFocusToYear,
} from "./calendar.ts";
import {
  ArrowIcon,
  ariaOf,
  CalendarIcon,
  type ControlAriaProps,
  type ControlSize,
  CrossIcon,
  cx,
  cycleTab,
  stateAttributes,
} from "./parts.tsx";
import {
  classifyPickerDraft,
  type PickerDraftEvent,
  type PickerDraftRules,
  type PickerDraftState,
  samePickerDraft,
  stepPickerDraft,
} from "./picker-draft.ts";
import { usePopup } from "./popup.tsx";
import type { PopupAlign } from "./popup-model.ts";

interface PickerProps extends ControlAriaProps {
  value: string;
  onChange: (value: string) => void;
  /**
   * The text in the field as it changes, before it is committed: for a live hint, or a Submit that waits for a valid
   * date. Called when the text, its validity or its dirtiness changes, never twice in a row with the same three.
   */
  onDraftChange?: (draft: PickerDraftState) => void;
  placeholder?: string;
  size?: ControlSize;
  align?: PopupAlign;
  /** Offers Clear (inline and in the calendar) and accepts an empty field. Default: true. */
  allowClear?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  dirty?: boolean;
  invalid?: boolean;
  id?: string;
  className?: string;
  ref?: Ref<HTMLInputElement>;
  /** See `UsePopupOptions.portalContainer`. */
  portalContainer?: HTMLElement | ((anchor: HTMLElement) => HTMLElement | null) | null;
}

export interface DateInputProps extends PickerProps {
  /** The day marked as today, `"YYYY-MM-DD"`. Default: today in the machine's time zone. */
  today?: string;
}

export interface MonthInputProps extends PickerProps {
  /** The month marked as current, `"YYYY-MM"`. Default: this month in the machine's time zone. */
  currentMonth?: string;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] as const;

type Kind = "date" | "month";

interface KindRules {
  readonly valid: (text: string) => boolean;
  readonly placeholder: string;
  readonly label: string;
}

const RULES: Readonly<Record<Kind, KindRules>> = {
  date: { valid: isValidIsoDate, placeholder: "YYYY-MM-DD", label: "Choose date" },
  month: { valid: isValidIsoMonth, placeholder: "YYYY-MM", label: "Choose month" },
};

function inYears(year: number): boolean {
  return year >= PICKER_MIN_YEAR && year <= PICKER_MAX_YEAR;
}

/** A day field: type `YYYY-MM-DD`, or pick from a calendar whose 6×7 grid never changes height. */
export function DateInput(props: DateInputProps): ReactElement {
  return <Picker kind="date" mark={props.today ?? todayIsoLocal()} {...props} />;
}

/** A month field: type `YYYY-MM`, or pick from a year of months. */
export function MonthInput(props: MonthInputProps): ReactElement {
  return <Picker kind="month" mark={props.currentMonth ?? currentMonthLocal()} {...props} />;
}

function Picker(props: PickerProps & { kind: Kind; mark: string }): ReactElement {
  const {
    kind,
    mark,
    value,
    onChange,
    onDraftChange,
    size = "md",
    align = "left",
    allowClear = true,
    disabled,
    readOnly,
    dirty,
    invalid,
    id,
    className,
    ref,
    portalContainer,
  } = props;
  const rules = RULES[kind];
  const placeholder = props.placeholder ?? rules.placeholder;
  const dialogId = useId();
  const titleId = `${dialogId}-title`;
  const wrap = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const dialog = useRef<HTMLDivElement | null>(null);
  // `settled` counts the commits, so the render after one always checks what the owner made of it.
  const [field, setField] = useState({ text: value, settled: 0 });
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(() => startFocus(kind, value, mark));
  const moveFocus = useRef(false);
  const locked = disabled || readOnly;

  const draftRules: PickerDraftRules = { value, allowClear, valid: rules.valid };
  const draft = classifyPickerDraft(field.text, draftRules);
  const badDraft = draft.dirty && !draft.valid;

  const listener = useRef(onDraftChange);
  useLayoutEffect(() => {
    listener.current = onDraftChange;
  });
  const told = useRef<PickerDraftState>({ text: value, valid: true, dirty: false });
  const tell = (next: PickerDraftState): void => {
    if (samePickerDraft(told.current, next)) return;
    told.current = next;
    listener.current?.(next);
  };

  /** Runs one event through the draft machine; returns whether its key press must not reach a form. */
  const dispatch = (event: PickerDraftEvent): boolean => {
    const step = stepPickerDraft(draft, event, draftRules);
    const typed = event.type === "type";
    setField((was) => ({ text: step.state.text, settled: typed ? was.settled : was.settled + 1 }));
    if (step.commit !== null) onChange(step.commit);
    tell(step.state);
    return step.preventDefault;
  };

  // A new value from outside, or the render after a commit: the field shows what the owner holds. An owner that turned
  // the change down keeps its old value, and the field goes back to it before anything is painted. The same text can also
  // turn valid or invalid when the rule for a blank field changes; one effect does both, because a rule that changes
  // together with the value must not report the draft from before that value.
  const synced = useRef({ value, settled: field.settled });
  // biome-ignore lint/correctness/useExhaustiveDependencies: typing already reported itself
  useLayoutEffect(() => {
    if (synced.current.value !== value || synced.current.settled !== field.settled) {
      synced.current = { value, settled: field.settled };
      const { state } = stepPickerDraft(draft, { type: "sync" }, draftRules);
      setField((was) => (was.text === state.text ? was : { ...was, text: state.text }));
      tell(state);
    } else if (draft.dirty) {
      tell(draft);
    }
  }, [value, field.settled, allowClear]);

  const popup = usePopup({
    open,
    onClose: () => setOpen(false),
    anchorRef: wrap,
    popupRef: dialog,
    focusReturnRef: input,
    align,
    portalContainer,
  });

  const setRef = (el: HTMLInputElement | null): void => {
    input.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  };

  const openDialog = (): void => {
    if (locked) return;
    setFocus(startFocus(kind, rules.valid(draft.text) ? draft.text : value, mark));
    moveFocus.current = true;
    setOpen(true);
  };

  const pick = (next: string): void => {
    setOpen(false);
    dispatch({ type: "pick", value: next });
    input.current?.focus({ preventScroll: true });
  };

  const clear = (): void => {
    dispatch({ type: "clear" });
    setOpen(false);
    input.current?.focus({ preventScroll: true });
  };

  // After a keyboard move or opening, focus follows the focused cell. On the first open the dialog is still hidden
  // until it has been placed, and a hidden cell takes no focus: wait for the render that shows it, and count the move
  // as done only once the cell really holds the focus.
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!popup.mounted || !moveFocus.current || !el || el.style.visibility === "hidden") return;
    const cell = el.querySelector<HTMLElement>(`[data-iso="${focus}"]`);
    if (!cell) return;
    cell.focus({ preventScroll: true });
    if (document.activeElement === cell) moveFocus.current = false;
  });

  const step = (next: string): void => {
    moveFocus.current = true;
    setFocus(next);
  };

  const onGridKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const next =
      kind === "date" ? dateKey(focus, event.key, event.shiftKey) : monthKey(focus, event.key, event.shiftKey);
    if (next === null) return;
    event.preventDefault();
    step(next);
  };

  const view = kind === "date" ? splitIsoDate(focus) : splitIsoMonth(focus);
  const viewYear = view?.year ?? 2000;
  const viewMonth = view?.month ?? 1;
  const page = (delta: number): void => {
    if (kind === "date") {
      const months = viewYear * 12 + viewMonth - 1 + delta;
      const year = Math.floor(months / 12);
      if (!inYears(year)) return;
      setFocus(syncDateFocusToMonth(focus, year, months - year * 12 + 1));
    } else {
      if (!inYears(viewYear + delta)) return;
      setFocus(syncMonthFocusToYear(focus, viewYear + delta));
    }
  };

  const title = kind === "date" ? `${MONTH_NAMES[viewMonth - 1]} ${viewYear}` : String(viewYear);

  return (
    <div
      ref={wrap}
      className={cx("lu-date", className)}
      data-kind={kind}
      data-state={open ? "open" : "closed"}
      data-invalid-draft={badDraft ? "" : undefined}
      {...stateAttributes({ disabled, dirty, invalid, size })}
    >
      <input
        ref={setRef}
        id={id}
        className="lu-date-input"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={field.text}
        disabled={disabled}
        readOnly={readOnly}
        aria-invalid={invalid || badDraft || undefined}
        // No date has a space in it: one that is typed or pasted around it never enters the field.
        onChange={(event) => dispatch({ type: "type", text: event.currentTarget.value.trim() })}
        onBlur={() => dispatch({ type: "commit", source: "blur" })}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            // A dirty field settles first: an enclosing form must not submit the value from before this commit.
            if (dispatch({ type: "commit", source: "enter" })) event.preventDefault();
          } else if (event.key === "Escape") {
            if (draft.dirty) dispatch({ type: "escape" });
          } else if (event.key === "ArrowDown" && event.altKey) {
            event.preventDefault();
            openDialog();
          }
        }}
        {...ariaOf(props)}
      />
      {allowClear ? (
        <button
          type="button"
          className="lu-date-clear"
          aria-label={kind === "date" ? "Clear date" : "Clear month"}
          tabIndex={value && !locked ? 0 : -1}
          data-hidden={value && !locked ? undefined : ""}
          aria-hidden={value && !locked ? undefined : true}
          onClick={clear}
        >
          <CrossIcon />
        </button>
      ) : null}
      <button
        type="button"
        className="lu-date-btn"
        aria-label={rules.label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popup.mounted ? dialogId : undefined}
        disabled={locked}
        onClick={() => (open ? setOpen(false) : openDialog())}
      >
        <span className="lu-date-icon">
          <CalendarIcon />
        </span>
      </button>
      {popup.portal(
        <div
          ref={dialog}
          id={dialogId}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          className="lu-pop lu-cal"
          data-kind={kind}
          data-state={popup.state}
          data-side={popup.side}
          aria-hidden={popup.state === "closing" || undefined}
          style={popup.style}
          onKeyDown={(event) => cycleTab(event, dialog.current)}
        >
          <div className="lu-cal-head">
            <button
              type="button"
              className="lu-cal-nav"
              aria-label={kind === "date" ? "Previous month" : "Previous year"}
              onClick={() => page(-1)}
            >
              <ArrowIcon dir="left" />
            </button>
            <span className="lu-cal-title" id={titleId} aria-live="polite">
              {title}
            </span>
            <button
              type="button"
              className="lu-cal-nav"
              aria-label={kind === "date" ? "Next month" : "Next year"}
              onClick={() => page(1)}
            >
              <ArrowIcon dir="right" />
            </button>
          </div>
          {kind === "date" ? (
            <DayGrid
              year={viewYear}
              month={viewMonth}
              focus={focus}
              value={value}
              today={mark}
              onKeyDown={onGridKey}
              onPick={pick}
            />
          ) : (
            <MonthGrid year={viewYear} focus={focus} value={value} current={mark} onKeyDown={onGridKey} onPick={pick} />
          )}
          <div className="lu-cal-foot">
            <button
              type="button"
              className="lu-btn"
              data-variant="ghost"
              onClick={() => {
                const target = rules.valid(mark) ? mark : null;
                if (target) pick(target);
              }}
            >
              {kind === "date" ? "Today" : "This month"}
            </button>
            {allowClear ? (
              <button type="button" className="lu-btn" data-variant="ghost" disabled={value === ""} onClick={clear}>
                Clear
              </button>
            ) : null}
          </div>
        </div>,
      )}
    </div>
  );
}

function startFocus(kind: Kind, value: string, mark: string): string {
  if (kind === "date") {
    const from = isValidIsoDate(value) ? value : isValidIsoDate(mark) ? mark : "2000-01-01";
    const parts = splitIsoDate(from)!;
    return inYears(parts.year) ? from : syncDateFocusToMonth(from, parts.year, parts.month);
  }
  const from = isValidIsoMonth(value) ? value : isValidIsoMonth(mark) ? mark : "2000-01";
  const parts = splitIsoMonth(from)!;
  return inYears(parts.year) ? from : syncMonthFocusToYear(from, parts.year);
}

/** The day a key moves the focus to, or null for a key the grid does not use. */
function dateKey(focus: string, key: string, shift: boolean): string | null {
  const parts = splitIsoDate(focus);
  if (!parts) return null;
  const within = (iso: string): string | null => {
    const y = splitIsoDate(iso)?.year ?? 0;
    return inYears(y) ? iso : null;
  };
  try {
    switch (key) {
      case "ArrowLeft":
        return within(shiftIsoDate(focus, -1));
      case "ArrowRight":
        return within(shiftIsoDate(focus, 1));
      case "ArrowUp":
        return within(shiftIsoDate(focus, -7));
      case "ArrowDown":
        return within(shiftIsoDate(focus, 7));
      case "Home":
      case "End": {
        const weekday = (monthGrid(parts.year, parts.month).findIndex((cell) => cell.iso === focus) + 7) % 7;
        return within(shiftIsoDate(focus, key === "Home" ? -weekday : 6 - weekday));
      }
      case "PageUp":
      case "PageDown": {
        const delta = (key === "PageUp" ? -1 : 1) * (shift ? 12 : 1);
        const months = parts.year * 12 + parts.month - 1 + delta;
        const year = Math.floor(months / 12);
        return inYears(year) ? syncDateFocusToMonth(focus, year, months - year * 12 + 1) : null;
      }
      default:
        return null;
    }
  } catch {
    return null;
  }
}

/** The month a key moves the focus to, or null for a key the grid does not use. */
function monthKey(focus: string, key: string, _shift: boolean): string | null {
  const parts = splitIsoMonth(focus);
  if (!parts) return null;
  const delta: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -3,
    ArrowDown: 3,
    PageUp: -12,
    PageDown: 12,
  };
  if (key === "Home") return formatIsoMonth(parts.year, 1);
  if (key === "End") return formatIsoMonth(parts.year, 12);
  const d = delta[key];
  if (d === undefined) return null;
  const months = parts.year * 12 + parts.month - 1 + d;
  const year = Math.floor(months / 12);
  return inYears(year) ? formatIsoMonth(year, months - year * 12 + 1) : null;
}

function DayGrid(props: {
  year: number;
  month: number;
  focus: string;
  value: string;
  today: string;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onPick: (iso: string) => void;
}): ReactElement {
  const cells = monthGrid(props.year, props.month);
  const focus = resolveDateGridFocus(cells, props.focus);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: arrow keys from the focused day button bubble here
    <div className="lu-cal-grid" data-kind="date" onKeyDown={props.onKeyDown}>
      {WEEKDAYS.map((day) => (
        <span key={day} className="lu-cal-dow" aria-hidden="true">
          {day}
        </span>
      ))}
      {cells.map((cell) => (
        <button
          key={cell.iso}
          type="button"
          className="lu-cal-cell"
          data-iso={cell.iso}
          data-outside={cell.inMonth ? undefined : ""}
          data-today={cell.iso === props.today ? "" : undefined}
          data-selected={cell.iso === props.value ? "" : undefined}
          aria-pressed={cell.iso === props.value}
          aria-label={`${cell.day} ${MONTH_NAMES[Number(cell.iso.slice(5, 7)) - 1]} ${cell.iso.slice(0, 4)}`}
          tabIndex={cell.iso === focus ? 0 : -1}
          onClick={() => props.onPick(cell.iso)}
        >
          {cell.day}
        </button>
      ))}
    </div>
  );
}

function MonthGrid(props: {
  year: number;
  focus: string;
  value: string;
  current: string;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onPick: (iso: string) => void;
}): ReactElement {
  const focus = resolveMonthGridFocus(props.year, props.focus);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: arrow keys from the focused month button bubble here
    <div className="lu-cal-grid" data-kind="month" onKeyDown={props.onKeyDown}>
      {MONTHS_SHORT.map((label, index) => {
        const iso = formatIsoMonth(props.year, index + 1);
        return (
          <button
            key={iso}
            type="button"
            className="lu-cal-cell"
            data-iso={iso}
            data-today={iso === props.current ? "" : undefined}
            data-selected={iso === props.value ? "" : undefined}
            aria-pressed={iso === props.value}
            aria-label={`${MONTH_NAMES[index]} ${props.year}`}
            tabIndex={iso === focus ? 0 : -1}
            onClick={() => props.onPick(iso)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
