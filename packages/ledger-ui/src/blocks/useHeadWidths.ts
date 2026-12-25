"use client";

import { type RefObject, useCallback, useLayoutEffect, useState } from "react";

/** A width in px per column. A column that is not drawn has none. */
export type ColWidths<K extends string = string> = Readonly<Partial<Record<K, number>>>;

export interface UseHeadWidthsOptions {
  /** Events on `window` that also measure again. */
  readonly remeasureEvent?: string | readonly string[];
  /** Measures again when it changes: the row count, or anything else that stands for what the cells hold. */
  readonly measureKey?: string | number;
}

const LOOK_ATTRIBUTES = ["data-look", "data-theme", "data-look-profile"];

/**
 * The width each header cell is drawn at, for `ResizeGrip`'s `currentWidth`. In a fixed-layout table whose `<col>`s add
 * up to less than the table, the browser shares out the rest, so a cell is wider than its `<col>` says and a grip that
 * started from the `<col>` would jump back.
 *
 * `headRef` is the row whose children are the header cells, in the order of `keys`. `roomRef` is the element whose width
 * the table follows. The cells are read after every render of the calling component (so a new `measureKey` needs only to
 * render it), and when the room changes width, on a new look, theme or profile, when fonts load and on `remeasureEvent`.
 * A head that is detached or not laid out keeps the widths it had. Empty before the first measurement.
 */
export function useHeadWidths<K extends string>(
  headRef: RefObject<HTMLElement | null>,
  roomRef: RefObject<HTMLElement | null>,
  keys: readonly K[],
  options: UseHeadWidthsOptions = {},
): ColWidths<K> {
  const [widths, read] = useDrawnWidths(headRef, keys);
  useRoomMoments(roomRef, options.remeasureEvent, read);
  return widths;
}

/** Internal: the drawn widths, read after every render, and what reads them again. */
export function useDrawnWidths<K extends string>(
  headRef: RefObject<HTMLElement | null>,
  keys: readonly K[],
): readonly [ColWidths<K>, () => void] {
  const [widths, setWidths] = useState({} as ColWidths<K>);
  // As a string, so an array written inline is not a new list on every render.
  const list = keys.join("\n");
  const read = useCallback((): void => {
    const head = headRef.current;
    if (!head?.isConnected || list === "") return;
    const next: Partial<Record<K, number>> = {};
    for (const [i, key] of (list.split("\n") as K[]).entries()) {
      const width = head.children[i]?.getBoundingClientRect().width ?? 0;
      if (width > 0) next[key] = Math.round(width);
    }
    // Not one cell has a width: the head is hidden, not empty.
    if (Object.keys(next).length === 0) return;
    setWidths((was) => (sameWidths(was, next) ? was : next));
  }, [headRef, list]);
  useLayoutEffect(read);
  return [widths, read];
}

/**
 * Internal: calls `onMoment` when something other than a render may have changed what a table measures: the room's
 * width, the look, the fonts, or one of `remeasureEvent`. It follows the ref, so a table that mounts later, or in place
 * of another, is watched as well.
 */
export function useRoomMoments(
  roomRef: RefObject<HTMLElement | null>,
  remeasureEvent: string | readonly string[] | undefined,
  onMoment: () => void,
): void {
  const [room, setRoom] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setRoom(roomRef.current));
  const eventsKey = (typeof remeasureEvent === "string" ? [remeasureEvent] : (remeasureEvent ?? [])).join("\n");

  // A layout effect, so the width it starts from is the one this commit was measured at.
  useLayoutEffect(() => {
    if (!room) return;
    let alive = true;
    const again = (): void => {
      if (alive) onMoment();
    };
    // Not `clientWidth`: a `<thead>` has none.
    let width = room.getBoundingClientRect().width;
    const resize = new ResizeObserver(() => {
      const now = room.getBoundingClientRect().width;
      if (now === width) return;
      width = now;
      again();
    });
    resize.observe(room);
    const look = new MutationObserver(again);
    for (const el of new Set([document.documentElement, room.closest("[data-ledger-scope]")])) {
      if (el) look.observe(el, { attributes: true, attributeFilter: LOOK_ATTRIBUTES });
    }
    const fonts = document.fonts as FontFaceSet | undefined;
    fonts?.addEventListener("loadingdone", again);
    fonts?.addEventListener("loadingerror", again);
    void fonts?.ready.then(again);
    const events = eventsKey === "" ? [] : eventsKey.split("\n");
    for (const event of events) window.addEventListener(event, again);
    return () => {
      alive = false;
      resize.disconnect();
      look.disconnect();
      fonts?.removeEventListener("loadingdone", again);
      fonts?.removeEventListener("loadingerror", again);
      for (const event of events) window.removeEventListener(event, again);
    };
  }, [room, eventsKey, onMoment]);
}

/** Internal. */
export function sameWidths<K extends string>(a: ColWidths<K>, b: ColWidths<K>): boolean {
  const names = Object.keys(b) as K[];
  return names.length === Object.keys(a).length && names.every((name) => a[name] === b[name]);
}
