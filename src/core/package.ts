/**
 * Package orchestration module.
 *
 * Groups configured packages by manager (`pacman`, `dnf`, `flatpak`), applies
 * installs and removals only for managers detected on the host, falls back to
 * per-package retries when a batch operation fails, and updates `hofii-lock.json`
 * strictly with packages that succeeded.
 */

import * as clack from "@clack/prompts";
import { getHofiEnv } from "#/data/env";
import { getMetadata, setMetadata } from "#/data/metadata";
import { type PackageManager, PackageManagers } from "#/pm";
import type { DiffPackagesResponse, DiffPkgs } from "#/types/core";
import type { ConfigSchema, PackageItems } from "./config/schema";
import { type ExecutionReport, errorManager, type SkipEntry } from "./errors";

/** Ordered list of supported package managers. */
export const PACKAGES_MANAGER = ["pacman", "dnf", "flatpak"] as const;

export interface FilteredPackagesItems {
  items: string[];
  scope?: "user" | "system";
}

type MetadataPackageItems = FilteredPackagesItems | undefined;

export type MetadataPackages = {
  [K in (typeof PACKAGES_MANAGER)[number]]?: MetadataPackageItems;
};

/**
 * Extract raw package arrays per manager from a parsed configuration.
 *
 * @param config - Parsed configuration object.
 * @returns Package lists keyed by `pacman`, `flatpak`, and `dnf`.
 */
export function separatePackages(config: ConfigSchema): DiffPkgs {
  const packagesPerManager: DiffPkgs = {
    pacman: [],
    flatpak: [],
    dnf: [],
  };

  packagesPerManager.pacman.push(...(config.pacman?.packages ?? []));
  packagesPerManager.dnf.push(...(config.dnf?.packages ?? []));
  packagesPerManager.flatpak.push(...(config.flatpak?.packages ?? []));
  return packagesPerManager;
}

/**
 * Trim whitespace and filter empty package names, attaching an optional Flatpak scope.
 *
 * @param packages - Raw package names from config.
 * @param scope - Optional Flatpak installation scope (`"user"` or `"system"`).
 * @returns Normalized package items object.
 */
export function filterPackagesItems(
  packages: PackageItems,
  scope?: "user" | "system",
): FilteredPackagesItems {
  const items = [];
  for (const pkg of packages) {
    if (pkg.trim()) items.push(pkg.trim());
  }

  return { items, ...(scope ? { scope } : {}) };
}

/**
 * Check whether two ordered package arrays contain the exact same items.
 *
 * @param left - First package list.
 * @param right - Second package list.
 * @returns `true` if lengths and elements match in order.
 */
function packageItemsEqual(left: string[], right: string[]) {
  return (
    left.length === right.length &&
    left.every((item, index) => item === right[index])
  );
}

/**
 * Merge newly installed and removed packages for a single manager into lock metadata.
 *
 * @param manager - Package manager key (`pacman`, `dnf`, or `flatpak`).
 * @param added - Packages that were successfully installed.
 * @param removed - Packages that were successfully removed.
 */
function updatePackageMetadata(
  manager: keyof MetadataPackages,
  added: MetadataPackageItems,
  removed: MetadataPackageItems,
) {
  const existing = getMetadata().packages ?? {};
  const previous = existing[manager];
  const removedItems = new Set(removed?.items ?? []);
  const nextItems = [
    ...(previous?.items ?? []).filter((item) => !removedItems.has(item)),
    ...(added?.items ?? []),
  ];
  const nextManager: FilteredPackagesItems = {
    items: [...new Set(nextItems)],
    ...(added?.scope
      ? { scope: added.scope }
      : previous?.scope
        ? { scope: previous.scope }
        : {}),
  };

  const next = {
    ...existing,
    [manager]: nextManager,
  };

  if (
    previous &&
    packageItemsEqual(previous.items, nextManager.items) &&
    previous.scope === nextManager.scope
  ) {
    return;
  }
  setMetadata("packages", next);
}

/**
 * Sync the package database and install packages for a single manager, falling
 * back to per-package installation if the batch command fails.
 *
 * @param manager - Package manager implementation class.
 * @param packages - Packages and optional scope to install.
 * @returns `ExecutionReport` containing installed and skipped package names.
 */
async function installPackageByManagers(
  manager: PackageManager,
  packages: MetadataPackageItems,
): Promise<ExecutionReport<string>> {
  const items = packages?.items ?? [];
  if (items.length === 0) return { applied: [], skipped: [] };

  try {
    await manager.syncDatabase();
  } catch (error) {
    const skipped = items.map((pkg) =>
      errorManager.handleSafe(error, `${manager.name}:${pkg}`, "package"),
    );
    return { applied: [], skipped };
  }

  try {
    await manager.install(items, packages?.scope);
    clack.log.success(`Successfully installed ${manager.name} packages`);
    return { applied: items, skipped: [] };
  } catch (batchError) {
    if (items.length === 1) {
      return {
        applied: [],
        skipped: [
          errorManager.handleSafe(
            batchError,
            `${manager.name}:${items[0] ?? ""}`,
            "package",
          ),
        ],
      };
    }

    clack.log.warn(
      `Batch install failed for ${manager.name}, retrying per package...`,
    );
    const applied: string[] = [];
    const skipped: SkipEntry[] = [];

    for (const pkg of items) {
      try {
        await manager.install([pkg], packages?.scope);
        applied.push(pkg);
      } catch (error) {
        skipped.push(
          errorManager.handleSafe(error, `${manager.name}:${pkg}`, "package"),
        );
      }
    }

    if (applied.length > 0) {
      clack.log.success(
        `Installed ${applied.length}/${items.length} ${manager.name} packages`,
      );
    }

    return { applied, skipped };
  }
}

