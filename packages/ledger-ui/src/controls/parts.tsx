// What the controls share: the icons, and the props and focus helpers every layer has from ../internal/dom.ts.

import type { ReactElement } from "react";

export {
  ariaOf,
  type ControlAriaProps,
  type ControlSize,
  cx,
  cycleTab,
  dataPropsOf,
  focusablesIn,
  stateAttributes,
} from "../internal/dom.ts";

export function ChevronIcon(): ReactElement {
  return (
    <svg viewBox="0 0 10 10" aria-hidden="true" focusable="false">
      <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function CheckIcon(): ReactElement {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path
        d="M2.5 6.3 5 8.6 9.5 3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CalendarIcon(): ReactElement {
  return (
    <svg viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <rect x="1.75" y="2.75" width="10.5" height="9.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M1.75 5.75h10.5M4.5 1.25v2.5M9.5 1.25v2.5"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function CrossIcon(): ReactElement {
  return (
    <svg viewBox="0 0 10 10" aria-hidden="true" focusable="false">
      <path d="M2 2 8 8M8 2 2 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function PaletteIcon(): ReactElement {
  return (
    <svg viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <path
        d="M7 1.5a5.5 5.5 0 1 0 0 11c.9 0 1.35-.6 1.35-1.25 0-.9-.75-1.1-.75-1.9 0-.6.45-1.05 1.1-1.05h1.5c1.4 0 2.3-.95 2.3-2.2C12.5 3.4 10 1.5 7 1.5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <circle cx="4.1" cy="7.2" r=".9" fill="currentColor" />
      <circle cx="5.6" cy="4.4" r=".9" fill="currentColor" />
      <circle cx="8.8" cy="4.3" r=".9" fill="currentColor" />
    </svg>
  );
}

export function ArrowIcon({ dir }: { dir: "left" | "right" }): ReactElement {
  return (
    <svg viewBox="0 0 10 10" aria-hidden="true" focusable="false">
      <path
        d={dir === "left" ? "M6.5 2 3.5 5l3 3" : "M3.5 2l3 3-3 3"}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
