/**
 * Configuration diff engine.
 *
 * Compares a parsed `ConfigSchema` against the persisted state in
 * `hofii-lock.json` (`getMetadata()`) to compute added and removed symlinks,
 * packages (per manager and Flatpak scope), and repositories, and formats the
 * result into a human-readable summary string.
 */

import { isDeepStrictEqual } from "node:util";
import { getMetadata } from "#/data/metadata";
import type {
  DiffConfigResponse,
  DiffMimeAppsResponse,
  DiffPackagesResponse,
  DiffRepositoriesResponse,
  DnfRepository,
  FlatpakRepository,
} from "#/types/core";
import type { ConfigSchema, ConfigSymlinks } from "./config/schema";
import { normalizeMimeApps, resolveDefaultsMimeApps } from "./mimeapps";
import {
  filterPackagesItems,
  type MetadataPackages,
  PACKAGES_MANAGER,
} from "./package";
import {
  collectDnfPackages,
  DEFAULT_FLATHUB_URL,
  deriveRemoteName,
  getCoprRepo,
  isDnfRepoEnabled,
} from "./repository";

/**
 * Resolve effective Flatpak remote entries from config, defaulting to Flathub
 * when Flatpak is enabled without explicit `remotes`.
 *
 * @param config - Flatpak configuration section.
 * @returns Deduplicated list of `{ name, url }` remote descriptors.
 */
function configuredFlatpakRemotes(
  config: ConfigSchema["flatpak"],
): FlatpakRepository[] {
  if (!config?.enable) return [];
  const urls = config.remotes?.length
    ? [...new Set(config.remotes)]
    : [DEFAULT_FLATHUB_URL];
  return urls.map((url) => ({
    name: deriveRemoteName(url),
    url,
  }));
}

/**
 * Normalize DNF repository settings (RPM Fusion, Terra, COPR, custom URLs)
 * into a uniform array of `DnfRepository` objects for diffing.
 *
 * @param config - DNF configuration section.
 * @returns Normalized list of configured DNF repositories.
 */
function configuredDnfRepositories(
  config: ConfigSchema["dnf"],
): DnfRepository[] {
  if (!config) return [];
  const coprNames = [...new Set((config.copr ?? []).map(getCoprRepo))];
  return [
    ...(isDnfRepoEnabled(config.rpmfusion)
      ? [{ name: "rpmfusion", kind: "rpmfusion" as const }]
      : []),
    ...(isDnfRepoEnabled(config.terra)
      ? [{ name: "terra", kind: "terra" as const }]
      : []),
    ...coprNames.map((copr) => ({
      name: `copr:${copr}`,
      kind: "copr" as const,
    })),
    ...(config.remotes ?? []).map((url) => ({
      name: deriveRemoteName(url),
      url,
      kind: "remote" as const,
    })),
  ];
}

/**
 * Compute added and removed Flatpak remotes and DNF repositories between the
 * locked state and target config. Changing Flatpak scope treats existing remotes
 * as removed and re-adds them under the new scope.
 *
 * @param oldConfig - Persisted metadata state.
 * @param newConfig - Target parsed configuration.
 * @returns Added and removed repository entries for Flatpak and DNF.
 */
function diffRepositories(
  oldConfig: ReturnType<typeof getMetadata>,
  newConfig: ConfigSchema,
): DiffRepositoriesResponse {
  const oldRemotes: FlatpakRepository[] = oldConfig.flatpak?.enable
    ? (oldConfig.flatpak.remotes ?? []).map((url) => ({
        name: deriveRemoteName(url),
        url,
      }))
    : [];
  const newRemotes = configuredFlatpakRemotes(newConfig.flatpak);
  const oldDnf = configuredDnfRepositories(oldConfig.dnf);
  const newDnf = configuredDnfRepositories(newConfig.dnf);

  const oldFlatpakScope = oldConfig.flatpak?.scope ?? "system";
  const newFlatpakScope = newConfig.flatpak?.scope ?? "system";
  const flatpakScopeChanged = oldFlatpakScope !== newFlatpakScope;

  return {
    flatpak: {
      added: flatpakScopeChanged
        ? newRemotes
        : newRemotes.filter(
            (remote) => !oldRemotes.some((old) => old.url === remote.url),
          ),
      removed: flatpakScopeChanged
        ? oldRemotes
        : oldRemotes.filter(
            (remote) => !newRemotes.some((next) => next.url === remote.url),
          ),
    },
    dnf: {
      added: newDnf.filter(
        (entry) => !oldDnf.some((old) => isDeepStrictEqual(old, entry)),
      ),
      removed: oldDnf.filter(
        (entry) => !newDnf.some((next) => isDeepStrictEqual(next, entry)),
      ),
    },
  };
}

