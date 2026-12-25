"use client";

import {
  type Ref,
  type RefCallback,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

export const useIsoLayoutEffect: typeof useLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** The content width, px: what a `ResizeObserver` reports, read at once. */
function contentWidth(el: Element): number {
  // An <svg> has no client width in some browsers.
  if (!el.clientWidth) return el.getBoundingClientRect().width;
  const { paddingLeft, paddingRight } = getComputedStyle(el);
  return el.clientWidth - (Number.parseFloat(paddingLeft) || 0) - (Number.parseFloat(paddingRight) || 0);
}

/**
 * The element's content width in whole pixels, kept current. `fallback` (default: 640) on a server and until the first
 * measurement. A width of 0 is a hidden tab or a collapsed pane, not a size: the last real width stays.
 */
export function useElementWidth(ref: RefObject<Element | null>, fallback = 640): number {
  const [measured, setMeasured] = useState<number | null>(null);
  const watched = useRef<{ readonly el: Element; readonly stop: () => void } | null>(null);

  // After every render, as the ref may hold another element by then; it does nothing while it holds the same one.
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if ((watched.current?.el ?? null) === el) return;
    watched.current?.stop();
    watched.current = null;
    if (!el) return;
    const take = (width: number): void => {
      const whole = Math.floor(width);
      if (whole > 0) setMeasured(whole);
    };
    take(contentWidth(el));
    const observer =
      typeof ResizeObserver === "function"
        ? new ResizeObserver((entries) => take(entries.at(-1)?.contentRect.width ?? 0))
        : null;
    observer?.observe(el);
    watched.current = { el, stop: () => observer?.disconnect() };
  });

  useIsoLayoutEffect(
    () => () => {
      watched.current?.stop();
      watched.current = null;
    },
    [],
  );

  return measured ?? fallback;
}

function fillRef<T>(ref: Ref<T> | undefined, el: T | null): () => void {
  const cleanup = typeof ref === "function" ? ref(el) : undefined;
  if (ref && typeof ref === "object") ref.current = el;
  return () => {
    if (typeof cleanup === "function") cleanup();
    else if (typeof ref === "function") ref(null);
    else if (ref) ref.current = null;
  };
}

/** One ref callback for two refs, the same one while they stay the same. */
export function useBothRefs<T>(a: Ref<T> | undefined, b: Ref<T> | undefined): RefCallback<T> {
  return useCallback(
    (el: T | null) => {
      const empty = [fillRef(a, el), fillRef(b, el)];
      return () => {
        for (const run of empty) run();
      };
    },
    [a, b],
  );
}

/** A component's own ref to its root, and the callback that fills it together with the caller's `ref`. */
export function useOwnRef<T>(theirs: Ref<T> | undefined): [RefObject<T | null>, RefCallback<T>] {
  const own = useRef<T | null>(null);
  return [own, useBothRefs(own, theirs)];
}
