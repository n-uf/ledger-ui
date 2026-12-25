"use client";

// Copying to the clipboard and saying so for a moment. The write reports whether it worked, and only one that did shows
// or announces anything.

import { useCallback, useEffect, useRef, useState } from "react";
import { announce as announceToPage } from "../foundations/announce.ts";

/** How long "Copied" stays. */
export const COPY_FLASH_MS = 1500;

/**
 * Puts `text` on the clipboard and says whether it got there. Where the page may not use the async clipboard (plain
 * HTTP, a denied permission) it falls back to a copy command, which also works inside a `Modal`. Call it from a click or
 * a key press: browsers refuse a copy nobody asked for.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof document === "undefined") return false;
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Refused: the copy command may still be allowed.
  }
  return copyByCommand(text);
}

/** Copies from a textarea that has the focus for a moment, then gives the focus and the selection back. */
function copyByCommand(text: string): boolean {
  if (typeof document.execCommand !== "function") return false;
  const active = document.activeElement as HTMLElement | null;
  const caret = caretOf(active);
  const selection = document.getSelection();
  const ranges = Array.from({ length: selection?.rangeCount ?? 0 }, (_, i) => selection!.getRangeAt(i).cloneRange());

  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.className = "lu-sr-only";
  field.tabIndex = -1;
  // A focus trap would pull the focus back before the copy.
  field.setAttribute("data-lu-focus-exempt", "");
  // The text as given: a browser copies what a field shows, where line breaks and runs of spaces may be folded.
  field.addEventListener("copy", (event) => {
    event.stopPropagation();
    if (!event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", text);
  });
  document.body.append(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    active?.focus({ preventScroll: true });
    if (caret) caret();
    else if (selection && ranges.length > 0) {
      selection.removeAllRanges();
      for (const range of ranges) selection.addRange(range);
    }
  }
}

/** What puts a text field's own selection back, or null for anything else. */
function caretOf(el: Element | null): (() => void) | null {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return null;
  const { selectionStart, selectionEnd, selectionDirection } = el;
  // A checkbox or a number field has none.
  if (selectionStart === null) return null;
  return () => el.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
}

export interface UseCopyFlashOptions {
  /** Default: 1500. */
  readonly durationMs?: number;
  /** Writes the text instead of `copyTextToClipboard`. Returning or resolving to false, or throwing, is a failure. */
  // biome-ignore lint/suspicious/noConfusingVoidType: a writer that returns nothing, as the browser's own does, is fine
  readonly writeText?: (text: string) => Promise<boolean | void> | boolean | void;
  /** Says it to screen readers. Default: true, with `announce` of ./foundations; a function gets the message instead. */
  readonly announce?: boolean | ((message: string) => void);
}

export interface UseCopyFlashResult {
  /** True for `durationMs` after a write that worked. */
  readonly copied: boolean;
  /** Writes `text` and resolves to whether it worked. `announcement` defaults to "Copied to clipboard". */
  readonly copy: (text: string, announcement?: string) => Promise<boolean>;
  /** Ends the flash now, and keeps a write still under way from starting one or being announced. */
  readonly reset: () => void;
}

export function useCopyFlash(options: UseCopyFlashOptions = {}): UseCopyFlashResult {
  const [copied, setCopied] = useState(false);
  const latest = useRef(options);
  latest.current = options;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Raised by `reset` and on unmount: a write from before it may neither flash nor be announced. */
  const epoch = useRef(0);

  const stop = useCallback(() => {
    epoch.current++;
    clearTimeout(timer.current);
  }, []);
  useEffect(() => stop, [stop]);

  const copy = useCallback(async (text: string, announcement = "Copied to clipboard"): Promise<boolean> => {
    const { writeText = copyTextToClipboard, announce = true } = latest.current;
    const from = epoch.current;
    try {
      if ((await writeText(text)) === false) return false;
    } catch {
      return false;
    }
    if (from === epoch.current) {
      if (typeof announce === "function") announce(announcement);
      else if (announce) announceToPage(announcement);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), latest.current.durationMs ?? COPY_FLASH_MS);
    }
    return true;
  }, []);

  const reset = useCallback(() => {
    stop();
    setCopied(false);
  }, [stop]);

  return { copied, copy, reset };
}
