// The showcase's own state: the look store, the route, and each specimen's knobs. All of it is reachable from
// window.__LEDGER_LAB__, so a headless check can set any state without clicking.

import {
  createLookStore,
  isLookId,
  isLookProfileId,
  isThemeId,
  LOOK_IDS,
  LOOK_PROFILE_IDS,
  type LookProfileId,
  type LookState,
  THEME_IDS,
} from "@n-uf/ledger-ui/foundations";
import { useSyncExternalStore } from "react";
import { LIBRARY_EXPLORATIONS, LIBRARY_LAYERS, libraryPaths } from "./catalogue.ts";

export const LOOK_OPTIONS = {
  lookKey: "ledger-lab-look",
  themeKey: "ledger-lab-theme",
  eventName: "ledger-lab-look",
  defaultTheme: "system",
} as const;

const PROFILE_KEY = "ledger-lab-profile";

function storedProfile(): LookProfileId {
  try {
    const value = localStorage.getItem(PROFILE_KEY);
    return isLookProfileId(value) ? value : "compact";
  } catch {
    return "compact";
  }
}

export const lookStore = createLookStore({ ...LOOK_OPTIONS, profile: storedProfile() });

export function setProfile(profile: LookProfileId): void {
  if (!isLookProfileId(profile)) return;
  lookStore.setProfile(profile);
  try {
    localStorage.setItem(PROFILE_KEY, profile);
  } catch {}
}

// ---------- route ----------

const routeListeners = new Set<() => void>();
let currentPath = typeof location === "undefined" ? "/" : location.pathname;

function emitRoute(): void {
  for (const listener of [...routeListeners]) listener();
}

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    currentPath = location.pathname;
    emitRoute();
  });
}

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  if (path === currentPath) return;
  if (options.replace) history.replaceState(null, "", path);
  else history.pushState(null, "", path);
  currentPath = path;
  emitRoute();
}

export function usePath(): string {
  return useSyncExternalStore(
    (listener) => {
      routeListeners.add(listener);
      return () => routeListeners.delete(listener);
    },
    () => currentPath,
    () => "/",
  );
}

// ---------- specimen knobs ----------

export type Knobs = Readonly<Record<string, unknown>>;

const knobs = new Map<string, Knobs>();
const knobListeners = new Map<string, Set<() => void>>();

export function setKnobs(specimen: string, patch: Knobs): void {
  knobs.set(specimen, { ...(knobs.get(specimen) ?? {}), ...patch });
  for (const listener of [...(knobListeners.get(specimen) ?? [])]) listener();
}

export function resetKnobs(specimen?: string): void {
  const ids = specimen === undefined ? [...knobs.keys()] : [specimen];
  for (const id of ids) {
    knobs.delete(id);
    for (const listener of [...(knobListeners.get(id) ?? [])]) listener();
  }
}

const EMPTY: Knobs = Object.freeze({});

/** A specimen's knobs merged over its defaults, and a setter. */
export function useKnobs<T extends object>(specimen: string, defaults: T): [T, (patch: Partial<T>) => void] {
  const stored = useSyncExternalStore(
    (listener) => {
      let set = knobListeners.get(specimen);
      if (!set) {
        set = new Set();
        knobListeners.set(specimen, set);
      }
      set.add(listener);
      return () => set.delete(listener);
    },
    () => knobs.get(specimen) ?? EMPTY,
    () => EMPTY,
  );
  return [{ ...defaults, ...stored } as T, (patch) => setKnobs(specimen, patch as Knobs)];
}

// ---------- window.__LEDGER_LAB__ ----------

export interface LedgerLab {
  readonly version: 1;
  readonly looks: readonly string[];
  readonly themes: readonly string[];
  readonly profiles: readonly string[];
  readonly layers: readonly {
    id: string;
    title: string;
    parts: readonly { id: string; title: string; group?: string }[];
  }[];
  readonly explorations: readonly { id: string; title: string }[];
  readonly paths: readonly string[];
  getState(): LookState & { path: string };
  setLook(look: string): void;
  setTheme(theme: string): void;
  setProfile(profile: string): void;
  /** Sets look, theme and profile at once; unknown values are ignored. */
  setState(state: { look?: string; theme?: string; profile?: string }): void;
  navigate(path: string): void;
  /** Sets knobs on a specimen (e.g. `setKnobs("select", { disabled: true, size: "sm" })`). */
  setKnobs(specimen: string, patch: Knobs): void;
  getKnobs(specimen: string): Knobs;
  resetKnobs(specimen?: string): void;
  readonly presets: Readonly<Record<string, Readonly<Record<string, Knobs>>>>;
  applyPreset(name: string): boolean;
}

const PRESETS: Readonly<Record<string, Readonly<Record<string, Knobs>>>> = {
  default: {},
  "all-disabled": Object.fromEntries(
    ["checkbox", "segmented", "select", "date-input", "month-input"].map((id) => [id, { disabled: true }]),
  ),
  "all-dirty": Object.fromEntries(
    ["checkbox", "segmented", "select", "date-input", "month-input"].map((id) => [id, { dirty: true }]),
  ),
  "all-invalid": Object.fromEntries(
    ["checkbox", "segmented", "select", "date-input", "month-input"].map((id) => [id, { invalid: true }]),
  ),
  "all-small": Object.fromEntries(
    ["segmented", "select", "date-input", "month-input"].map((id) => [id, { size: "sm" }]),
  ),
  "tooltips-below": { tooltip: { side: "bottom", align: "start" } },
  "tooltips-off": { tooltip: { disabled: true } },
};

export function installLab(): LedgerLab {
  const lab: LedgerLab = {
    version: 1,
    looks: LOOK_IDS,
    themes: THEME_IDS,
    profiles: LOOK_PROFILE_IDS,
    layers: LIBRARY_LAYERS.map((layer) => ({
      id: layer.id,
      title: layer.title,
      parts: layer.parts.map((part) => ({ id: part.id, title: part.title, group: part.group })),
    })),
    explorations: LIBRARY_EXPLORATIONS.map((entry) => ({ id: entry.id, title: entry.title })),
    paths: libraryPaths(),
    getState: () => ({ ...lookStore.getSnapshot(), path: currentPath }),
    setLook: (look) => {
      if (isLookId(look)) lookStore.setLook(look);
    },
    setTheme: (theme) => {
      if (isThemeId(theme)) lookStore.setTheme(theme);
    },
    setProfile: (profile) => {
      if (isLookProfileId(profile)) setProfile(profile);
    },
    setState: (state) => {
      if (isLookId(state.look)) lookStore.setLook(state.look);
      if (isThemeId(state.theme)) lookStore.setTheme(state.theme);
      if (isLookProfileId(state.profile)) setProfile(state.profile);
    },
    navigate: (path) => navigate(path),
    setKnobs,
    getKnobs: (specimen) => knobs.get(specimen) ?? EMPTY,
    resetKnobs,
    presets: PRESETS,
    applyPreset: (name) => {
      const preset = PRESETS[name];
      if (!preset) return false;
      resetKnobs();
      for (const [id, patch] of Object.entries(preset)) setKnobs(id, patch);
      return true;
    },
  };
  (window as unknown as { __LEDGER_LAB__: LedgerLab }).__LEDGER_LAB__ = lab;
  return lab;
}
