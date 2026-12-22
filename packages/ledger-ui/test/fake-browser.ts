// A small stand-in for the parts of a browser the look store touches: one shared localStorage, a system theme, and tabs.

export class FakeBrowser {
  readonly data = new Map<string, string>();
  readonly tabs: FakeTab[] = [];
  osDark: boolean;

  constructor(osDark = false) {
    this.osDark = osDark;
  }

  openTab(): FakeTab {
    const tab = new FakeTab(this);
    this.tabs.push(tab);
    return tab;
  }

  flipOs(): void {
    this.osDark = !this.osDark;
    for (const tab of this.tabs) tab.media.dispatchEvent(new Event("change"));
  }

  /** A write or removal from outside every open tab, which all of them hear. */
  writeElsewhere(key: string, value: string | null): void {
    if (value === null) this.data.delete(key);
    else this.data.set(key, value);
    for (const tab of this.tabs) tab.fireStorage(key);
  }

  clearElsewhere(): void {
    this.data.clear();
    for (const tab of this.tabs) tab.fireStorage(null);
  }
}

export class FakeTab {
  readonly browser: FakeBrowser;
  readonly media: EventTarget & { matches: boolean };
  readonly window: EventTarget & Record<string, unknown>;
  readonly html: Record<string, string> = {};
  readonly document: { documentElement: { setAttribute(name: string, value: string): void } };
  readonly storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  /** Writes and removals this tab asked for, whether they went through or not. */
  writes = 0;
  getThrows = false;
  setThrows = false;
  accessThrows = false;
  /** Listeners now attached, by event name. */
  readonly attached = new Map<string, number>();

  constructor(browser: FakeBrowser) {
    this.browser = browser;
    const tab = this;
    this.storage = {
      getItem(key) {
        if (tab.getThrows) throw new Error("SecurityError");
        // A real Storage turns every key into a string: getItem(null) reads the key "null".
        return browser.data.get(String(key)) ?? null;
      },
      setItem(key, value) {
        tab.writes++;
        if (tab.setThrows) throw new Error("QuotaExceededError");
        const name = String(key);
        if (browser.data.get(name) === value) return;
        browser.data.set(name, value);
        for (const other of browser.tabs) if (other !== tab) other.fireStorage(name);
      },
      removeItem(key) {
        tab.writes++;
        if (tab.setThrows) throw new Error("SecurityError");
        const name = String(key);
        if (!browser.data.delete(name)) return;
        for (const other of browser.tabs) if (other !== tab) other.fireStorage(name);
      },
    };
    this.media = this.counted(new EventTarget(), "media:") as EventTarget & { matches: boolean };
    Object.defineProperty(this.media, "matches", { get: () => browser.osDark });
    this.window = this.counted(new EventTarget(), "") as EventTarget & Record<string, unknown>;
    this.window.matchMedia = () => this.media;
    Object.defineProperty(this.window, "localStorage", {
      get: () => {
        if (tab.accessThrows) throw new Error("SecurityError");
        return tab.storage;
      },
    });
    this.document = {
      documentElement: {
        setAttribute: (name, value) => {
          this.html[name] = value;
        },
      },
    };
  }

  fireStorage(key: string | null, storageArea: unknown = this.storage): void {
    this.window.dispatchEvent(Object.assign(new Event("storage"), { key, storageArea }));
  }

  /** Runs `body` with this tab's `window` and `document` as the globals. A store keeps the ones it was created with. */
  run<T>(body: () => T): T {
    const scope = globalThis as Record<string, unknown>;
    const before = { window: scope.window, document: scope.document };
    scope.window = this.window;
    scope.document = this.document;
    try {
      return body();
    } finally {
      for (const [name, value] of Object.entries(before)) {
        if (value === undefined) delete scope[name];
        else scope[name] = value;
      }
    }
  }

  private counted(target: EventTarget, prefix: string): EventTarget {
    const count = (name: string, by: number) => {
      const next = (this.attached.get(prefix + name) ?? 0) + by;
      if (next === 0) this.attached.delete(prefix + name);
      else this.attached.set(prefix + name, next);
    };
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    target.addEventListener = (name: string, listener: EventListenerOrEventListenerObject | null) => {
      count(name, 1);
      add(name, listener);
    };
    target.removeEventListener = (name: string, listener: EventListenerOrEventListenerObject | null) => {
      count(name, -1);
      remove(name, listener);
    };
    return target;
  }
}
