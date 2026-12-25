"use client";

// Presence: keeps an overlay mounted while it animates out. Private, shared by every overlay in ./controls.

import { type RefObject, useEffect, useLayoutEffect, useState } from "react";
import { reducedMotion } from "./dom.ts";

/** What `data-state` says on the surface. `opening` lasts one frame, so the browser has a style to animate from. */
export type PresenceState = "opening" | "open" | "closing";

export interface UsePresenceOptions {
  readonly open: boolean;
  /** The surface whose own transition ends the closing phase. */
  readonly ref: RefObject<HTMLElement | null>;
  /** Unmounts after this long when no `transitionend` came. Default: 180. */
  readonly exitFallbackMs?: number;
}

export interface UsePresenceResult {
  /** Render the surface while this is true. */
  readonly mounted: boolean;
  /** `closing` too while nothing is mounted. */
  readonly state: PresenceState;
}

/** `useLayoutEffect`, and on a server `useEffect`, which does nothing there and warns about nothing. */
export const useIsoLayoutEffect: typeof useLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Whether `el` has no transition to wait for: reduced motion, or durations that are all zero or missing. */
function settlesAtOnce(el: HTMLElement | null): boolean {
  if (!el || reducedMotion()) return true;
  try {
    return getComputedStyle(el)
      .transitionDuration.split(",")
      .every((part) => !(Number.parseFloat(part) > 0));
  } catch {
    return true;
  }
}

export function usePresence({ open, ref, exitFallbackMs = 180 }: UsePresenceOptions): UsePresenceResult {
  const [phase, setPhase] = useState<PresenceState | "closed">(open ? "opening" : "closed");

  // The phase follows `open` during render, so the closing frame and the caller's own state never disagree.
  if (open && phase === "closed") setPhase("opening");
  // Back while it fades out: it fades in from where it is.
  if (open && phase === "closing") setPhase("open");
  if (!open && (phase === "opening" || phase === "open")) setPhase("closing");

  useIsoLayoutEffect(() => {
    if (phase !== "opening") return;
    // Reading the box makes the browser take the "opening" style before the next frame changes it.
    ref.current?.getBoundingClientRect();
    const frame = requestAnimationFrame(() => setPhase((p) => (p === "opening" ? "open" : p)));
    return () => cancelAnimationFrame(frame);
  }, [phase, ref]);

  useIsoLayoutEffect(() => {
    if (phase !== "closing") return;
    const el = ref.current;
    const done = (): void => setPhase((p) => (p === "closing" ? "closed" : p));
    if (settlesAtOnce(el)) {
      done();
      return;
    }
    // A child's transition bubbles up here, and one of the surface's own ::before or ::after has the surface as target.
    const onEnd = (event: TransitionEvent): void => {
      if (event.target === ref.current && !event.pseudoElement) done();
    };
    el?.addEventListener("transitionend", onEnd);
    const timer = setTimeout(done, exitFallbackMs);
    return () => {
      el?.removeEventListener("transitionend", onEnd);
      clearTimeout(timer);
    };
  }, [phase, ref, exitFallbackMs]);

  return { mounted: phase !== "closed", state: phase === "closed" ? "closing" : phase };
}
