import { runInNewContext } from "node:vm";
import {
  applyInitialLook,
  type CreateLookStoreOptions,
  createLookStore,
  getLookBootScript,
  isLookId,
  isLookProfileId,
  isThemeId,
  LOOK_IDS,
  LOOK_PROFILE_IDS,
  type LookId,
  type LookProfileId,
  type LookState,
  type LookStore,
  THEME_IDS,
  type ThemeId,
} from "@n-uf/ledger-ui/foundations";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { FakeBrowser, type FakeTab } from "./fake-browser.ts";

const SB = { lookKey: "sb-look", themeKey: "sb-theme" };
const NUF = { lookKey: "nuf-ui-look", themeKey: "nuf-ui-theme" };

const look = fc.constantFrom(...LOOK_IDS);
const theme = fc.constantFrom(...THEME_IDS);
const profile = fc.constantFrom(...LOOK_PROFILE_IDS);
const junk = fc.constantFrom("", "s2", "S2-INK", "Dark", "system", "null", "undefined", "__proto__", "constructor");
const stored = fc.option(fc.oneof(look, theme, junk), { nil: null });
const defaults = fc.record(
  { defaultLook: look, defaultTheme: fc.constantFrom(...THEME_IDS, "system" as const), profile },
  { requiredKeys: [] },
);

const attributes = (state: LookState) => ({
  "data-look": state.look,
  "data-theme": state.theme,
  "data-look-profile": state.profile,
});

function open(tab: FakeTab, options: CreateLookStoreOptions): { store: LookStore; changes: () => number } {
  const store = tab.run(() => createLookStore(options));
  let changes = 0;
  store.subscribe(() => {
    changes++;
  });
  return { store, changes: () => changes };
}

type Step =
  | { do: "setLook"; to: LookId }
  | { do: "setTheme"; to: ThemeId }
  | { do: "setProfile"; to: LookProfileId }
  | { do: "toggleTheme" }
  | { do: "storageEvent"; key: string | null; value: string | null }
  | { do: "storageThrow"; get: boolean; set: boolean }
  | { do: "osMediaFlip" };

const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ do: fc.constant("setLook" as const), to: look }),
  fc.record({ do: fc.constant("setTheme" as const), to: theme }),
  fc.record({ do: fc.constant("setProfile" as const), to: profile }),
  fc.record({ do: fc.constant("toggleTheme" as const) }),
  fc.record({
    do: fc.constant("storageEvent" as const),
    key: fc.constantFrom(null, SB.lookKey, SB.themeKey, NUF.lookKey, NUF.themeKey),
    value: stored,
  }),
  fc.record({ do: fc.constant("storageThrow" as const), get: fc.boolean(), set: fc.boolean() }),
  fc.record({ do: fc.constant("osMediaFlip" as const) }),
);

