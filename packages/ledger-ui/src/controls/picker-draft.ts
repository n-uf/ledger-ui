// The live draft of a date or month field as a pure state machine: what the field holds while someone types, whether it
// could be committed, and what each way of settling it does. No React and no DOM.

/** What a picker's text field holds right now, next to the value its owner controls. */
export interface PickerDraftState {
  readonly text: string;
  /** Committing now would not lose the text: it is the value already, a complete valid date, or an allowed blank. */
  readonly valid: boolean;
  /** The text differs from the controlled value. */
  readonly dirty: boolean;
}

export interface PickerDraftRules {
  /** The controlled value as last rendered. */
  readonly value: string;
  /** Whether an empty field can be committed. */
  readonly allowClear?: boolean;
  /** Whether a text is a complete value, e.g. `isValidIsoDate`. */
  readonly valid: (text: string) => boolean;
}

export type PickerDraftEvent =
  | { readonly type: "type"; readonly text: string }
  | { readonly type: "commit"; readonly source: "blur" | "enter" }
  | { readonly type: "escape" }
  | { readonly type: "pick"; readonly value: string }
  | { readonly type: "clear" }
  /** `rules.value` was rendered: a new value from outside, or the owner's answer to a commit (accepted or not). */
  | { readonly type: "sync" };

export interface PickerDraftStep {
  readonly state: PickerDraftState;
  /** The value to hand to `onChange`, or null when there is nothing to change. */
  readonly commit: string | null;
  /** Whether the key press that caused this must not reach an enclosing form (Enter on a dirty field). */
  readonly preventDefault: boolean;
}

/** `dirty` is `text !== value`; a dirty text is valid when it could be committed, a clean one always is. */
export function classifyPickerDraft(text: string, rules: PickerDraftRules): PickerDraftState {
  const dirty = text !== rules.value;
  const valid = !dirty || (text === "" ? Boolean(rules.allowClear) : rules.valid(text));
  return { text, valid, dirty };
}

/**
 * One step of the draft. Every event but `type` settles it: on the committed value, or back on the controlled one. A
 * committed state is settled on the assumption that the owner accepts; the `sync` that follows puts it right if not.
 */
export function stepPickerDraft(
  state: PickerDraftState,
  event: PickerDraftEvent,
  rules: PickerDraftRules,
): PickerDraftStep {
  switch (event.type) {
    case "type":
      return { state: classifyPickerDraft(event.text, rules), commit: null, preventDefault: false };
    case "commit": {
      // Classified again: the rules may have changed since the text was typed.
      const now = classifyPickerDraft(state.text, rules);
      return {
        ...settleOn(now.dirty && now.valid ? now.text : rules.value, rules),
        preventDefault: event.source === "enter" && now.dirty,
      };
    }
    case "pick":
      return settleOn(event.value, rules);
    case "clear":
      return settleOn("", rules);
    case "escape":
    case "sync":
      return settleOn(rules.value, rules);
  }
}

export function samePickerDraft(a: PickerDraftState, b: PickerDraftState): boolean {
  return a.text === b.text && a.valid === b.valid && a.dirty === b.dirty;
}

function settleOn(text: string, rules: PickerDraftRules): PickerDraftStep {
  return {
    state: { text, valid: true, dirty: false },
    commit: text === rules.value ? null : text,
    preventDefault: false,
  };
}
