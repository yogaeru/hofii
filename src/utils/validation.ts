/**
 * Configuration pre-flight validation helpers.
 *
 * Provides strict symlink validation (`symlinkValidation`, throwing
 * `ValidationError` on missing sources or invalid removal targets) and
 * non-fatal remote package availability checks (`packageValidation`).
 */

import * as clack from "@clack/prompts";
import { ValidationError } from "#/core/errors";
import { groupByRepo, PACKAGES_MANAGER } from "#/core/package";
import type { SymlinksArgument } from "#/core/symlink";
import { getHofiEnv } from "#/data/env";
import { type PackageAvailabilityResult, PackageManagers } from "#/pm";
import type { DiffPackagesResponse } from "#/types/core";
import { getFileInfo } from "./fs";

/** Optional hints and mock checkers for `packageValidation`. */
export interface PackageValidationOptions {
  hasNewDnfRepos?: boolean;
  hasNewFlatpakRemotes?: boolean;
  checkers?: Partial<
    Record<
      (typeof PACKAGES_MANAGER)[number],
      (
        packages: string[],
        scope?: "user" | "system",
        repos?: string[],
      ) => Promise<PackageAvailabilityResult>
    >
  >;
}

/** Result summary returned by `packageValidation`. */
export interface PackageValidationResult {
  missingByManager: Partial<
    Record<(typeof PACKAGES_MANAGER)[number], string[]>
  >;
  warnings: string[];
}

/**
 * Strictly validate all symlink additions (source exists) and removals
 * (target exists and is still a symlink), aggregating every issue before throwing.
 *
 * @param symlinks - Symlink diff containing `added` and `removed` entries.
 * @throws {ValidationError} When one or more symlink validations fail.
 */
export async function symlinkValidation(symlinks: SymlinksArgument) {
  const { added = [], removed = [] } = symlinks;
  const issues: string[] = [];

  for (const symlink of added) {
    const infoSource = await getFileInfo(symlink.source);
    if (!infoSource) {
      issues.push(`Source not found: ${symlink.source}`);
    }
  }

  for (const symlink of removed) {
    const infoTarget = await getFileInfo(symlink.target);
    if (!infoTarget) {
      issues.push(`Target not found: ${symlink.target}`);
      continue;
    }
    if (!infoTarget.isSymbolicLink()) {
      issues.push(`Target is not a symlink: ${symlink.target}`);
    }
  }

  if (issues.length > 0) {
    throw new ValidationError("Symlink validation failed", issues);
  }
}

/**
 * Check whether added packages exist in the active host package managers'
 * remote repositories and emit non-fatal warnings for missing packages or offline queries.
 *
 * @param diffPackages - Package diff containing added packages per manager.
 * @param options - Hints about unapplied repositories and optional mock checkers for tests.
 * @returns Missing packages grouped by manager and generated warning messages.
 */
export async function packageValidation(
  diffPackages: DiffPackagesResponse,
  options: PackageValidationOptions = {},
): Promise<PackageValidationResult> {
  const detectedManager = getHofiEnv("packageManager");
  const activeManagers = new Set<(typeof PACKAGES_MANAGER)[number]>();

  if (detectedManager && Object.hasOwn(PackageManagers, detectedManager)) {
    activeManagers.add(detectedManager as (typeof PACKAGES_MANAGER)[number]);
  }
  if (getHofiEnv("flatpak")) {
    activeManagers.add("flatpak");
  }

  const missingByManager: Partial<
    Record<(typeof PACKAGES_MANAGER)[number], string[]>
  > = {};
  const warnings: string[] = [];

  for (const manager of PACKAGES_MANAGER) {
    const pkgEntry = diffPackages.added[manager];
    const items = pkgEntry?.items ?? [];
    if (items.length === 0 || !activeManagers.has(manager)) continue;

    const checker =
      options.checkers?.[manager] ??
      PackageManagers[manager].checkAvailablePackages;

    for (const group of groupByRepo(items, pkgEntry?.repos)) {
      const res = await checker(group.items, pkgEntry?.scope, group.repos);

      if (res.warning) {
        const msg = `Could not verify ${manager} packages from remote: ${res.warning}`;
        warnings.push(msg);
        clack.log.warn(msg);
        continue;
      }

      if (res.missing.length > 0) {
        missingByManager[manager] = [
          ...(missingByManager[manager] ?? []),
          ...res.missing,
        ];
        const pendingRepoNote =
          (manager === "dnf" && options.hasNewDnfRepos) ||
          (manager === "flatpak" && options.hasNewFlatpakRemotes)
            ? " (note: new repositories in config are not yet applied)"
            : "";

        for (const pkg of res.missing) {
          const msg = `Package "${pkg}" not found in ${manager} remote${pendingRepoNote}`;
          warnings.push(msg);
          clack.log.warn(msg);
        }
      }
    }
  }

  return { missingByManager, warnings };
}
