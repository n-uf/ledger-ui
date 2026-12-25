// Links an app follows itself, without a page load. Which click is the app's and which is the browser's; no routing.

import type { MouseEvent } from "react";

/** A left click without a modifier key that nothing has handled yet. Any other click on a link is the browser's. */
export function isPlainLeftClick(event: {
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly defaultPrevented: boolean;
}): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.defaultPrevented
  );
}

function isSameOrigin(link: HTMLAnchorElement): boolean {
  try {
    const url = new URL(link.href);
    // `mailto:` and a page opened from a file both have the origin "null".
    return url.origin === window.location.origin && url.protocol === window.location.protocol;
  } catch {
    return false;
  }
}

/**
 * An `onClick` for in-app links: a plain click calls `navigate` with the link's `href` as written, and the page does not
 * load. A modified click, a download, `rel="external"`, another target or another origin stay with the browser.
 */
export function linkClick(navigate: (href: string) => void): (event: MouseEvent<HTMLAnchorElement>) => void {
  return (event) => {
    if (!isPlainLeftClick(event)) return;
    const link = event.currentTarget;
    const href = link.getAttribute("href");
    const target = link.getAttribute("target");
    if (!href || link.hasAttribute("download")) return;
    if (target && target.toLowerCase() !== "_self") return;
    if (/(^|\s)external(\s|$)/i.test(link.getAttribute("rel") ?? "")) return;
    if (!isSameOrigin(link)) return;
    event.preventDefault();
    navigate(href);
  };
}
