// What a look is: the three attributes on <html>, their allowed values, and how a starting state is worked out.

/** The palette. The ids are stored in browsers and matched by app stylesheets, so they never change. */
export type LookId = "s2-paper" | "s2-cool" | "s2-ink" | "s2-air" | "s2-ice";
export type ThemeId = "light" | "dark";
/** `compact`: one set of metrics for every look. `expressive`: fonts, borders and radii vary with the look. */
export type LookProfileId = "compact" | "expressive";

export const LOOK_IDS: readonly LookId[] = ["s2-paper", "s2-cool", "s2-ink", "s2-air", "s2-ice"];
export const THEME_IDS: readonly ThemeId[] = ["light", "dark"];
export const LOOK_PROFILE_IDS: readonly LookProfileId[] = ["compact", "expressive"];

export function isLookId(value: unknown): value is LookId {
  return (LOOK_IDS as readonly unknown[]).includes(value);
}

export function isThemeId(value: unknown): value is ThemeId {
  return (THEME_IDS as readonly unknown[]).includes(value);
}

export function isLookProfileId(value: unknown): value is LookProfileId {
  return (LOOK_PROFILE_IDS as readonly unknown[]).includes(value);
}

export interface LookMeta {
  readonly id: LookId;
  readonly label: string;
}

export interface ThemeMeta {
  readonly id: ThemeId;
  readonly label: string;
}

export interface LookState {
  readonly look: LookId;
  readonly theme: ThemeId;
  readonly profile: LookProfileId;
}

/** The options that decide the first frame, shared by the store, `applyInitialLook` and `getLookBootScript`. */
export interface InitialLookOptions {
  /** localStorage key of the look, e.g. `"myapp-look"`. Without it the look is kept in memory only. */
  lookKey?: string;
  /** localStorage key of the theme, e.g. `"myapp-theme"`. Without it the theme is kept in memory only. */
  themeKey?: string;
  /** Default: `"s2-paper"`. */
  defaultLook?: LookId;
  /** Default: `"system"`, which follows the operating system until the user picks a theme. */
  defaultTheme?: ThemeId | "system";
  /** Default: `"compact"`. Not stored: the app sets it. */
  profile?: LookProfileId;
}

export interface LookDefaults {
  readonly look: LookId;
  readonly theme: ThemeId | "system";
  readonly profile: LookProfileId;
}

export const DARK_QUERY = "(prefers-color-scheme: dark)";

/** The defaults to use; a value that is not an allowed one (possible from JavaScript) falls back to the built-in one. */
export function lookDefaults(options: InitialLookOptions): LookDefaults {
  return {
    look: isLookId(options.defaultLook) ? options.defaultLook : "s2-paper",
    theme: isThemeId(options.defaultTheme) ? options.defaultTheme : "system",
    profile: isLookProfileId(options.profile) ? options.profile : "compact",
  };
}

/** The user's choices, or the defaults where they made none. */
export function resolveLook(
  defaults: LookDefaults,
  chosen: { readonly look: LookId | null; readonly theme: ThemeId | null },
  osDark: boolean,
): LookState {
  const systemTheme: ThemeId = osDark ? "dark" : "light";
  return {
    look: chosen.look ?? defaults.look,
    theme: chosen.theme ?? (defaults.theme === "system" ? systemTheme : defaults.theme),
    profile: defaults.profile,
  };
}

export function setLookAttributes(el: Element, state: LookState): void {
  el.setAttribute("data-look", state.look);
  el.setAttribute("data-theme", state.theme);
  el.setAttribute("data-look-profile", state.profile);
}