/**
 * Compute added and removed symlinks between locked metadata and target config.
 *
 * @param oldSymlinks - Symlinks currently tracked in lock metadata.
 * @param newSymlinks - Symlinks declared in the target configuration.
 * @returns Object containing `added` and `removed` symlink arrays.
 */
function diffSymlinks(
  oldSymlinks: ConfigSymlinks,
  newSymlinks: ConfigSymlinks,
) {
  const added =
    newSymlinks?.filter(
      (newItem) =>
        !oldSymlinks?.some((oldItem) => isDeepStrictEqual(newItem, oldItem)),
    ) ?? [];

  const removed =
    oldSymlinks?.filter(
      (oldItem) =>
        !newSymlinks?.some((newItem) => isDeepStrictEqual(oldItem, newItem)),
    ) ?? [];

  return { added, removed };
}

/**
 * Compute added and removed packages per package manager, accounting for
 * Flatpak `user`/`system` scope changes.
 *
 * @param oldPackages - Tracked package metadata from lock state.
 * @param newConfig - Target parsed configuration.
 * @returns Added and removed packages grouped by package manager.
 */
function diffPackages(
  oldPackages: MetadataPackages | undefined,
  newConfig: ConfigSchema,
): DiffPackagesResponse {
  const oldPackagesPerManager = oldPackages;
  const dnf = collectDnfPackages(newConfig.dnf);
  const newPackagesPerManager: MetadataPackages = {
    pacman: filterPackagesItems(newConfig.pacman?.packages ?? []),
    flatpak: filterPackagesItems(
      newConfig.flatpak?.packages ?? [],
      newConfig.flatpak?.scope ?? "system",
    ),
    dnf: filterPackagesItems(dnf.packages, undefined, dnf.repos),
  };

  const added = {} as MetadataPackages;
  const removed = {} as MetadataPackages;

  for (const manager of PACKAGES_MANAGER) {
    const addedItems = [
      ...new Set(
        newPackagesPerManager[manager]?.items.filter(
          (items) => !oldPackagesPerManager?.[manager]?.items.includes(items),
        ) ?? [],
      ),
    ];
    const removedItems = [
      ...new Set(
        oldPackagesPerManager?.[manager]?.items.filter(
          (items) => !newPackagesPerManager?.[manager]?.items.includes(items),
        ) ?? [],
      ),
    ];

    const oldScope = oldPackagesPerManager?.[manager]?.scope;
    const newScope =
      newPackagesPerManager[manager]?.scope ??
      (manager === "flatpak" ? "system" : undefined);
    if (manager === "flatpak" && oldScope !== newScope) {
      addedItems.splice(
        0,
        addedItems.length,
        ...(newPackagesPerManager[manager]?.items ?? []),
      );
      removedItems.splice(
        0,
        removedItems.length,
        ...(oldPackagesPerManager?.[manager]?.items ?? []),
      );
    }

    const sourceRepos = newPackagesPerManager[manager]?.repos;
    const addedRepos = sourceRepos
      ? Object.fromEntries(
          addedItems
            .filter((item) => sourceRepos[item]?.length)
            .map((item) => [item, sourceRepos[item] as string[]]),
        )
      : undefined;

    added[manager] = {
      items: addedItems,
      scope: newPackagesPerManager[manager]?.scope,
      ...(addedRepos && Object.keys(addedRepos).length > 0
        ? { repos: addedRepos }
        : {}),
    };
    removed[manager] = {
      items: removedItems,
      scope: oldPackagesPerManager?.[manager]?.scope,
    };
  }

  return { added, removed };
}

