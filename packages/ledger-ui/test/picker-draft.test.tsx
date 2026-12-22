// @vitest-environment happy-dom
// Bug family 4: the live draft of a date or month field, as a state machine and as the fields that run on it.
import {
  classifyPickerDraft,
  DateInput,
  type DateInputProps,
  MonthInput,
  type PickerDraftEvent,
  type PickerDraftRules,
  type PickerDraftState,
  stepPickerDraft,
} from "@n-uf/ledger-ui/controls";
import { isValidIsoDate } from "@n-uf/ledger-ui/dates";
import fc from "fast-check";
import { act, type ReactElement, StrictMode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const VALID = ["2026-01-31", "2026-03-01", "2024-02-29"] as const;
const text = fc.oneof(
  fc.constantFrom(...VALID),
  fc.constantFrom("", "2026", "2026-02-31", "abc", " "),
  fc.string({ maxLength: 12 }),
);
const value = fc.constantFrom("", ...VALID);
const rulesFor = (v: string, allowClear: boolean): PickerDraftRules => ({
  value: v,
  allowClear,
  valid: isValidIsoDate,
});

describe("stepPickerDraft", () => {
  it("classifies: dirty is a different text, valid is one that could be committed", () => {
    fc.assert(
      fc.property(text, value, fc.boolean(), (t, v, allowClear) => {
        const draft = classifyPickerDraft(t, rulesFor(v, allowClear));
        expect(draft).toEqual({
          text: t,
          dirty: t !== v,
          valid: t === v || (t === "" ? allowClear : isValidIsoDate(t)),
        });
      }),
    );
    expect(classifyPickerDraft("", { value: VALID[0], valid: () => true }).valid).toBe(false);
  });

  const event: fc.Arbitrary<PickerDraftEvent | { type: "outside"; value: string }> = fc.oneof(
    fc.record({ type: fc.constant("type" as const), text }),
    fc.record({ type: fc.constant("commit" as const), source: fc.constantFrom("blur" as const, "enter" as const) }),
    fc.record({ type: fc.constant("escape" as const) }),
    fc.record({ type: fc.constant("pick" as const), value: fc.constantFrom(...VALID) }),
    fc.record({ type: fc.constant("clear" as const) }),
    fc.record({ type: fc.constant("outside" as const), value }),
  );

  it("any session settles on the owner's value, whether the owner accepts each change or not", () => {
    fc.assert(
      fc.property(value, fc.boolean(), fc.array(fc.tuple(event, fc.boolean()), { maxLength: 20 }), (v, clear, all) => {
        let owner: string = v;
        let state: PickerDraftState = { text: v, valid: true, dirty: false };
        for (const [e, accepts] of all) {
          const before = state;
          const rules = rulesFor(owner, clear);
          if (e.type === "outside") {
            owner = e.value;
          } else {
            const step = stepPickerDraft(state, e, rules);
            state = step.state;
            // Only Enter on a changed field is kept from the form.
            expect(step.preventDefault).toBe(e.type === "commit" && e.source === "enter" && before.dirty);
            if (e.type === "type") {
              expect(step.commit).toBeNull();
              expect(state).toEqual(classifyPickerDraft(e.text, rules));
              continue;
            }
            expect(state).toMatchObject({ valid: true, dirty: false });
            // A typed text is committed when it is dirty and valid, never otherwise; nothing is ever committed twice.
            if (e.type === "commit") expect(step.commit).toBe(before.dirty && before.valid ? before.text : null);
            if (e.type === "escape") expect(step.commit).toBeNull();
            expect(step.commit).not.toBe(owner);
            expect(state.text).toBe(step.commit ?? owner);
            if (step.commit !== null && accepts) owner = step.commit;
          }
          state = stepPickerDraft(state, { type: "sync" }, rulesFor(owner, clear)).state;
          expect(state).toEqual({ text: owner, valid: true, dirty: false });
        }
      }),
      { numRuns: 300 },
    );
  });
});

let container: HTMLElement;
let root: Root | undefined;
beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

function render(element: ReactElement): void {
  act(() => {
    root ??= createRoot(container);
    root.render(<StrictMode>{element}</StrictMode>);
  });
}
const input = (): HTMLInputElement => document.querySelector<HTMLInputElement>(".lu-date-input")!;
const wrap = (): Element => document.querySelector(".lu-date")!;
function type(next: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), next);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function press(name: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
  act(() => {
    input().dispatchEvent(event);
  });
  return event;
}
function blur(): void {
  act(() => {
    input().dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}
function click(selector: string): void {
  act(() => {
    document.querySelector(selector)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

const settled = (t: string): PickerDraftState => ({ text: t, valid: true, dirty: false });
let setOwner: (value: string) => void = () => {};

/** An owner that takes every change, or refuses them all. The draft callback is a new function on every render. */
function Owner(
  props: Partial<DateInputProps> & { log: (draft: PickerDraftState) => void; accepts?: boolean },
): ReactElement {
  const { log, accepts = true, ...rest } = props;
  const [v, setV] = useState("2026-01-31");
  const [, count] = useState(0);
  setOwner = setV;
  return (
    <DateInput
      aria-label="Day"
      today="2026-01-15"
      {...rest}
      value={v}
      onChange={(next) => {
        props.onChange?.(next);
        if (accepts) setV(next);
      }}
      onDraftChange={(draft) => {
        log(draft);
        // Renders the owner on every report: a report on every render would never end.
        count((n) => n + 1);
      }}
    />
  );
}

describe("DateInput and MonthInput drafts", () => {
  it("say nothing until something changes, then report each keystroke once", () => {
    const log = vi.fn();
    render(<Owner log={log} />);
    expect(log).not.toHaveBeenCalled();
    type("2026-02-3");
    type("2026-02-3");
    expect(log.mock.calls).toEqual([[{ text: "2026-02-3", valid: false, dirty: true }]]);
    type("2026-02-03");
    expect(log).toHaveBeenLastCalledWith({ text: "2026-02-03", valid: true, dirty: true });
    type("2026-01-31");
    expect(log).toHaveBeenLastCalledWith(settled("2026-01-31"));
    expect(log).toHaveBeenCalledTimes(3);
  });

  it("marks a draft that could not be committed, and only that", () => {
    render(<Owner log={() => {}} />);
    const marks = () => [wrap().getAttribute("data-invalid-draft"), input().getAttribute("aria-invalid")];
    expect(marks()).toEqual([null, null]);
    type("2026-13");
    expect(marks()).toEqual(["", "true"]);
    type("2026-12-01");
    expect(marks()).toEqual([null, null]);
    type("");
    expect(marks()).toEqual([null, null]);
    render(<Owner log={() => {}} allowClear={false} />);
    expect(marks()).toEqual(["", "true"]);
    press("Escape");
    expect(marks()).toEqual([null, null]);
    render(<Owner log={() => {}} invalid />);
    expect(marks()).toEqual([null, "true"]);
  });

  it("reports a blank again when the rule for blanks changes", () => {
    const log = vi.fn();
    render(<Owner log={log} />);
    type("");
    expect(log).toHaveBeenLastCalledWith({ text: "", valid: true, dirty: true });
    render(<Owner log={log} allowClear={false} />);
    expect(log).toHaveBeenLastCalledWith({ text: "", valid: false, dirty: true });
  });

  it("blur, Enter and Escape put a bad draft back and say so", () => {
    for (const leave of [blur, () => press("Enter"), () => press("Escape")]) {
      const log = vi.fn();
      const onChange = vi.fn();
      render(<Owner key={String(leave)} log={log} onChange={onChange} />);
      type("2026-02-31");
      leave();
      expect(input().value).toBe("2026-01-31");
      expect(log).toHaveBeenLastCalledWith(settled("2026-01-31"));
      expect(onChange).not.toHaveBeenCalled();
    }
  });

  it("Escape gives up a valid draft too, without a change", () => {
    const onChange = vi.fn();
    render(<Owner log={() => {}} onChange={onChange} />);
    type("2026-03-01");
    press("Escape");
    blur();
    expect(input().value).toBe("2026-01-31");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("a committed draft settles on the new value, once", () => {
    const log = vi.fn();
    const onChange = vi.fn();
    render(<Owner log={log} onChange={onChange} />);
    type("2026-03-01");
    blur();
    blur();
    expect(onChange.mock.calls).toEqual([["2026-03-01"]]);
    expect(log.mock.calls.slice(1)).toEqual([[settled("2026-03-01")]]);
  });

  it("goes back to the value when the owner turns a change down: typed, picked or cleared", () => {
    const log = vi.fn();
    const onChange = vi.fn();
    render(<Owner log={log} onChange={onChange} accepts={false} />);
    const back = (asked: string): void => {
      expect(onChange).toHaveBeenLastCalledWith(asked);
      expect(input().value).toBe("2026-01-31");
      expect(log.mock.calls.slice(-2)).toEqual([[settled(asked)], [settled("2026-01-31")]]);
    };
    type("2026-03-01");
    press("Enter");
    back("2026-03-01");
    // The same refusal again: the value never changed, and the field still goes back.
    type("2026-03-01");
    press("Enter");
    back("2026-03-01");
    click('[aria-label="Choose date"]');
    click('[data-iso="2026-01-10"]');
    back("2026-01-10");
    click('[aria-label="Clear date"]');
    back("");
    expect(onChange).toHaveBeenCalledTimes(4);
  });

  it("a value from outside replaces a draft, and is reported", () => {
    const log = vi.fn();
    render(<Owner log={log} />);
    type("2026-0");
    act(() => setOwner("2024-02-29"));
    expect(input().value).toBe("2024-02-29");
    expect(log).toHaveBeenLastCalledWith(settled("2024-02-29"));
    act(() => setOwner("2024-02-28"));
    expect(log).toHaveBeenLastCalledWith(settled("2024-02-28"));
    expect(log).toHaveBeenCalledTimes(3);
  });

  it("keeps Enter from the form exactly while the field is changed", () => {
    render(<Owner log={() => {}} />);
    expect(press("Enter").defaultPrevented).toBe(false);
    type("2026-03-01");
    expect(press("Enter").defaultPrevented).toBe(true);
    expect(press("Enter").defaultPrevented).toBe(false);
    type("nope");
    expect(press("Enter").defaultPrevented).toBe(true);
    expect(press("Enter").defaultPrevented).toBe(false);
  });

  it("takes a pasted date with spaces around it as the date", () => {
    const onChange = vi.fn();
    const log = vi.fn();
    render(<Owner log={log} onChange={onChange} />);
    type("  2026-03-01 ");
    expect(log).toHaveBeenLastCalledWith({ text: "2026-03-01", valid: true, dirty: true });
    blur();
    expect(onChange).toHaveBeenLastCalledWith("2026-03-01");
  });

  it("a month field reports by its own rule", () => {
    const log = vi.fn();
    render(
      <MonthInput
        aria-label="Month"
        value="2026-12"
        currentMonth="2026-12"
        onChange={() => {}}
        onDraftChange={(draft) => log(draft)}
      />,
    );
    type("2026-13");
    expect(log).toHaveBeenLastCalledWith({ text: "2026-13", valid: false, dirty: true });
    type("2026-11");
    expect(log).toHaveBeenLastCalledWith({ text: "2026-11", valid: true, dirty: true });
    expect(wrap().hasAttribute("data-invalid-draft")).toBe(false);
  });

  for (const [name, Field, next, half] of [
    ["DateInput", DateInput, "2026-01-02", "2026-01-0"],
    ["MonthInput", MonthInput, "2026-01", "2026-0"],
  ] as const) {
    describe(`${name}: the value and the rule for blanks from outside`, () => {
      const field = (log: (draft: PickerDraftState) => void, value: string, allowClear: boolean): ReactElement => (
        <Field aria-label="When" value={value} allowClear={allowClear} onChange={() => {}} onDraftChange={log} />
      );

      it("both at once: the new value is the last word, from a clean field and from a changed one", () => {
        for (const typed of [null, half]) {
          const log = vi.fn();
          render(field(log, "", true));
          if (typed !== null) type(typed);
          log.mockClear();
          render(field(log, next, false));
          expect(input().value).toBe(next);
          // One report: nothing about the text from before the value, neither first nor afterwards.
          expect(log.mock.calls).toEqual([[settled(next)]]);
          act(() => root?.unmount());
          root = undefined;
        }
      });

      it("the rule alone: a changed field is classified again, an unchanged one says nothing", () => {
        const log = vi.fn();
        render(field(log, "", true));
        render(field(log, "", false));
        render(field(log, next, false));
        log.mockClear();
        render(field(log, next, true));
        render(field(log, next, false));
        expect(log).not.toHaveBeenCalled();
        type("");
        expect(log.mock.calls).toEqual([[{ text: "", valid: false, dirty: true }]]);
        render(field(log, next, true));
        expect(log).toHaveBeenLastCalledWith({ text: "", valid: true, dirty: true });
        render(field(log, next, false));
        expect(log).toHaveBeenLastCalledWith({ text: "", valid: false, dirty: true });
        expect(log).toHaveBeenCalledTimes(3);
        expect(input().value).toBe("");
      });
    });
  }
});