describe("one tab", () => {
  it("follows the rules through any trace, with a snapshot that is replaced only when it changes", () => {
    fc.assert(
      fc.property(defaults, fc.boolean(), fc.array(step, { maxLength: 40 }), (options, osDark, steps) => {
        const browser = new FakeBrowser(osDark);
        const tab = browser.openTab();
        const { store, changes } = open(tab, { ...SB, ...options });

        // The model: what the user picked in each setting, or null, and the rule that turns it into a state.
        let pickedLook: LookId | null = null;
        let pickedTheme: ThemeId | null = null;
        let themeUnsaved = false;
        let currentProfile: LookProfileId = options.profile ?? "compact";
        const expected = (): LookState => {
          const base = options.defaultTheme ?? "system";
          return {
            look: pickedLook ?? options.defaultLook ?? "s2-paper",
            theme: pickedTheme ?? (base === "system" ? (browser.osDark ? "dark" : "light") : base),
            profile: currentProfile,
          };
        };
        expect(store.getSnapshot()).toEqual(expected());

        for (const s of steps) {
          const before = store.getSnapshot();
          const changesBefore = changes();
          switch (s.do) {
            case "setLook":
              store.setLook(s.to);
              pickedLook = s.to;
              break;
            case "setTheme":
              store.setTheme(s.to);
              pickedTheme = s.to;
              themeUnsaved = tab.setThrows;
              break;
            case "toggleTheme":
              store.toggleTheme();
              pickedTheme = before.theme === "dark" ? "light" : "dark";
              themeUnsaved = tab.setThrows;
              break;
            case "setProfile":
              store.setProfile(s.to);
              currentProfile = s.to;
              break;
            case "storageThrow":
              tab.getThrows = s.get;
              tab.setThrows = s.set;
              break;
            case "storageEvent":
              if (s.key === null) browser.clearElsewhere();
              else browser.writeElsewhere(s.key, s.value);
              if (tab.getThrows) break;
              if (s.key === null || s.key === SB.lookKey) {
                pickedLook = s.key !== null && isLookId(s.value) ? s.value : null;
              }
              if (s.key === null || s.key === SB.themeKey) {
                pickedTheme = s.key !== null && isThemeId(s.value) ? s.value : null;
                themeUnsaved = false;
              }
              break;
            case "osMediaFlip": {
              browser.flipOs();
              // A theme written while reads failed is found on the next look at storage.
              const saved = browser.data.get(SB.themeKey);
              const readsTheme = (options.defaultTheme ?? "system") === "system" && !tab.getThrows && !themeUnsaved;
              if (readsTheme) pickedTheme = isThemeId(saved) ? saved : null;
              break;
            }
          }

          const after = store.getSnapshot();
          expect(after).toEqual(expected());
          expect(isLookId(after.look) && isThemeId(after.theme) && isLookProfileId(after.profile)).toBe(true);
          expect(store.getSnapshot()).toBe(after);
          expect(tab.html).toEqual(attributes(after));
          const changed = JSON.stringify(after) !== JSON.stringify(before);
          expect(Object.is(after, before)).toBe(!changed);
          expect(changes() - changesBefore).toBe(changed ? 1 : 0);
        }
      }),
      { numRuns: 1500 },
    );
  });

  it("follows the system theme only while the default is the system's and the user picked none", () => {
    fc.assert(
      fc.property(defaults, fc.boolean(), fc.option(fc.oneof(theme, junk), { nil: null }), (options, osDark, saved) => {
        const browser = new FakeBrowser(osDark);
        if (saved !== null) browser.data.set(SB.themeKey, saved);
        const { store } = open(browser.openTab(), { ...SB, ...options });
        const before = store.getSnapshot().theme;
        browser.flipOs();
        const follows = (options.defaultTheme ?? "system") === "system" && !isThemeId(saved);
        expect(store.getSnapshot().theme !== before).toBe(follows);
      }),
    );
  });

  it("keeps a pick over the system theme when storage refuses it or there is no key", () => {
    for (const options of [SB, {}]) {
      const browser = new FakeBrowser(false);
      const tab = browser.openTab();
      tab.setThrows = true;
      const { store } = open(tab, options);
      store.setTheme("light");
      browser.flipOs();
      expect(store.getSnapshot().theme).toBe("light");
    }
  });

  it("ignores values that are not allowed", () => {
    const { store, changes } = open(new FakeBrowser().openTab(), SB);
    store.setLook("s2-none" as LookId);
    store.setTheme("system" as ThemeId);
    store.setProfile("wide" as LookProfileId);
    expect(store.getSnapshot()).toEqual({ look: "s2-paper", theme: "light", profile: "compact" });
    expect(changes()).toBe(0);
  });

  it("ignores sessionStorage events for the same key", () => {
    const browser = new FakeBrowser();
    const tab = browser.openTab();
    tab.setThrows = true;
    const { store } = open(tab, SB);
    store.setLook("s2-ink");
    tab.fireStorage(SB.lookKey, { name: "sessionStorage" });
    tab.fireStorage(null, { name: "sessionStorage" });
    expect(store.getSnapshot().look).toBe("s2-ink");
  });

  it("uses the storage it is given, and none when given null", () => {
    const browser = new FakeBrowser();
    browser.data.set(SB.lookKey, "s2-air");
    const own = new Map([[SB.lookKey, "s2-ice"]]);
    const storage = {
      getItem: (k: string) => own.get(k) ?? null,
      setItem: (k: string, v: string) => void own.set(k, v),
    };
    const custom = open(browser.openTab(), { ...SB, storage }).store;
    const none = open(browser.openTab(), { ...SB, storage: null }).store;
    expect([custom.getSnapshot().look, none.getSnapshot().look]).toEqual(["s2-ice", "s2-paper"]);
    custom.setLook("s2-ink");
    none.setLook("s2-cool");
    expect([own.get(SB.lookKey), browser.data.get(SB.lookKey)]).toEqual(["s2-ink", "s2-air"]);
    expect(none.getSnapshot().look).toBe("s2-cool");
  });
});

