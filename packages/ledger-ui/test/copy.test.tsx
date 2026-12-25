// @vitest-environment happy-dom
// Bug family 5: "Copied" shows for exactly as long as it should, only after a write that worked, and moves nothing; the
// clipboard fallback leaves the page as it was, inside a modal too.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  COPY_FLASH_MS,
  CopyButton,
  type CopyButtonProps,
  copyTextToClipboard,
  FlashLabel,
  Modal,
  type UseCopyFlashOptions,
  type UseCopyFlashResult,
  useCopyFlash,
} from "@n-uf/ledger-ui/controls";
import fc from "fast-check";
import { act, createRef, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let container: HTMLElement;
let root: Root | undefined;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  container = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.runAllTimers();
  document.body.innerHTML = "";
  Reflect.deleteProperty(document, "execCommand");
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function render(element: ReactElement): void {
  act(() => {
    root ??= createRoot(container);
    root.render(element);
  });
}

const $ = <T extends Element = HTMLElement>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const said = (): string => document.querySelector("[data-lu-announcer]")?.textContent ?? "";

/** The async clipboard is there and works, refuses, or is missing as on plain HTTP. */
function clipboard(kind: "works" | "refuses" | "missing"): ReturnType<typeof vi.fn> {
  const writeText = vi.fn(async () => {
    if (kind === "refuses") throw new DOMException("no", "NotAllowedError");
  });
  vi.spyOn(navigator, "clipboard", "get").mockReturnValue(
    (kind === "missing" ? undefined : { writeText }) as unknown as Clipboard,
  );
  return writeText;
}

interface CommandLog {
  text: string | null;
  field: HTMLTextAreaElement | null;
  focused: boolean;
  html: string;
}

/** `execCommand("copy")` as a browser runs it: it asks the focused element's page what to copy. */
function copyCommand(result: boolean | "throws"): CommandLog {
  const log: CommandLog = { text: null, field: null, focused: false, html: "" };
  document.execCommand = (name) => {
    if (result === "throws") throw new Error("no");
    const field = document.activeElement;
    log.focused = field instanceof HTMLTextAreaElement;
    if (name !== "copy" || !(field instanceof HTMLTextAreaElement)) return false;
    log.field = field;
    log.html = field.outerHTML;
    const setData = (_type: string, text: string): void => {
      log.text = text;
    };
    const event = Object.assign(new Event("copy", { bubbles: true, cancelable: true }), { clipboardData: { setData } });
    field.dispatchEvent(event);
    return result;
  };
  return log;
}

describe("copyTextToClipboard", () => {
  it("uses the async clipboard when it may, and the copy command when that is missing or refuses", async () => {
    const text = "two  spaces\nand a line";
    const writeText = clipboard("works");
    const command = copyCommand(true);
    expect(await copyTextToClipboard(text)).toBe(true);
    expect(writeText).toHaveBeenCalledWith(text);
    expect(command.field).toBeNull();
    for (const kind of ["refuses", "missing"] as const) {
      clipboard(kind);
      const log = copyCommand(true);
      expect(await copyTextToClipboard(text)).toBe(true);
      expect(log.text).toBe(text);
    }
  });

  it("says no when both fail, and leaves nothing behind", async () => {
    clipboard("missing");
    expect(await copyTextToClipboard("x")).toBe(false);
    for (const result of [false, "throws"] as const) {
      copyCommand(result);
      expect(await copyTextToClipboard("x")).toBe(false);
      expect(document.querySelector("textarea")).toBeNull();
    }
  });

  it("puts back the focus, a field's own selection and the page's, scrolls nothing and sets no inline style", async () => {
    clipboard("missing");
    const input = document.body.appendChild(document.createElement("input"));
    const text = document.body.appendChild(document.createElement("p"));
    text.textContent = "Some words to select";
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    const setAttribute = vi.spyOn(Element.prototype, "setAttribute");

    input.value = "123456";
    input.focus();
    input.setSelectionRange(1, 4);
    focus.mockClear();
    const log = copyCommand(true);
    await copyTextToClipboard("x");
    expect(log.focused).toBe(true);
    expect(log.field?.readOnly).toBe(true);
    expect(log.html).toContain("data-lu-focus-exempt");
    expect(log.html).not.toContain("style=");
    expect(setAttribute.mock.calls.map(([name]) => name)).not.toContain("style");
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }], [{ preventScroll: true }]]);
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([1, 4]);

    input.blur();
    const range = document.createRange();
    range.setStart(text.firstChild!, 5);
    range.setEnd(text.firstChild!, 10);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    copyCommand(true);
    await copyTextToClipboard("x");
    expect(document.getSelection()!.toString()).toBe("words");
  });

  it("works inside a modal, whose focus trap lets the field have the focus", async () => {
    clipboard("missing");
    const log = copyCommand(true);
    render(
      <Modal open onClose={() => {}} aria-label="Run">
        <CopyButton text="pnpm check" />
      </Modal>,
    );
    const button = $(".lu-copy");
    expect(document.activeElement).toBe(button);
    await act(async () => button.click());
    expect(log.text).toBe("pnpm check");
    expect(button.hasAttribute("data-copied")).toBe(true);
    expect(document.activeElement).toBe(button);
  });
});

