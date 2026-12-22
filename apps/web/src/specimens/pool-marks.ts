// The showcase's own pool marks: plain geometric shapes on a 24×24 grid, filled with currentColor. They stand for the
// sample pools only; the package ships no brand or vendor marks, so an app draws its own.

export type PoolMarkId = "burst" | "fleet" | "edge" | "local";

export const POOL_MARK_IDS: readonly PoolMarkId[] = ["burst", "fleet", "edge", "local"];

export const POOL_MARK_PATHS: Readonly<Record<PoolMarkId, string>> = Object.freeze({
  /** A bolt: burst capacity. */
  burst: "M13.5 2 5 13.5h6L10.5 22 19 10.5h-6L13.5 2Z",
  /** Four squares: a fleet of workers. */
  fleet: "M3 3h8v8H3V3Zm10 0h8v8h-8V3ZM3 13h8v8H3v-8Zm10 0h8v8h-8v-8Z",
  /** A diamond ring: a node at the edge. */
  edge: "M12 2 22 12 12 22 2 12 12 2Zm0 5.5L7.5 12l4.5 4.5 4.5-4.5L12 7.5Z",
  /** A laptop: this machine. */
  local: "M4 5h16a1.5 1.5 0 0 1 1.5 1.5v10h-19v-10A1.5 1.5 0 0 1 4 5Zm-2.5 13h21l-1.2 2.5H2.7L1.5 18Z",
});
