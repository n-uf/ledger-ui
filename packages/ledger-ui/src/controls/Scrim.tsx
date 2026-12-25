"use client";

import type { ReactElement } from "react";
import type { PresenceState } from "../internal/presence.ts";
import { wasCoveredAtPress } from "./overlay.ts";
import { overlayScrimZIndex, overlayStack } from "./overlay-stack.ts";

export interface ScrimProps {
  readonly id: string;
  readonly seq: number;
  readonly state: PresenceState;
  /** Whether a press on it closes the overlay. */
  readonly closes: boolean;
  /** Mounted, but not there: a drawer without a scrim now may have one when the window narrows. */
  readonly off?: boolean;
}

/**
 * The veil between a modal overlay and the page. It closes on the click, not the press: a finger lifted after the veil
 * is gone would click what was under it. It takes presses until it has left, so a second click reaches nothing either.
 */
export function Scrim({ id, seq, state, closes, off = false }: ScrimProps): ReactElement {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: for the pointer only; Escape does the same for the keyboard
    // biome-ignore lint/a11y/useKeyWithClickEvents: as above
    <div
      className="lu-scrim"
      data-state={state}
      data-off={off ? "" : undefined}
      style={{ zIndex: overlayScrimZIndex(seq) }}
      // The focus stays inside, so that closing can hand it back.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        if (closes && !wasCoveredAtPress(id)) overlayStack.requestClose(id);
      }}
    />
  );
}
