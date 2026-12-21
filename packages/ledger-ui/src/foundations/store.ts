import { browserDocument, browserStorage, browserWindow, darkMedia } from "./browser.ts";
import {
  type InitialLookOptions,
  isLookId,
  isLookProfileId,
  isThemeId,
  LOOK_IDS,
  type LookId,
  type LookMeta,
  type LookProfileId,
  type LookState,
  lookDefaults,
  resolveLook,
  setLookAttributes,
  THEME_IDS,
  type ThemeId,
  type ThemeMeta,
} from "./look.ts";

export interface CreateLookStoreOptions extends InitialLookOptions {
  /**
   * Name of a CustomEvent on `window` for other code in the same page. The store dispatches it when a setter changes the
   * state (`detail` is the new `LookState`), and re-reads storage when someone else dispatches it.
   */
  eventName?: string;
  /** Replaces some of the default labels: "Warm paper", "Cool hairline", "Black ink", "Soft air", "Ice". */
  lookLabels?: Partial<Record<LookId, string>>;
  /** Replaces some of the default labels: "Light", "Dim". */
  themeLabels?: Partial<Record<ThemeId, string>>;
  /** Whether the store keeps the attributes on `<html>` up to date. Default: true. */
  syncDocument?: boolean;
  /** Where choices are kept. Default: `window.localStorage`. Null: in memory only. */
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
}

export interface LookStore {
  /** The current state: the same object until something changes. */
  getSnapshot(): LookState;
  /** The state a server renders: the defaults, with the light theme for `"system"`. Never reads the browser. */
  getServerSnapshot(): LookState;
  /**
   * Calls `listener` after each change; returns the unsubscribe function. The store listens to other tabs, the operating
   * system's theme and `eventName` only while it has subscribers, and catches up on the first subscription.
   */
  subscribe(listener: () => void): () => void;
  setLook(look: LookId): void;
  setTheme(theme: ThemeId): void;
  setProfile(profile: LookProfileId): void;
  toggleTheme(): void;
  readonly looks: readonly LookMeta[];
  readonly themes: readonly ThemeMeta[];
  /** Sets the three `data-` attributes on an element, e.g. a scoped preview. */
  applyToElement(el: HTMLElement): void;
  /** Drops every subscriber and browser listener. A later `subscribe` starts them again. */
  dispose(): void;
}

const LOOK_LABELS: Readonly<Record<LookId, string>> = {
  "s2-paper": "Warm paper",
  "s2-cool": "Cool hairline",
  "s2-ink": "Black ink",
  "s2-air": "Soft air",
  "s2-ice": "Ice",
};
const THEME_LABELS: Readonly<Record<ThemeId, string>> = { light: "Light", dark: "Dim" };

/** One stored setting. */
interface Setting<T extends string> {
  readonly key: string | undefined;
  readonly isValid: (value: unknown) => value is T;
  /** What the user picked, or null while the default applies. */
  chosen: T | null;
  /** The pick never reached storage, so what storage holds is older. */
  unsaved: boolean;
}