describe("listeners", () => {
  it("attach with the first subscriber, detach with the last, and catch up in between", () => {
    const browser = new FakeBrowser(false);
    const tab = browser.openTab();
    const store = tab.run(() => createLookStore({ ...SB, eventName: "sb-look" }));
    expect(tab.attached.size).toBe(0);

    const listener = vi.fn();
    const offA = store.subscribe(listener);
    const offB = store.subscribe(listener);
    const all = new Map([
      ["storage", 1],
      ["sb-look", 1],
      ["media:change", 1],
    ]);
    expect(tab.attached).toEqual(all);
    offA();
    offA();
    expect(tab.attached).toEqual(all);
    store.setLook("s2-ink");
    expect(listener).toHaveBeenCalledTimes(1);
    offB();
    expect(tab.attached.size).toBe(0);

    browser.writeElsewhere(SB.lookKey, "s2-ice");
    browser.flipOs();
    expect(store.getSnapshot()).toEqual({ look: "s2-ink", theme: "light", profile: "compact" });
    store.subscribe(listener);
    expect(store.getSnapshot()).toEqual({ look: "s2-ice", theme: "dark", profile: "compact" });
    expect(tab.html).toEqual(attributes(store.getSnapshot()));

    store.dispose();
    expect(tab.attached.size).toBe(0);
    store.setLook("s2-air");
    expect(listener).toHaveBeenCalledTimes(1);
    store.subscribe(listener);
    expect(tab.attached).toEqual(all);
  });

  it("does not call a subscriber that an earlier one removed during the same change", () => {
    const store = new FakeBrowser().openTab().run(() => createLookStore(SB));
    const second = vi.fn();
    let offSecond = () => {};
    store.subscribe(() => offSecond());
    offSecond = store.subscribe(second);
    store.setLook("s2-ink");
    expect(second).not.toHaveBeenCalled();
  });

  it("does not listen to the system theme when the default is a fixed one", () => {
    const tab = new FakeBrowser(true).openTab();
    const { store } = open(tab, { ...NUF, defaultTheme: "light" });
    expect(tab.attached).toEqual(new Map([["storage", 1]]));
    expect(store.getSnapshot().theme).toBe("light");
  });

  it("catching up does not undo a pick that storage refused", () => {
    const browser = new FakeBrowser();
    browser.data.set(SB.lookKey, "s2-ice");
    const tab = browser.openTab();
    tab.setThrows = true;
    const store = tab.run(() => createLookStore(SB));
    store.setLook("s2-ink");
    store.subscribe(() => {});
    expect(store.getSnapshot().look).toBe("s2-ink");
  });

  it("catching up does not undo a theme that storage refused, before subscribing and on the page event", () => {
    const browser = new FakeBrowser();
    browser.data.set(SB.themeKey, "dark");
    const tab = browser.openTab();
    tab.setThrows = true;
    const store = tab.run(() => createLookStore({ ...SB, eventName: "sb-look", defaultTheme: "light" }));
    expect(store.getSnapshot().theme).toBe("dark");
    store.setTheme("light");
    expect(store.getSnapshot().theme).toBe("light");
    store.subscribe(() => {});
    expect(store.getSnapshot().theme).toBe("light");
    tab.window.dispatchEvent(new Event("sb-look"));
    expect(store.getSnapshot().theme).toBe("light");
    expect(browser.data.get(SB.themeKey)).toBe("dark");
  });
});

