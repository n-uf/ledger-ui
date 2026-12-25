// @vitest-environment happy-dom
import {
  type AnnounceOptions,
  announce,
  clearAnnouncement,
  isPlainLeftClick,
  linkClick,
  PHONE_MAX_WIDTH_PX,
  useMediaQuery,
  usePhone,
} from "@n-uf/ledger-ui/foundations";
import fc from "fast-check";
import { act, type MouseEvent, type ReactElement } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

// ---------- bug family 5: the live region ----------

describe("announce", () => {
  const region = () => document.querySelector<HTMLElement>("[data-lu-announcer]");
  const said = () => region()?.textContent ?? "";

  beforeEach(() => {
    vi.useFakeTimers();
    clearAnnouncement();
  });
  afterEach(() => clearAnnouncement());

  it("makes one hidden region on first use, without an inline style", () => {
    clearAnnouncement();
    expect(region()).toBeNull();
    announce("Copied");
    announce("Copied again");
    expect(document.querySelectorAll("[data-lu-announcer]")).toHaveLength(1);
    expect(region()!.className).toBe("lu-sr-only");
    expect(region()!.hasAttribute("style")).toBe(false);
    expect(region()!.getAttribute("role")).toBe("status");
    expect(region()!.getAttribute("aria-live")).toBe("polite");
    expect(region()!.getAttribute("aria-atomic")).toBe("true");
    announce("Lost the connection", { politeness: "assertive" });
    expect(region()!.getAttribute("role")).toBe("alert");
    expect(region()!.getAttribute("aria-live")).toBe("assertive");
  });

  it("writes after 30ms and clears 1500ms later", () => {
    announce("Copied");
    vi.advanceTimersByTime(29);
    expect(said()).toBe("");
    vi.advanceTimersByTime(1);
    expect(said()).toBe("Copied");
    vi.advanceTimersByTime(1499);
    expect(said()).toBe("Copied");
    vi.advanceTimersByTime(1);
    expect(said()).toBe("");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("empties and writes again for the same message, so it is said twice", () => {
    announce("Copied");
    vi.advanceTimersByTime(100);
    const texts: string[] = [];
    vi.spyOn(region()!, "textContent", "set").mockImplementation((value) => {
      texts.push(value ?? "");
    });
    announce("Copied");
    vi.advanceTimersByTime(30);
    expect(texts).toEqual(["", "Copied"]);
  });

  it("clearAnnouncement drops a waiting message and empties a written one", () => {
    announce("Copied");
    clearAnnouncement();
    vi.advanceTimersByTime(5000);
    expect(said()).toBe("");
    announce("Copied");
    vi.advanceTimersByTime(30);
    clearAnnouncement();
    expect(said()).toBe("");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("holds the newest message for its own time, whatever came before", () => {
    const step = fc.record({
      wait: fc.integer({ min: 0, max: 2000 }),
      text: fc.constantFrom("A", "B"),
      clearAfterMs: fc.option(fc.integer({ min: 1, max: 2000 }), { nil: undefined }),
    });
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 8 }), fc.integer({ min: 0, max: 2500 }), (steps, rest) => {
        clearAnnouncement();
        let newest: { text: string; age: number; stays: number } | undefined;
        const pass = (ms: number) => {
          vi.advanceTimersByTime(ms);
          if (newest) newest.age += ms;
          const live = newest && newest.age >= 30 && newest.age < 30 + newest.stays;
          expect(said()).toBe(live ? newest!.text : "");
        };
        for (const { wait, text, clearAfterMs } of steps) {
          pass(wait);
          const options: AnnounceOptions = clearAfterMs === undefined ? {} : { clearAfterMs };
          announce(text, options);
          newest = { text, age: 0, stays: clearAfterMs ?? 1500 };
          expect(vi.getTimerCount()).toBe(1);
        }
        pass(rest);
        expect(region()!.hasAttribute("style")).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("does nothing on a server", () => {
    vi.stubGlobal("document", undefined);
    expect(() => announce("Copied")).not.toThrow();
    expect(() => clearAnnouncement()).not.toThrow();
    expect(vi.getTimerCount()).toBe(0);
  });
});

// ---------- media queries ----------

/** A window of a given width that answers `(max-width: …px)`. */
class FakeMedia {
  width: number;
  readonly lists = new Map<string, EventTarget>();
  listeners = 0;

  constructor(width: number) {
    this.width = width;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => this.match(query));
  }

  match(query: string): MediaQueryList {
    const max = Number(/^\(max-width: (\d+)px\)$/.exec(query)?.[1]);
    const target = this.lists.get(query) ?? new EventTarget();
    this.lists.set(query, target);
    return {
      matches: this.width <= max,
      media: query,
      addEventListener: (type: string, listener: EventListener) => {
        this.listeners++;
        target.addEventListener(type, listener);
      },
      removeEventListener: (type: string, listener: EventListener) => {
        this.listeners--;
        target.removeEventListener(type, listener);
      },
    } as unknown as MediaQueryList;
  }

  resize(width: number): void {
    this.width = width;
    act(() => {
      for (const target of this.lists.values()) target.dispatchEvent(new Event("change"));
    });
  }
}

function Phone(props: { max?: number; fallback?: boolean }): string {
  return usePhone(props.max, props.fallback) ? "phone" : "desk";
}
function Query(props: { query: string; fallback?: boolean }): string {
  return String(useMediaQuery(props.query, props.fallback));
}

describe("useMediaQuery and usePhone", () => {
  let container: HTMLElement;
  let root: Root | undefined;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.body.appendChild(document.createElement("div"));
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
  });
  const show = (element: ReactElement) =>
    act(() => {
      root ??= createRoot(container);
      root.render(element);
    });

  it("is a phone up to and including 760px, and follows the window", () => {
    expect(PHONE_MAX_WIDTH_PX).toBe(760);
    const media = new FakeMedia(761);
    show(<Phone />);
    expect(container.textContent).toBe("desk");
    media.resize(760);
    expect(container.textContent).toBe("phone");
    show(<Phone max={500} />);
    expect(container.textContent).toBe("desk");
    media.resize(500);
    expect(container.textContent).toBe("phone");
  });

  it("listens to the current query only, and stops when it goes", () => {
    const media = new FakeMedia(600);
    show(<Query query="(max-width: 700px)" />);
    expect([container.textContent, media.listeners]).toEqual(["true", 1]);
    show(<Query query="(max-width: 500px)" />);
    expect([container.textContent, media.listeners]).toEqual(["false", 1]);
    act(() => root?.unmount());
    root = undefined;
    expect(media.listeners).toBe(0);
  });

  it("renders the fallback on a server, hydrates with it, then takes the window's answer", () => {
    new FakeMedia(400);
    expect(renderToString(<Phone />)).toBe("desk");
    expect(renderToString(<Phone fallback />)).toBe("phone");
    container.innerHTML = renderToString(<Phone />);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    act(() => {
      root = hydrateRoot(container, <Phone />);
    });
    expect(container.textContent).toBe("phone");
    expect(errors).not.toHaveBeenCalled();
  });

  it("keeps the fallback where media queries throw", () => {
    vi.spyOn(window, "matchMedia").mockImplementation(() => {
      throw new Error("no media queries");
    });
    show(<Query query="(max-width: 700px)" fallback />);
    expect(container.textContent).toBe("true");
  });
});

// ---------- links ----------

describe("isPlainLeftClick and linkClick", () => {
  const PLAIN = {
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
  };
  const NOT_PLAIN = [
    { button: 1 },
    { button: 2 },
    { metaKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { defaultPrevented: true },
  ];

  /** Clicks a link with these attributes: where the app went, and whether the browser was held back. */
  function click(attributes: Record<string, string>, event: Partial<typeof PLAIN> = {}) {
    const link = document.createElement("a");
    for (const [name, value] of Object.entries(attributes)) link.setAttribute(name, value);
    const navigate = vi.fn();
    const preventDefault = vi.fn();
    const handler = linkClick(navigate);
    handler({ ...PLAIN, ...event, currentTarget: link, preventDefault } as unknown as MouseEvent<HTMLAnchorElement>);
    return { went: navigate.mock.calls.map(([href]) => href), prevented: preventDefault.mock.calls.length > 0 };
  }
  const LEFT_ALONE = { went: [], prevented: false };

  it("takes a left click without modifiers that nothing has handled", () => {
    expect(isPlainLeftClick(PLAIN)).toBe(true);
    for (const change of NOT_PLAIN) {
      expect(isPlainLeftClick({ ...PLAIN, ...change }), JSON.stringify(change)).toBe(false);
      expect(click({ href: "/jobs" }, change), JSON.stringify(change)).toEqual(LEFT_ALONE);
    }
  });

  it("navigates to the href as written", () => {
    for (const href of ["/jobs?tab=all#top", "?page=2", "#top", `${window.location.origin}/jobs`]) {
      expect(click({ href }), href).toEqual({ went: [href], prevented: true });
    }
    const same: Record<string, string>[] = [
      { target: "_self" },
      { target: "_SELF" },
      { target: "" },
      { rel: "nofollow externals" },
    ];
    for (const extra of same) {
      expect(click({ href: "/jobs", ...extra }), JSON.stringify(extra)).toEqual({ went: ["/jobs"], prevented: true });
    }
  });

  it("leaves downloads, external links, other targets and other origins to the browser", () => {
    for (const attributes of [
      {},
      { href: "" },
      { href: "/report.csv", download: "" },
      { href: "/jobs", rel: "noopener External" },
      { href: "/jobs", target: "_blank" },
      { href: "/jobs", target: "side" },
      { href: "https://example.com/jobs" },
      { href: "//example.com/jobs" },
      { href: "mailto:team@example.com" },
    ]) {
      expect(click(attributes as Record<string, string>), JSON.stringify(attributes)).toEqual(LEFT_ALONE);
    }
  });
});