export function createLookStore(options: CreateLookStoreOptions = {}): LookStore {
  const { eventName, syncDocument = true } = options;
  const win = browserWindow();
  const root = syncDocument ? browserDocument()?.documentElement : undefined;
  const defaults = lookDefaults(options);
  const followsOs = defaults.theme === "system";

  const look: Setting<LookId> = { key: options.lookKey, isValid: isLookId, chosen: null, unsaved: false };
  const theme: Setting<ThemeId> = { key: options.themeKey, isValid: isThemeId, chosen: null, unsaved: false };
  let profile = defaults.profile;
  let osDark = false;

  const serverSnapshot = resolveLook(defaults, { look: null, theme: null }, false);
  let snapshot = serverSnapshot;

  const subscribers = new Set<{ readonly listener: () => void }>();
  let detach: (() => void) | null = null;
  let announcing = false;

  function openStorage(): Pick<Storage, "getItem" | "setItem"> | null {
    return options.storage === undefined ? browserStorage(win) : options.storage;
  }

  /** Reads a setting from storage. A value that is missing or not allowed means the default; a failed read, no change. */
  function pull<T extends string>(setting: Setting<T>): void {
    if (setting.key === undefined) return;
    try {
      const storage = openStorage();
      if (!storage) return;
      const value = storage.getItem(setting.key);
      setting.chosen = setting.isValid(value) ? value : null;
      setting.unsaved = false;
    } catch {}
  }

  function pullUnlessUnsaved(): void {
    if (!look.unsaved) pull(look);
    if (!theme.unsaved) pull(theme);
  }

  function choose<T extends string>(setting: Setting<T>, value: T): void {
    setting.chosen = value;
    setting.unsaved = true;
    if (setting.key === undefined) return;
    try {
      const storage = openStorage();
      if (!storage) return;
      storage.setItem(setting.key, value);
      setting.unsaved = false;
    } catch {}
  }

  /** Works out the state again; on a change replaces the snapshot, updates `<html>` and tells the subscribers. */
  function commit(): boolean {
    const next = resolveLook({ ...defaults, profile }, { look: look.chosen, theme: theme.chosen }, osDark);
    if (next.look === snapshot.look && next.theme === snapshot.theme && next.profile === snapshot.profile) return false;
    snapshot = next;
    if (root) setLookAttributes(root, snapshot);
    for (const subscriber of [...subscribers]) {
      if (subscribers.has(subscriber)) subscriber.listener();
    }
    return true;
  }

  /** After a setter: commits, then tells other code in the page. A change made while telling it is not announced again. */
  function commitAndAnnounce(): void {
    if (!commit() || eventName === undefined || !win || announcing) return;
    announcing = true;
    try {
      win.dispatchEvent(new CustomEvent(eventName, { detail: snapshot }));
    } finally {
      announcing = false;
    }
  }

  function onStorage(event: StorageEvent): void {
    // sessionStorage fires the same event.
    if (options.storage === undefined && event.storageArea && event.storageArea !== browserStorage(win)) return;
    // A null key: storage was cleared. Another tab wrote last, so an unsaved pick here gives way.
    if (event.key === null || event.key === look.key) pull(look);
    if (event.key === null || event.key === theme.key) pull(theme);
    commit();
  }

  /** Also runs for the store's own event, where it finds nothing new unless another listener wrote in between. */
  function onPageEvent(): void {
    pullUnlessUnsaved();
    commit();
  }

  function attach(): () => void {
    const media = followsOs ? darkMedia(win) : null;
    const onMedia = (): void => {
      osDark = media?.matches ?? false;
      // Code outside this store may have saved a theme since; a saved theme beats the system's.
      if (!theme.unsaved) pull(theme);
      commit();
    };
    win?.addEventListener("storage", onStorage);
    if (eventName !== undefined) win?.addEventListener(eventName, onPageEvent);
    media?.addEventListener("change", onMedia);

    osDark = media?.matches ?? false;
    pullUnlessUnsaved();
    commit();

    return () => {
      win?.removeEventListener("storage", onStorage);
      if (eventName !== undefined) win?.removeEventListener(eventName, onPageEvent);
      media?.removeEventListener("change", onMedia);
    };
  }

  function detachIfIdle(): void {
    if (subscribers.size > 0) return;
    detach?.();
    detach = null;
  }

  if (followsOs) osDark = darkMedia(win)?.matches ?? false;
  pull(look);
  pull(theme);
  commit();
  if (root) setLookAttributes(root, snapshot);

  const setTheme = (value: ThemeId): void => {
    if (!isThemeId(value)) return;
    choose(theme, value);
    commitAndAnnounce();
  };

  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => serverSnapshot,
    subscribe(listener) {
      detach ??= attach();
      const subscriber = { listener };
      subscribers.add(subscriber);
      return () => {
        if (subscribers.delete(subscriber)) detachIfIdle();
      };
    },
    setLook(value) {
      if (!isLookId(value)) return;
      choose(look, value);
      commitAndAnnounce();
    },
    setTheme,
    setProfile(value) {
      if (!isLookProfileId(value)) return;
      profile = value;
      commitAndAnnounce();
    },
    toggleTheme: () => setTheme(snapshot.theme === "dark" ? "light" : "dark"),
    looks: LOOK_IDS.map((id) => ({ id, label: options.lookLabels?.[id] ?? LOOK_LABELS[id] })),
    themes: THEME_IDS.map((id) => ({ id, label: options.themeLabels?.[id] ?? THEME_LABELS[id] })),
    applyToElement: (el) => setLookAttributes(el, snapshot),
    dispose() {
      subscribers.clear();
      detachIfIdle();
    },
  };
}
