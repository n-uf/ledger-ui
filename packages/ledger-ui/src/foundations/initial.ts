import { browserDocument, browserStorage, browserWindow, darkMedia } from "./browser.ts";
import {
  DARK_QUERY,
  type InitialLookOptions,
  isLookId,
  isThemeId,
  LOOK_IDS,
  type LookState,
  lookDefaults,
  resolveLook,
  setLookAttributes,
  THEME_IDS,
} from "./look.ts";

/**
 * Sets the stored (or default) look, theme and profile on `<html>` and returns them. Call it before the first render, so
 * the first frame already has the right colors. On a server it touches nothing and returns the defaults.
 */
export function applyInitialLook(options: InitialLookOptions = {}): LookState {
  const win = browserWindow();
  const storage = browserStorage(win);
  const read = (key: unknown): string | null => {
    if (typeof key !== "string") return null;
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const look = read(options.lookKey);
  const theme = read(options.themeKey);
  const state = resolveLook(
    lookDefaults(options),
    { look: isLookId(look) ? look : null, theme: isThemeId(theme) ? theme : null },
    darkMedia(win)?.matches ?? false,
  );
  const root = browserDocument()?.documentElement;
  if (root) setLookAttributes(root, state);
  return state;
}

/**
 * The same as `applyInitialLook`, as JavaScript source for an inline `<script>` in `<head>`: for pages whose HTML is
 * painted before the app's bundle runs. It never throws, and holds no `<`, so no option value can close the script element.
 *
 * A page with a Content-Security-Policy must allow the script by nonce or hash. In a server-rendered React app, put
 * `suppressHydrationWarning` on `<html>`, since the script sets attributes the server did not render.
 */
export function getLookBootScript(options: InitialLookOptions = {}): string {
  const defaults = lookDefaults(options);
  const config = scriptLiteral({
    // A key that is not a string (possible from JavaScript) means no key, as in applyInitialLook.
    lookKey: typeof options.lookKey === "string" ? options.lookKey : null,
    themeKey: typeof options.themeKey === "string" ? options.themeKey : null,
    look: defaults.look,
    theme: defaults.theme,
    profile: defaults.profile,
    looks: LOOK_IDS,
    themes: THEME_IDS,
    dark: DARK_QUERY,
  });
  return (
    `(function(c){` +
    `function r(k,a,d){try{var v=k==null?null:localStorage.getItem(k);return a.indexOf(v)===-1?d:v}catch(e){return d}}` +
    `var l=r(c.lookKey,c.looks,c.look),t=r(c.themeKey,c.themes,c.theme),h=document.documentElement;` +
    `if(t==="system"){try{t=matchMedia(c.dark).matches?"dark":"light"}catch(e){t="light"}}` +
    `h.setAttribute("data-look",l);h.setAttribute("data-theme",t);h.setAttribute("data-look-profile",c.profile)` +
    `})(${config});`
  );
}

/** JSON that is safe inside a script element: no `<`, `>` or `&`, and no line separators old parsers reject. */
function scriptLiteral(value: unknown): string {
  return JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}
