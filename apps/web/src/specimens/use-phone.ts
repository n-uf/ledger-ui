import { useSyncExternalStore } from "react";

const PHONE_QUERY = "(max-width: 640px)";

/** Whether the window is as narrow as a phone: the tiling pages then lay out and fold for one. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = matchMedia(PHONE_QUERY);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}
