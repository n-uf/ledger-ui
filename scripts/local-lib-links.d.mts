export interface LocalLibLinks {
  /** False when LOCAL_LIB_REPOS is not set: nothing is linked. */
  readonly enabled: boolean;
  /** The folder a bundler must be allowed to read: a common ancestor of the app's repository and every linked one. */
  readonly root: string;
  /** Published specifier → absolute path of its TypeScript source, one per linked "exports" entry. */
  readonly entries: Readonly<Record<string, string>>;
  /** Names of the linked packages. */
  readonly packages: readonly string[];
  /** Packages that must come from the app's own node_modules, so there is one copy of each. */
  readonly dedupe: readonly string[];
}

export function localLibLinks(appDir: string, monorepoRoot: string, repos?: string): LocalLibLinks;

export function viteLinkConfig(links: LocalLibLinks): {
  resolve?: { alias: { find: RegExp; replacement: string }[]; dedupe: string[] };
  server?: { fs: { allow: string[] } };
};
