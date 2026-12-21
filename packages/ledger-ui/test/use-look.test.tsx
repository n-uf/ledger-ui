// @vitest-environment happy-dom
import {
  createLookStore,
  LookProvider,
  type LookStore,
  type UseLookResult,
  useLook,
} from "@n-uf/ledger-ui/foundations";
import { act, StrictMode } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const KEYS = { lookKey: "test-look", themeKey: "test-theme" };
/** What `Probe` got from useLook, one entry per render. */
let seen: UseLookResult[] = [];
let container: HTMLElement;
let root: Root | undefined;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  seen = [];
  container = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  container.remove();
  vi.restoreAllMocks();
});

function Probe({ store }: { store?: LookStore }) {
  const value = useLook(store);
  seen.push(value);
  return <span>{`${value.look} ${value.theme} ${value.profile}`}</span>;
}

it("renders again on a change, once, and gives the same value otherwise", () => {
  const store = createLookStore({ ...KEYS, defaultTheme: "light" });
  const tree = (
    <LookProvider store={store}>
      <Probe />
    </LookProvider>
  );
  root = createRoot(container);
  act(() => root?.render(tree));
  expect(container.textContent).toBe("s2-paper light compact");
  const renders = seen.length;

  act(() => seen.at(-1)?.setLook("s2-ink"));
  expect(container.textContent).toBe("s2-ink light compact");
  expect(document.documentElement.getAttribute("data-look")).toBe("s2-ink");
  expect(localStorage.getItem(KEYS.lookKey)).toBe("s2-ink");
  expect(seen.length).toBe(renders + 1);

  act(() => seen.at(-1)?.setLook("s2-ink"));
  expect(seen.length).toBe(renders + 1);
  act(() => seen.at(-1)?.toggleTheme());
  act(() => seen.at(-1)?.setProfile("expressive"));
  expect(container.textContent).toBe("s2-ink dark expressive");
});

it("gives the same object when the parent renders again without a change", () => {
  const store = createLookStore({ ...KEYS, defaultTheme: "light" });
  root = createRoot(container);
  act(() => root?.render(<Probe store={store} />));
  act(() => root?.render(<Probe store={store} />));
  expect(seen).toHaveLength(2);
  expect(seen[1]).toBe(seen[0]);
});

it("hears another tab, in StrictMode too, and stops after unmount", () => {
  const store = createLookStore({ ...KEYS, defaultTheme: "light" });
  root = createRoot(container);
  act(() =>
    root?.render(
      <StrictMode>
        <LookProvider store={store}>
          <Probe />
        </LookProvider>
      </StrictMode>,
    ),
  );
  const otherTab = (value: string) => {
    localStorage.setItem(KEYS.lookKey, value);
    window.dispatchEvent(
      new StorageEvent("storage", { key: KEYS.lookKey, newValue: value, storageArea: localStorage }),
    );
  };
  act(() => otherTab("s2-ice"));
  expect(container.textContent).toBe("s2-ice light compact");
  act(() => root?.unmount());
  root = undefined;
  otherTab("s2-air");
  expect(store.getSnapshot().look).toBe("s2-ice");
});

it("hydrates from the server's defaults to the stored look without a mismatch", () => {
  localStorage.setItem(KEYS.lookKey, "s2-air");
  const errors = vi.spyOn(console, "error");
  const store = createLookStore({ ...KEYS, defaultTheme: "light" });
  const tree = (
    <LookProvider store={store}>
      <Probe />
    </LookProvider>
  );
  container.innerHTML = renderToString(tree);
  expect(container.textContent).toBe("s2-paper light compact");
  act(() => {
    root = hydrateRoot(container, tree);
  });
  expect(container.textContent).toBe("s2-air light compact");
  expect(errors).not.toHaveBeenCalled();
});

it("prefers the store it is given, and throws without any", () => {
  const provided = createLookStore({ defaultLook: "s2-ink", syncDocument: false });
  const given = createLookStore({ defaultLook: "s2-ice", syncDocument: false });
  container.innerHTML = renderToString(
    <LookProvider store={provided}>
      <Probe store={given} />
      <Probe />
    </LookProvider>,
  );
  expect(seen.map((value) => value.look)).toEqual(["s2-ice", "s2-ink"]);
  expect(() => renderToString(<Probe />)).toThrow("useLook needs a store");
});
