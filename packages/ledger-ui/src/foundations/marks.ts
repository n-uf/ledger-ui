// Raw monochrome marks for compute vendors: path data only, no styling and no mapping from an account to a vendor.

/** The vendors with a shared mark. App-only marks (mail, domains, projects) stay in the app. */
export type VendorMarkId = "github" | "blacksmith" | "boat" | "local";

export const VENDOR_MARK_IDS: readonly VendorMarkId[] = ["github", "blacksmith", "boat", "local"];

/**
 * One `d` attribute per vendor, each drawn on a 24×24 `viewBox="0 0 24 24"` and filled with `currentColor`.
 * `blacksmith`, `boat` and `local` sit on whole-pixel lines, so they stay crisp at 14–16px.
 */
export const VENDOR_SVG_PATHS: Readonly<Record<VendorMarkId, string>> = Object.freeze({
  github:
    "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12",
  blacksmith: "M2 7h5v3h15v2.5c0 1.6-1.2 2.9-3 3.2V17l2.5 3v1.5H4.5V20L7 17v-1.8C4.1 14.7 2 12.3 2 9.5V7Z",
  boat: "M12 2 5 14h7V2Zm1.5 3.5V14h6l-6-8.5ZM3 16.5h18l-2.3 4.5H5.3L3 16.5Z",
  local: "M4 5h16a1.5 1.5 0 0 1 1.5 1.5v10h-19v-10A1.5 1.5 0 0 1 4 5Zm-2.5 13h21l-1.2 2.5H2.7L1.5 18Z",
});

export function isVendorMarkId(value: unknown): value is VendorMarkId {
  return (VENDOR_MARK_IDS as readonly unknown[]).includes(value);
}
