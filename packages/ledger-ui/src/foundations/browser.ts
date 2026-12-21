// Guarded access to the browser. Every read here can throw (blocked site data, sandboxed frames) or be missing (a server).

import { DARK_QUERY } from "./look.ts";

export function browserWindow(): Window | undefined {
  return typeof window === "undefined" ? undefined : window;
}

export function browserDocument(): Document | undefined {
  return typeof document === "undefined" ? undefined : document;
}

/** The window's localStorage. Never the global one: Node has its own, shared by every request a server renders. */
export function browserStorage(win: Window | undefined): Storage | null {
  try {
    return win?.localStorage ?? null;
  } catch {
    return null;
  }
}

export function darkMedia(win: Window | undefined): MediaQueryList | null {
  try {
    return win?.matchMedia(DARK_QUERY) ?? null;
  } catch {
    return null;
  }
}
