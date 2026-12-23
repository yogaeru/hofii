/**
 * Implementation of the `hofii status` command.
 *
 * Compares the live host state (symlinks on disk, installed packages, and active
 * Flatpak remotes) against the tracked state stored in `hofii-lock.json` to
 * detect manual drift or missing items.
 */

import fs from "node:fs/promises";
import path from "node:path";
import * as clack from "@clack/prompts";

import { runScan } from "#/core/detect";
import { getMimeAppsPath, parseMimeDefaults } from "#/core/mimeapps";
import { PACKAGES_MANAGER } from "#/core/package";
import { deriveRemoteName, getFlatpakRemotes } from "#/core/repository";
import { getMetadata, getMetadataPath, hasMetadataFile } from "#/data/metadata";
import { PackageManagers } from "#/pm";
import { getFileInfo } from "#/utils/fs";

/**
 * Inspect live host state against the tracked state in `hofii-lock.json`.
 */
export async function statusCommand() {
  clack.intro("Hofii Status");

  const spinner = clack.spinner();
  spinner.start("Inspecting system and tracked state...");

  const scan = await runScan();
  const hasLock = await hasMetadataFile();
  const metadata = getMetadata();

  spinner.stop("Inspection complete");

  clack.note(
    [
      `OS               ${scan.osName} (${scan.osId})`,
      `Package Manager  ${scan.packageManager ?? "unknown"}`,
      scan.aurHelper?.length
        ? `AUR Helper       ${scan.aurHelper.join(", ")}`
        : null,
      `Flatpak          ${scan.flatpak ? "Enabled" : "Disabled"}`,
      `Lock File        ${getMetadataPath()}`,
    ]
      .filter(Boolean)
      .join("\n"),
    "Host Environment",
  );

  if (!hasLock) {
    clack.note(
      "No lock file found. Run `hofii switch [dir]` to apply a configuration.",
      "Tracked State",
    );
    clack.outro("Status check completed");
    return;
  }

  const symlinkLines: string[] = [];
  for (const link of metadata.symlinks ?? []) {
    const info = await getFileInfo(link.target);
    if (!info) {
      symlinkLines.push(
        `  - [MISSING] ${link.target} (expected -> ${link.source})`,
      );
      continue;
    }
    if (!info.isSymbolicLink()) {
      symlinkLines.push(`  - [DRIFTED] ${link.target} (not a symlink)`);
      continue;
    }
    const rawTarget = await fs.readlink(link.target);
    const resolvedTarget = path.resolve(path.dirname(link.target), rawTarget);
    if (resolvedTarget === path.resolve(link.source)) {
      symlinkLines.push(`  - [OK]      ${link.source} -> ${link.target}`);
    } else {
      symlinkLines.push(
        `  - [DRIFTED] ${link.target} (points to ${resolvedTarget}, expected ${link.source})`,
      );
    }
  }
  if (symlinkLines.length === 0) {
    symlinkLines.push("  - No tracked symlinks");
  }

  const packageLines: string[] = [];
  for (const manager of PACKAGES_MANAGER) {
    const trackedEntry = metadata.packages?.[manager];
    const trackedItems = trackedEntry?.items ?? [];
    if (trackedItems.length === 0) continue;

    const isAvailable =
      manager === "flatpak" ? scan.flatpak : scan.packageManager === manager;

    if (!isAvailable) {
      packageLines.push(
        `  - [UNAVAILABLE] (${manager}) ${trackedItems.length} tracked packages`,
      );
      continue;
    }

    try {
      const installed =
        manager === "flatpak"
          ? await PackageManagers.flatpak.getInstalledPackages(
              trackedEntry?.scope ?? "system",
            )
          : await PackageManagers[manager].getInstalledPackages();

      const installedSet = new Set(installed);
      const missing = trackedItems.filter((pkg) => !installedSet.has(pkg));
      const installedCount = trackedItems.length - missing.length;

      packageLines.push(
        `  - [${missing.length === 0 ? "OK" : "DRIFTED"}] (${manager}) ${installedCount}/${trackedItems.length} installed`,
      );
      for (const pkg of missing) {
        packageLines.push(`      [MISSING] ${pkg}`);
      }
    } catch (error) {
      packageLines.push(
        `  - [UNKNOWN] (${manager}) failed to query installed packages: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  if (packageLines.length === 0) {
    packageLines.push("  - No tracked packages");
  }

  const repoLines: string[] = [];
  if (metadata.flatpak?.remotes?.length) {
    if (!scan.flatpak) {
      repoLines.push(
        `  - [UNAVAILABLE] (flatpak) ${metadata.flatpak.remotes.length} tracked remotes`,
      );
    } else {
      try {
        const activeRemotes = await getFlatpakRemotes(metadata.flatpak.scope);
        for (const url of metadata.flatpak.remotes) {
          const name = deriveRemoteName(url);
          const status = activeRemotes.has(name) ? "OK" : "MISSING";
          repoLines.push(`  - [${status}] (flatpak:${name}) ${url}`);
        }
      } catch (error) {
        repoLines.push(
          `  - [UNKNOWN] (flatpak) failed to query remotes: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
  if (metadata.dnf) {
    if (metadata.dnf.rpmfusion) repoLines.push("  - [TRACKED] (dnf) rpmfusion");
    if (metadata.dnf.terra) repoLines.push("  - [TRACKED] (dnf) terra");
    for (const copr of metadata.dnf.copr ?? []) {
      repoLines.push(`  - [TRACKED] (dnf:copr) ${copr}`);
    }
    for (const url of metadata.dnf.remotes ?? []) {
      repoLines.push(`  - [TRACKED] (dnf:${deriveRemoteName(url)}) ${url}`);
    }
  }
  if (repoLines.length === 0) {
    repoLines.push("  - No tracked repositories");
  }

  const mimeLines: string[] = [];
  const trackedMime = metadata.mimeapps ?? {};
  const mimeKeys = Object.keys(trackedMime);
  if (mimeKeys.length > 0) {
    let liveMime: Record<string, string> = {};
    try {
      liveMime = parseMimeDefaults(
        await fs.readFile(getMimeAppsPath(), "utf8"),
      );
    } catch {
      // missing mimeapps.list -> all tracked entries reported MISSING
    }
    for (const mime of mimeKeys) {
      const expected = trackedMime[mime];
      const actual = liveMime[mime];
      if (!actual) {
        mimeLines.push(`  - [MISSING] ${mime} (expected ${expected})`);
      } else if (actual === expected) {
        mimeLines.push(`  - [OK]      ${mime} -> ${actual}`);
      } else {
        mimeLines.push(
          `  - [DRIFTED] ${mime} (got ${actual}, expected ${expected})`,
        );
      }
    }
  } else {
    mimeLines.push("  - No tracked mimeapps");
  }

  clack.note(
    [
      "SYMLINKS",
      ...symlinkLines,
      "",
      "PACKAGES",
      ...packageLines,
      "",
      "REPOSITORIES",
      ...repoLines,
      "",
      "MIMEAPPS",
      ...mimeLines,
    ].join("\n"),
    "Tracked State",
  );

  clack.outro("Status check completed");
}