describe("several tabs and stores", () => {
  const act = fc.record({
    who: fc.nat({ max: 3 }),
    act: fc.oneof(
      fc.record({ look }),
      fc.record({ theme }),
      fc.constant("toggle" as const),
      fc.constant("clear" as const),
      fc.constant("flip" as const),
    ),
  });

  it("tabs with the same keys agree after every step, and stores with other keys are untouched", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.array(act, { maxLength: 30 }), (osDark, acts) => {
        const browser = new FakeBrowser(osDark);
        const tabs = [browser.openTab(), browser.openTab()];
        // Two tabs, each with a store of either app.
        const sb = tabs.map((tab) => open(tab, { ...SB, syncDocument: false }).store);
        const nuf = tabs.map((tab) => open(tab, { ...NUF, defaultTheme: "light" }).store);
        const stores = [...sb, ...nuf];
        const agree = ([a, b]: LookStore[]) => expect(a!.getSnapshot()).toEqual(b!.getSnapshot());

        for (const { who, act } of acts) {
          const others = who < 2 ? nuf : sb;
          const untouched = others.map((store) => store.getSnapshot());
          const store = stores[who]!;
          if (act === "clear") browser.clearElsewhere();
          else if (act === "flip") browser.flipOs();
          else {
            if (act === "toggle") store.toggleTheme();
            else if ("look" in act) store.setLook(act.look);
            else store.setTheme(act.theme);
            others.forEach((other, i) => {
              expect(other.getSnapshot()).toBe(untouched[i]);
            });
          }
          agree(sb);
          agree(nuf);
          if (act === "clear") {
            expect(sb[0]!.getSnapshot()).toMatchObject({ look: "s2-paper", theme: browser.osDark ? "dark" : "light" });
            expect(nuf[0]!.getSnapshot()).toMatchObject({ look: "s2-paper", theme: "light" });
          }
        }
      }),
      { numRuns: 500 },
    );
  });

  it("stores in one page agree through the page event, and never answer it with another", () => {
    const tab = new FakeBrowser().openTab();
    const options = { ...SB, eventName: "sb-look" };
    const a = open(tab, options);
    const b = open(tab, options);
    const other = open(tab, { ...NUF, eventName: "sb-look", syncDocument: false });
    const details: unknown[] = [];
    tab.window.addEventListener("sb-look", (event) => details.push((event as CustomEvent).detail));

    a.store.setLook("s2-ink");
    b.store.toggleTheme();
    expect(a.store.getSnapshot()).toEqual({ look: "s2-ink", theme: "dark", profile: "compact" });
    expect(b.store.getSnapshot()).toEqual(a.store.getSnapshot());
    expect(details).toEqual([{ look: "s2-ink", theme: "light", profile: "compact" }, a.store.getSnapshot()]);
    expect([a.changes(), b.changes(), other.changes()]).toEqual([2, 2, 0]);

    a.store.setLook("s2-ink");
    expect(details).toHaveLength(2);
  });

  it("does not loop when a page listener changes the look again", () => {
    const tab = new FakeBrowser().openTab();
    const { store } = open(tab, { ...SB, eventName: "sb-look" });
    let heard = 0;
    tab.window.addEventListener("sb-look", () => {
      heard++;
      store.setLook(store.getSnapshot().look === "s2-ink" ? "s2-ice" : "s2-ink");
    });
    store.setLook("s2-ink");
    expect(heard).toBe(1);
    expect(store.getSnapshot().look).toBe("s2-ice");
  });

  it("hears a page listener that answers the store's event with its own write and event", () => {
    const browser = new FakeBrowser();
    const tab = browser.openTab();
    const { store } = open(tab, { ...SB, eventName: "sb-look" });
    let answered = false;
    tab.window.addEventListener("sb-look", () => {
      if (answered) return;
      answered = true;
      browser.data.set(SB.lookKey, "s2-air");
      tab.window.dispatchEvent(new Event("sb-look"));
    });
    store.setLook("s2-ink");
    expect(store.getSnapshot().look).toBe("s2-air");
  });

  it("picks up what other code in the page wrote before it dispatched the event", () => {
    const browser = new FakeBrowser();
    const tab = browser.openTab();
    const { store } = open(tab, { ...SB, eventName: "sb-look" });
    browser.data.set(SB.lookKey, "s2-air");
    tab.window.dispatchEvent(new Event("sb-look"));
    expect(store.getSnapshot().look).toBe("s2-air");
  });
});