/**
 * Remove packages for a single manager, falling back to per-package removal
 * if the batch command fails.
 *
 * @param manager - Package manager implementation class.
 * @param packages - Packages and optional scope to remove.
 * @returns `ExecutionReport` containing removed and skipped package names.
 */
async function removePackageByManagers(
  manager: PackageManager,
  packages: MetadataPackageItems,
): Promise<ExecutionReport<string>> {
  const items = packages?.items ?? [];
  if (items.length === 0) return { applied: [], skipped: [] };

  try {
    await manager.remove(items, packages?.scope);
    clack.log.success(`Successfully removed ${manager.name} packages`);
    return { applied: items, skipped: [] };
  } catch (batchError) {
    if (items.length === 1) {
      return {
        applied: [],
        skipped: [
          errorManager.handleSafe(
            batchError,
            `${manager.name}:${items[0] ?? ""}`,
            "package",
          ),
        ],
      };
    }

    clack.log.warn(
      `Batch removal failed for ${manager.name}, retrying per package...`,
    );
    const applied: string[] = [];
    const skipped: SkipEntry[] = [];

    for (const pkg of items) {
      try {
        await manager.remove([pkg], packages?.scope);
        applied.push(pkg);
      } catch (error) {
        skipped.push(
          errorManager.handleSafe(error, `${manager.name}:${pkg}`, "package"),
        );
      }
    }

    return { applied, skipped };
  }
}

/** Optional dependency overrides for testing `installPackages`. */
export interface InstallPackagesOptions {
  managers?: Partial<Record<(typeof PACKAGES_MANAGER)[number], PackageManager>>;
}

/**
 * Install added packages and remove deleted packages across all active host managers
 * using safe execution, persisting only applied changes to lock metadata.
 *
 * @param config - Computed package diff (`added` and `removed` per manager).
 * @param options - Optional mock manager implementations for testing.
 * @returns Aggregated `ExecutionReport` across all managers.
 */
export async function installPackages(
  config: DiffPackagesResponse,
  options: InstallPackagesOptions = {},
): Promise<ExecutionReport<string>> {
  const { added, removed } = config;
  const detectedManager = getHofiEnv("packageManager");
  const activeManagers = new Set<keyof typeof PackageManagers>();

  if (detectedManager && Object.hasOwn(PackageManagers, detectedManager)) {
    activeManagers.add(detectedManager as keyof typeof PackageManagers);
  }
  if (getHofiEnv("flatpak")) activeManagers.add("flatpak");

  const totalApplied: string[] = [];
  const totalSkipped: SkipEntry[] = [];
  let hasChanges = false;

  for (const packageManager of PACKAGES_MANAGER) {
    const addedPackages = added[packageManager];
    const removedPackages = removed[packageManager];
    const hasManagerChanges =
      (addedPackages?.items.length ?? 0) > 0 ||
      (removedPackages?.items.length ?? 0) > 0;

    if (!hasManagerChanges) continue;
    hasChanges = true;

    if (!activeManagers.has(packageManager)) {
      totalSkipped.push(
        errorManager.recordSkip(
          `${packageManager} packages`,
          "package manager is not available on this host",
          "package",
        ),
      );
      continue;
    }

    const managerImpl =
      options.managers?.[packageManager] ?? PackageManagers[packageManager];

    const installRes = await installPackageByManagers(
      managerImpl,
      addedPackages,
    );
    const removeRes = await removePackageByManagers(
      managerImpl,
      removedPackages,
    );

    totalApplied.push(...installRes.applied, ...removeRes.applied);
    totalSkipped.push(...installRes.skipped, ...removeRes.skipped);

    if (installRes.applied.length === 0 && removeRes.applied.length === 0) {
      continue;
    }

    updatePackageMetadata(
      packageManager,
      installRes.applied.length > 0
        ? {
            items: installRes.applied,
            ...(addedPackages?.scope ? { scope: addedPackages.scope } : {}),
          }
        : undefined,
      removeRes.applied.length > 0
        ? {
            items: removeRes.applied,
            ...(removedPackages?.scope ? { scope: removedPackages.scope } : {}),
          }
        : undefined,
    );
    clack.log.info(`Metadata ${packageManager} saved`);
  }

  if (!hasChanges) {
    clack.log.info("No package changes to apply.");
  } else if (totalApplied.length === 0) {
    clack.log.warn("No package changes were applied.");
  }

  return { applied: totalApplied, skipped: totalSkipped };
}
