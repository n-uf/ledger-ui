"use client";

import {
  type Context,
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";
import type { LookId, LookMeta, LookProfileId, LookState, ThemeId, ThemeMeta } from "./look.ts";
import type { LookStore } from "./store.ts";

const LookContext: Context<LookStore | null> = createContext<LookStore | null>(null);

export interface LookProviderProps {
  store: LookStore;
  children: ReactNode;
}

/** Makes a store available to `useLook()` below it. */
export function LookProvider({ store, children }: LookProviderProps): ReactElement {
  return <LookContext value={store}>{children}</LookContext>;
}

export interface UseLookResult extends LookState {
  setLook: (look: LookId) => void;
  setTheme: (theme: ThemeId) => void;
  setProfile: (profile: LookProfileId) => void;
  toggleTheme: () => void;
  looks: readonly LookMeta[];
  themes: readonly ThemeMeta[];
}

const noSubscription = (): (() => void) => () => {};
const noState = (): null => null;

/**
 * Like `useLook`, but null instead of throwing when there is no store and no provider. For controls that also accept
 * the state as props. Not part of the public API.
 */
export function useOptionalLook(store?: LookStore): UseLookResult | null {
  const provided = useContext(LookContext);
  const active = store ?? provided;
  const state = useSyncExternalStore<LookState | null>(
    active?.subscribe ?? noSubscription,
    active?.getSnapshot ?? noState,
    active?.getServerSnapshot ?? noState,
  );
  return useMemo(
    () =>
      active && state
        ? {
            ...state,
            setLook: active.setLook,
            setTheme: active.setTheme,
            setProfile: active.setProfile,
            toggleTheme: active.toggleTheme,
            looks: active.looks,
            themes: active.themes,
          }
        : null,
    [state, active],
  );
}

/** The state and setters of `store`, or of the nearest `LookProvider`'s store. Throws when there is neither. */
export function useLook(store?: LookStore): UseLookResult {
  const provided = useContext(LookContext);
  const active = store ?? provided;
  if (!active) throw new Error("useLook needs a store: pass one, or render it inside a LookProvider");
  const state = useSyncExternalStore(active.subscribe, active.getSnapshot, active.getServerSnapshot);
  return useMemo(
    () => ({
      ...state,
      setLook: active.setLook,
      setTheme: active.setTheme,
      setProfile: active.setProfile,
      toggleTheme: active.toggleTheme,
      looks: active.looks,
      themes: active.themes,
    }),
    [state, active],
  );
}