describe("on a server", () => {
  it("returns the defaults without reading storage, even Node's own localStorage", () => {
    const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    const read = vi.fn(() => {
      throw new Error("read the global localStorage");
    });
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get: read });
    try {
      // With an event name too: a server has no window to dispatch it on.
      const store = createLookStore({ ...SB, eventName: "sb-look", defaultLook: "s2-ice", profile: "expressive" });
      const state = { look: "s2-ice", theme: "light", profile: "expressive" };
      expect(store.getSnapshot()).toEqual(state);
      expect(store.getServerSnapshot()).toEqual(state);
      const off = store.subscribe(() => {});
      store.setLook("s2-ink");
      off();
      expect(applyInitialLook({ ...SB, defaultLook: "s2-ice", profile: "expressive" })).toEqual(state);
      expect(read).not.toHaveBeenCalled();
    } finally {
      if (before) Object.defineProperty(globalThis, "localStorage", before);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  it("the server snapshot is one object that no change in the browser reaches", () => {
    fc.assert(
      fc.property(defaults, fc.boolean(), stored, stored, theme, (options, osDark, savedLook, savedTheme, pick) => {
        const browser = new FakeBrowser(osDark);
        if (savedLook !== null) browser.data.set(SB.lookKey, savedLook);
        if (savedTheme !== null) browser.data.set(SB.themeKey, savedTheme);
        const { store } = open(browser.openTab(), { ...SB, ...options });
        const server = store.getServerSnapshot();
        store.setTheme(pick);
        store.setLook("s2-ink");
        store.setProfile("expressive");
        browser.flipOs();
        expect(store.getServerSnapshot()).toBe(server);
        // Exactly what a real server renders with these options.
        expect(server).toEqual(createLookStore({ ...SB, ...options }).getServerSnapshot());
      }),
    );
  });
});

describe("before the first render", () => {
  /** Runs the script the way a page does: names resolve on the global, where reading localStorage itself can throw. */
  function boot(tab: FakeTab, script: string): void {
    const page = { document: tab.document, matchMedia: tab.window.matchMedia };
    Object.defineProperty(page, "localStorage", { get: () => tab.window.localStorage });
    runInNewContext(script, page);
  }

  it("applyInitialLook, the inline script and the store set the same attributes", () => {
    const key = fc.option(
      fc.oneof(fc.constantFrom("sb-look", "", "</script><!--", "a\"b\\c'", "\u2028\u2029&"), fc.string()),
      {
        nil: undefined,
      },
    );
    fc.assert(
      fc.property(
        defaults,
        fc.record({ lookKey: key, themeKey: key }),
        fc.record({ osDark: fc.boolean(), look: stored, theme: stored }),
        fc.record({ getThrows: fc.boolean(), accessThrows: fc.boolean(), noMedia: fc.boolean() }),
        (base, keys, saved, faults) => {
          const browser = new FakeBrowser(saved.osDark);
          if (keys.lookKey !== undefined && saved.look !== null) browser.data.set(keys.lookKey, saved.look);
          if (keys.themeKey !== undefined && saved.theme !== null) browser.data.set(keys.themeKey, saved.theme);
          const openTab = () => {
            const tab = Object.assign(browser.openTab(), {
              getThrows: faults.getThrows,
              accessThrows: faults.accessThrows,
            });
            if (faults.noMedia) delete tab.window.matchMedia;
            return tab;
          };
          const options = { ...base, ...keys };
          const [byCall, byScript, byStore] = [openTab(), openTab(), openTab()];

          const state = byCall.run(() => applyInitialLook(options));
          expect(byCall.html).toEqual(attributes(state));
          const script = getLookBootScript(options);
          expect(script).not.toMatch(/[<>&\u2028\u2029]/);
          boot(byScript, script);
          expect(byScript.html).toEqual(attributes(state));
          expect(byStore.run(() => createLookStore(options)).getSnapshot()).toEqual(state);
          expect(byStore.html).toEqual(attributes(state));
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("the script also runs as a plain function body", () => {
    const tab = new FakeBrowser(true).openTab();
    tab.browser.data.set(SB.lookKey, "s2-ink");
    const run = new Function("document", "localStorage", "matchMedia", getLookBootScript(SB));
    run(tab.document, tab.storage, tab.window.matchMedia);
    expect(tab.html).toEqual({ "data-look": "s2-ink", "data-theme": "dark", "data-look-profile": "compact" });
  });

  it("falls back to the built-in defaults when JavaScript passes ones that are not allowed", () => {
    const wrong = { defaultLook: "x", defaultTheme: "x", profile: "x" } as unknown as CreateLookStoreOptions;
    const tab = new FakeBrowser(true).openTab();
    boot(tab, getLookBootScript(wrong));
    expect(tab.html).toEqual({ "data-look": "s2-paper", "data-theme": "dark", "data-look-profile": "compact" });
    expect(createLookStore(wrong).getServerSnapshot()).toEqual({
      look: "s2-paper",
      theme: "light",
      profile: "compact",
    });
  });
});

describe("labels and elements", () => {
  it("lists every look and theme in order, with the labels an app replaces", () => {
    const store = createLookStore({ lookLabels: { "s2-paper": "Ledger Light" }, themeLabels: { dark: "Dark" } });
    expect(store.looks.map((l) => l.id)).toEqual(LOOK_IDS);
    expect(store.looks.map((l) => l.label)).toEqual(["Ledger Light", "Cool hairline", "Black ink", "Soft air", "Ice"]);
    expect(store.themes).toEqual([
      { id: "light", label: "Light" },
      { id: "dark", label: "Dark" },
    ]);
  });

  it("writes the state to any element, and leaves <html> alone when told to", () => {
    const tab = new FakeBrowser().openTab();
    const { store } = open(tab, { syncDocument: false, profile: "expressive" });
    const attrs: Record<string, string> = {};
    const el = {
      setAttribute(name: string, value: string) {
        attrs[name] = value;
      },
    };
    store.applyToElement(el as unknown as HTMLElement);
    expect(attrs).toEqual(attributes(store.getSnapshot()));
    expect(tab.html).toEqual({});
  });
});
