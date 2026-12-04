/**
 * Core diff data structures shared across diffing, validation, and executors.
 */

import type { PackageItems, SymlinkObject } from "#/core/config/schema";
import type { MetadataPackages, PACKAGES_MANAGER } from "#/core/package";

/** Raw package arrays keyed by supported package manager name. */
export type DiffPkgs = {
  [key in (typeof PACKAGES_MANAGER)[number]]: PackageItems;
};

/** Computed symlink additions and removals. */
export interface DiffSymlinksResponse {
  added: SymlinkObject[];
  removed: SymlinkObject[];
}

/** Computed package additions and removals grouped by package manager. */
export interface DiffPackagesResponse {
  added: MetadataPackages;
  removed: MetadataPackages;
}

/** Derived Flatpak remote descriptor pairing a generated name with its URL. */
export interface FlatpakRepository {
  name: string;
  url: string;
}

/** Normalized DNF repository entry covering built-in repos, COPR, and custom URLs. */
export interface DnfRepository {
  name: string;
  url?: string;
  kind: "rpmfusion" | "terra" | "copr" | "remote";
}

/** Computed repository additions and removals for Flatpak and DNF. */
export interface DiffRepositoriesResponse {
  flatpak: {
    added: FlatpakRepository[];
    removed: FlatpakRepository[];
  };
  dnf: {
    added: DnfRepository[];
    removed: DnfRepository[];
  };
}

/** Complete configuration diff across symlinks, packages, and repositories. */
export interface DiffConfigResponse {
  symlinks: DiffSymlinksResponse;
  packages: DiffPackagesResponse;
  repositories: DiffRepositoriesResponse;
}