function diffMimeApps(
  oldMimeApps: Record<string, string> | undefined,
  newDefaults: ConfigSchema["defaults"],
): DiffMimeAppsResponse {
  const prev = normalizeMimeApps(oldMimeApps);
  const next = resolveDefaultsMimeApps(newDefaults);
  const added: Record<string, string> = {};
  for (const [mime, value] of Object.entries(next)) {
    if (prev[mime] !== value) added[mime] = value;
  }
  const removed = Object.keys(prev).filter(
    (mime) => !Object.hasOwn(next, mime),
  );
  return { added, removed };
}

/**
 * Compare the target configuration against the persisted lock state.
 *
 * @param newConfig - Parsed and validated target configuration.
 * @returns Full diff across symlinks, packages, repositories, and mimeapps.
 */
export function diffConfig(newConfig: ConfigSchema): DiffConfigResponse {
  const oldConfig = getMetadata();

  const resSymlinks = diffSymlinks(oldConfig.symlinks, newConfig.symlinks);
  const resPackages = diffPackages(oldConfig.packages, newConfig);
  const repositories = diffRepositories(oldConfig, newConfig);
  const mimeapps = diffMimeApps(oldConfig.mimeapps, newConfig.defaults);

  return {
    symlinks: resSymlinks,
    packages: resPackages,
    repositories,
    mimeapps,
  };
}

/**
 * Format a `DiffConfigResponse` into a human-readable multi-section string for CLI display.
 *
 * @param config - Computed diff response to format.
 * @returns Formatted text covering `SYMLINKS`, `PACKAGES`, and `REPOSITORIES`.
 */
export function buildDiffString(config: DiffConfigResponse) {
  const { symlinks, packages } = config;

  const symlinksLines = (() => {
    const line = ["SYMLINKS"];
    const { added = [], removed = [] } = symlinks;
    if (added.length === 0 && removed.length === 0) {
      line.push("  - No changes to apply with symlinks");
      return line.join("\n");
    }
    for (const item of added) {
      line.push(`  - [ADDED] ${item.source} -> ${item.target}`);
    }
    for (const item of removed) {
      line.push(`  - [REMOVED] ${item.source} -> ${item.target}`);
    }
    return line.join("\n");
  })();

  const packagesLines = (() => {
    const lines = ["PACKAGES"];
    const { added = {}, removed = {} } = packages;

    for (const [manager, packageObject] of Object.entries(added)) {
      for (const item of packageObject.items) {
        const repos = packageObject.repos?.[item];
        const suffix = repos?.length
          ? ` [--enablerepo=${repos.join(",")}]`
          : "";
        lines.push(`  - [ADDED] (${manager}) -> ${item}${suffix}`);
      }
    }
    for (const [manager, packageObject] of Object.entries(removed)) {
      for (const item of packageObject.items) {
        lines.push(`  - [REMOVED] (${manager}) -> ${item}`);
      }
    }

    if (lines.length === 1) {
      lines.push("  - No changes to apply with packages");
    }

    return lines.join("\n");
  })();

  const repositoryLines = (() => {
    const lines = ["REPOSITORIES"];
    for (const remote of config.repositories.flatpak.added) {
      lines.push(`  - [ADDED] (flatpak:${remote.name}) -> ${remote.url}`);
    }
    for (const remote of config.repositories.flatpak.removed) {
      lines.push(`  - [REMOVED] (flatpak:${remote.name}) -> ${remote.url}`);
    }
    for (const repo of config.repositories.dnf.added) {
      lines.push(`  - [ADDED] (dnf:${repo.name}) -> ${repo.url ?? "built-in"}`);
    }
    for (const repo of config.repositories.dnf.removed) {
      lines.push(
        `  - [REMOVED] (dnf:${repo.name}) -> ${repo.url ?? "built-in"}`,
      );
    }
    if (lines.length === 1) lines.push("  - No repository changes to apply");
    return lines.join("\n");
  })();

  const mimeappsLines = (() => {
    const lines = ["MIMEAPPS"];
    for (const [mime, value] of Object.entries(config.mimeapps.added)) {
      lines.push(`  - [ADDED] ${mime} -> ${value}`);
    }
    for (const mime of config.mimeapps.removed) {
      lines.push(`  - [REMOVED] ${mime}`);
    }
    if (lines.length === 1) lines.push("  - No changes to apply with mimeapps");
    return lines.join("\n");
  })();

  return [symlinksLines, packagesLines, repositoryLines, mimeappsLines].join(
    "\n\n",
  );
}
