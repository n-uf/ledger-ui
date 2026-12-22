// Contrast from computed colors: the browser resolves var() and color-mix(); this reads what it painted.

export type Rgba = readonly [number, number, number, number];

/** Parses `rgb()`, `rgba()` and `color(srgb …)` as browsers serialize computed colors. Null for anything else. */
export function parseColor(text: string): Rgba | null {
  const value = text.trim();
  let m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(value);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), alpha(m[4])];
  m = /^color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(value);
  if (m) return [Number(m[1]) * 255, Number(m[2]) * 255, Number(m[3]) * 255, alpha(m[4])];
  if (value === "transparent") return [0, 0, 0, 0];
  return null;
}

function alpha(text: string | undefined): number {
  if (text === undefined) return 1;
  return text.endsWith("%") ? Number(text.slice(0, -1)) / 100 : Number(text);
}

/** `top` painted over an opaque `bottom`. */
export function over(top: Rgba, bottom: Rgba): Rgba {
  const a = top[3];
  return [top[0] * a + bottom[0] * (1 - a), top[1] * a + bottom[1] * (1 - a), top[2] * a + bottom[2] * (1 - a), 1];
}

function channel(c: number): number {
  const v = Math.min(255, Math.max(0, c)) / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function luminance(c: Rgba): number {
  return 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
}

/** WCAG contrast ratio; a translucent foreground is painted over the background first. */
export function contrast(fg: Rgba, bg: Rgba): number {
  const solid = fg[3] < 1 ? over(fg, bg) : fg;
  const a = luminance(solid);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function hex(c: Rgba): string {
  return `#${c
    .slice(0, 3)
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** The computed color of each token inside `scope`, resolved through a probe element. */
export function resolveTokens(scope: Element, tokens: readonly string[]): Record<string, Rgba | null> {
  const probe = document.createElement("span");
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.pointerEvents = "none";
  scope.appendChild(probe);
  const out: Record<string, Rgba | null> = {};
  try {
    for (const token of tokens) {
      probe.style.color = `var(${token})`;
      out[token] = parseColor(getComputedStyle(probe).color);
    }
  } finally {
    probe.remove();
  }
  return out;
}