let flash: UseCopyFlashResult;
/** Hands the hook's latest result to the test. */
function Probe(props: UseCopyFlashOptions): null {
  flash = useCopyFlash(props);
  return null;
}

describe("useCopyFlash", () => {
  it("is on for durationMs from every write that worked, and off otherwise", async () => {
    const outcome = fc.constantFrom<boolean | "throws">(true, false, "throws");
    const click = fc.record({ gap: fc.integer({ min: 5, max: 2000 }), ok: outcome });
    await fc.assert(
      fc.asyncProperty(
        fc.array(click, { minLength: 1, maxLength: 8 }),
        fc.constantFrom(undefined, 300),
        async (clicks, durationMs) => {
          act(() => root?.unmount());
          root = undefined;
          const announced: string[] = [];
          let next: boolean | "throws" = true;
          render(
            <Probe
              durationMs={durationMs}
              announce={(message) => announced.push(message)}
              writeText={() => {
                if (next === "throws") throw new Error("no");
                return next;
              }}
            />,
          );
          let now = 0;
          let last = Number.NEGATIVE_INFINITY;
          const lasts = durationMs ?? COPY_FLASH_MS;
          for (const [i, { gap, ok }] of clicks.entries()) {
            // Just before and at the end of the flash, when it ends within this gap.
            const end = now + gap;
            for (const stop of [last + lasts - 1, last + lasts, end]) {
              if (stop <= now || stop > end) continue;
              await advance(stop - now);
              now = stop;
              expect(flash.copied).toBe(now - last < lasts);
            }
            next = ok;
            let result: boolean | undefined;
            await act(async () => {
              result = await flash.copy(`t${i}`, `said ${i}`);
            });
            expect(result).toBe(ok === true);
            if (ok === true) last = now;
            expect(flash.copied).toBe(now - last < lasts);
            expect(announced.at(-1) === `said ${i}`).toBe(ok === true);
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it("reset ends it, and a write from before then, or from before it unmounts, no longer starts one", async () => {
    let finish: (() => void) | undefined;
    render(<Probe announce={false} writeText={() => new Promise<void>((done) => (finish = done))} />);
    let pending = flash.copy("a");
    await act(async () => finish!());
    expect(await pending).toBe(true);
    expect(flash.copied).toBe(true);
    act(() => flash.reset());
    expect(flash.copied).toBe(false);
    pending = flash.copy("b");
    act(() => flash.reset());
    await act(async () => finish!());
    expect(await pending).toBe(true);
    expect(flash.copied).toBe(false);
    const error = vi.spyOn(console, "error");
    pending = flash.copy("c");
    render(<i />);
    finish!();
    expect(await pending).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(error).not.toHaveBeenCalled();
  });

  it("does not announce when a stale async write resolves after reset or unmount", async () => {
    let finish: (() => void) | undefined;
    const announced: string[] = [];
    const draw = (announce: UseCopyFlashOptions["announce"]): void =>
      render(<Probe announce={announce} writeText={() => new Promise<void>((done) => (finish = done))} />);

    // Custom announcer: reset before resolve, then unmount before resolve.
    draw((message) => announced.push(message));
    let pending = flash.copy("a", "first");
    act(() => flash.reset());
    await act(async () => finish!());
    expect(await pending).toBe(true);
    expect(announced).toEqual([]);

    pending = flash.copy("b", "second");
    render(<i />);
    await act(async () => finish!());
    expect(await pending).toBe(true);
    expect(announced).toEqual([]);

    // Default page announcer: neither reset nor unmount schedules a live-region timer.
    draw(true);
    pending = flash.copy("c", "third");
    act(() => flash.reset());
    await act(async () => finish!());
    expect(await pending).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await advance(30);
    expect(said()).toBe("");

    pending = flash.copy("d", "fourth");
    render(<i />);
    await act(async () => finish!());
    expect(await pending).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await advance(30);
    expect(said()).toBe("");
  });
});

describe("CopyButton", () => {
  it("copies, shows and announces it; a failed write does neither and says so to onCopy", async () => {
    const onCopy = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    const draw = (props: Partial<CopyButtonProps>): void =>
      render(<CopyButton ref={ref} text={() => "late"} onCopy={onCopy} {...props} />);
    const writeText = clipboard("works");
    draw({});
    expect(ref.current?.textContent).toBe("Copy✓ Copied");
    await act(async () => ref.current!.click());
    expect(writeText).toHaveBeenCalledWith("late");
    expect(onCopy).toHaveBeenLastCalledWith(true);
    expect(ref.current!.hasAttribute("data-copied")).toBe(true);
    await advance(30);
    expect(said()).toBe("Copied to clipboard");
    await advance(COPY_FLASH_MS);
    expect(ref.current!.hasAttribute("data-copied")).toBe(false);
    expect(said()).toBe("");

    draw({ writeText: () => false, announcement: "Token copied", size: "sm" });
    await act(async () => ref.current!.click());
    await advance(30);
    expect(onCopy).toHaveBeenLastCalledWith(false);
    expect(ref.current!.hasAttribute("data-copied")).toBe(false);
    expect(said()).toBe("");
    expect(ref.current!.dataset.size).toBe("sm");

    draw({ announcement: "Token copied" });
    await act(async () => ref.current!.click());
    await advance(30);
    expect(said()).toBe("Token copied");
  });

  it("keeps its name while it says Copied, and takes an icon", () => {
    render(
      <>
        <CopyButton text="x" icon={<svg id="icon" />} label="Copy id" />
        <CopyButton text="x" label={<svg />} copiedLabel="✓" aria-label="Copy the command" disabled />
      </>,
    );
    const [first, second] = [...document.querySelectorAll<HTMLButtonElement>(".lu-copy")];
    expect(first!.querySelector(".lu-copy-icon #icon")).not.toBeNull();
    expect(first!.querySelector(".lu-flash-label")?.hasAttribute("aria-hidden")).toBe(false);
    expect(first!.querySelector(".lu-flash-copied")?.getAttribute("aria-hidden")).toBe("true");
    expect(second!.getAttribute("aria-label")).toBe("Copy the command");
    expect(second!.disabled).toBe(true);
  });

  it("takes data-* for its button, which never replace what the kit sets there", async () => {
    clipboard("works");
    render(<CopyButton text="x" data-testid="copy" data-row={7} data-copied="mine" data-size="mine" />);
    const button = $<HTMLButtonElement>('[data-testid="copy"]');
    expect(button.classList.contains("lu-copy")).toBe(true);
    expect(button.dataset).toMatchObject({ row: "7", size: "md" });
    expect(button.hasAttribute("data-copied")).toBe(false);
    await act(async () => button.click());
    expect(button.dataset.copied).toBe("");
  });
});

describe("FlashLabel", () => {
  it("renders the same boxes in both states: only opacity tells them apart", () => {
    const labels = fc.string({ minLength: 1, maxLength: 24 });
    const align = fc.constantFrom("center" as const, "start" as const, "end" as const);
    fc.assert(
      fc.property(labels, labels, align, (label, copiedLabel, align) => {
        const draw = (copied: boolean): string => {
          render(<FlashLabel label={label} copiedLabel={copiedLabel} copied={copied} align={align} />);
          const el = $(".lu-flash").cloneNode(true) as HTMLElement;
          el.removeAttribute("data-copied");
          return el.outerHTML;
        };
        expect(draw(true)).toBe(draw(false));
      }),
      { numRuns: 40 },
    );
    const css = readFileSync(resolve(import.meta.dirname, "../src/styles/controls.css"), "utf8");
    const states = [...css.matchAll(/([^{}]*\[data-copied\][^{}]*)\{([^{}]*)\}/g)];
    expect(states.length).toBeGreaterThan(0);
    for (const [, , body] of states) expect(body!.trim()).toMatch(/^opacity: [01];$/);
  });
});
