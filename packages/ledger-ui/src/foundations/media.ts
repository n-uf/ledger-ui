"use client";

import { useCallback, useSyncExternalStore } from "react";
import { browserWindow } from "./browser.ts";

/** The widest a phone's viewport is, in CSS pixels. */
export const PHONE_MAX_WIDTH_PX = 760;

function mediaOf(query: string): MediaQueryList | null {
  try {
    return browserWindow()?.matchMedia(query) ?? null;
  } catch {
    return null;
  }
}

/**
 * Whether a media query matches now, kept while it changes. `serverFallback` (default: false) is the answer on a server,
 * for the first render of a page that hydrates, and where the browser has no `matchMedia`.
 */
export function useMediaQuery(query: string, serverFallback = false): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = mediaOf(query);
      media?.addEventListener("change", onChange);
      return () => media?.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => mediaOf(query)?.matches ?? serverFallback,
    () => serverFallback,
  );
}

/** Whether the viewport is a phone's: `maxWidthPx` (default: 760) wide or narrower. A width, never a browser's name. */
export function usePhone(maxWidthPx: number = PHONE_MAX_WIDTH_PX, serverFallback = false): boolean {
  return useMediaQuery(`(max-width: ${maxWidthPx}px)`, serverFallback);
}
