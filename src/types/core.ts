/**
 * Core diff data structures shared across diffing, validation, and executors.
 */

import type { SymlinkObject } from "#/core/config/schema";
import type { MetadataPackages } from "#/core/package";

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

/** Computed `mimeapps.list` `[Default Applications]` additions/updates and removals. */
export interface DiffMimeAppsResponse {
  added: Record<string, string>;
  removed: string[];
}

/** Complete configuration diff across symlinks, packages, repositories, and mimeapps. */
export interface DiffConfigResponse {
  symlinks: DiffSymlinksResponse;
  packages: DiffPackagesResponse;
  repositories: DiffRepositoriesResponse;
  mimeapps: DiffMimeAppsResponse;
}
