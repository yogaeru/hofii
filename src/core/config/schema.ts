/**
 * Valibot configuration schema and derived TypeScript types for `config.toml`.
 *
 * Defines the declarative structure for `[general]`, `[pacman]`, `[flatpak]`,
 * `[dnf]`, and `[[symlinks]]` entries.
 */

import * as v from "valibot";

/** HTTP(S) URL validator used by Flatpak and DNF `remotes` arrays. */
const RemoteUrl = v.pipe(v.string(), v.regex(/^https?:\/\/\S+$/));

/** Global configuration options such as backups and modular imports. */
const General = v.partial(
  v.object({
    backup: v.boolean(),
    imports: v.array(v.string()),
  }),
);

/** Flatpak configuration section (opt-in, scope, remotes, and app IDs). */
const Flatpak = v.partial(
  v.object({
    enabled: v.boolean(),
    scope: v.picklist(["user", "system"]),
    remotes: v.array(RemoteUrl),
    packages: v.array(v.string()),
  }),
);

const CoprId = v.pipe(v.string(), v.regex(/^[^/ \t\n]+\/[^/ \t\n]+$/));

/** Optional built-in DNF repo toggle or object with optional repo-scoped packages. */
const DnfRepoOption = v.union([
  v.boolean(),
  v.strictObject({
    enabled: v.optional(v.boolean()),
    packages: v.optional(v.array(v.string())),
  }),
]);

/** COPR entry as `"owner/project"` or `{ repo, packages? }`. */
const DnfCoprEntry = v.union([
  CoprId,
  v.strictObject({
    repo: CoprId,
    packages: v.optional(v.array(v.string())),
  }),
]);

/** Fedora/DNF configuration section (packages, built-in repos, COPR, custom URLs). */
const Dnf = v.partial(
  v.object({
    packages: v.array(v.string()),
    rpmfusion: DnfRepoOption,
    terra: DnfRepoOption,
    copr: v.array(DnfCoprEntry),
    remotes: v.array(RemoteUrl),
  }),
);

/** Arch/Pacman configuration section (optional AUR helper and package list). */
const Pacman = v.partial(
  v.object({
    aur_helper: v.picklist(["yay", "paru"]),
    packages: v.array(v.string()),
  }),
);

/** Strict symlink entry mapping a local source path to a user-space target path. */
const SymlinkObject = v.strictObject({
  source: v.string(),
  target: v.string(),
});

/** Root strict configuration schema validated against parsed TOML files. */
export const ConfigSchema = v.partial(
  v.strictObject({
    general: General,
    pacman: Pacman,
    flatpak: Flatpak,
    dnf: Dnf,
    symlinks: v.array(SymlinkObject),
  }),
);

export type ConfigSchema = v.InferOutput<typeof ConfigSchema>;
export type ConfigGeneral = ConfigSchema["general"];
export type ConfigPacman = ConfigSchema["pacman"];
export type ConfigFlatpak = ConfigSchema["flatpak"];
export type ConfigDnf = ConfigSchema["dnf"];
export type DnfRepoOption = v.InferOutput<typeof DnfRepoOption>;
export type DnfCoprEntry = v.InferOutput<typeof DnfCoprEntry>;
export type RemoteUrl = v.InferOutput<typeof RemoteUrl>;

export type ConfigSymlinks = ConfigSchema["symlinks"];
export type SymlinkObject = v.InferOutput<typeof SymlinkObject>;
export type PackageItems = string[];
