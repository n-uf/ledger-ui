// One live region for short status messages ("Copied to clipboard"), so a control can be heard by screen readers without a
// region of its own. Created on first use, kept for the page's life, hidden by `.lu-sr-only` (surfaces.css).

import { browserDocument } from "./browser.ts";

export interface AnnounceOptions {
  /** `assertive` interrupts what is being read. Default: `polite`. */
  readonly politeness?: "polite" | "assertive";
  /** How long the message stays in the region once written. Default: 1500. */
  readonly clearAfterMs?: number;
}

const REGION = "data-lu-announcer";
/** A region has to be seen empty first: a new one is not listened to yet, and the same text again is no change. */
const WRITE_DELAY_MS = 30;

let writeTimer: ReturnType<typeof setTimeout> | undefined;
let clearTimer: ReturnType<typeof setTimeout> | undefined;

function findRegion(): HTMLElement | null {
  return browserDocument()?.querySelector<HTMLElement>(`[${REGION}]`) ?? null;
}

function ensureRegion(): HTMLElement | null {
  const found = findRegion();
  if (found) return found;
  const doc = browserDocument();
  if (!doc?.body) return null;
  const el = doc.createElement("div");
  el.className = "lu-sr-only";
  el.setAttribute(REGION, "");
  el.setAttribute("aria-atomic", "true");
  return doc.body.appendChild(el);
}

/** Empties the live region and drops a message that waits to be written. */
export function clearAnnouncement(): void {
  clearTimeout(writeTimer);
  clearTimeout(clearTimer);
  const region = findRegion();
  if (region) region.textContent = "";
}

/** Has screen readers say `message`. The newest message wins, and the same one twice in a row is said twice. */
export function announce(message: string, options: AnnounceOptions = {}): void {
  const { politeness = "polite", clearAfterMs = 1500 } = options;
  clearAnnouncement();
  const region = ensureRegion();
  if (!region) return;
  region.setAttribute("role", politeness === "assertive" ? "alert" : "status");
  region.setAttribute("aria-live", politeness);
  writeTimer = setTimeout(() => {
    region.textContent = message;
    clearTimer = setTimeout(clearAnnouncement, clearAfterMs);
  }, WRITE_DELAY_MS);
}
