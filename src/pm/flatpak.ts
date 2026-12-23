/**
 * Flatpak package manager adapter.
 *
 * Supports both `"user"` and `"system"` installation scopes for syncing
 * appstream metadata, listing installed apps, installing/uninstalling app IDs,
 * and verifying remote availability via `flatpak remote-ls`.
 */

import { spawn } from "#/utils/spawn";
import type { PackageAvailabilityResult } from "./index";

type FlatpakScope = "user" | "system";

/**
 * Return `--user` flag when operating in user scope, or an empty array for system scope.
 *
 * @param scope - Target Flatpak scope.
 * @returns Scope CLI arguments.
 */
function scopeArgs(scope: FlatpakScope): string[] {
  return scope === "user" ? ["--user"] : [];
}

/**
 * Static adapter for Flatpak application operations.
 */
export abstract class Flatpak {
  /**
   * Update local Flatpak appstream metadata (`flatpak update --appstream`).
   */
  static async syncDatabase() {
    await spawn({
      cmd: ["flatpak", "update", "--appstream"],
      errMsg: "Failed to sync package database flatpak",
    });
  }

  /**
   * List installed Flatpak application IDs for the given scope.
   *
   * @param scope - Flatpak scope (`"user"` or `"system"`).
   * @returns Array of installed Flatpak application IDs.
   */
  static async getInstalledPackages(
    scope: FlatpakScope = "system",
  ): Promise<string[]> {
    const { stdout } = await spawn({
      cmd: [
        "flatpak",
        ...scopeArgs(scope),
        "list",
        "--app",
        "--columns=application",
      ],
      opt: { stdout: "pipe" },
    });
    return (stdout ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  /**
   * Install Flatpak application IDs in `"user"` or `"system"` scope.
   *
   * @param packages - Flatpak application IDs to install.
   * @param scope - Installation scope (defaults to `"system"`).
   */
  static async install(
    packages: string[],
    scope: FlatpakScope = "system",
    _repos?: string[],
  ) {
    if (packages.length <= 0) return;

    if (scope === "user") {
      await spawn({
        cmd: ["flatpak", "install", "--user", "-y", ...new Set(packages)],
        errMsg: "Failed to install packages flatpak",
      });
    } else {
      await spawn({
        cmd: ["sudo", "flatpak", "install", "-y", ...new Set(packages)],
        errMsg: "Failed to install packages flatpak",
      });
    }
  }

  /**
   * Uninstall Flatpak application IDs from `"user"` or `"system"` scope.
   *
   * @param packages - Flatpak application IDs to remove.
   * @param scope - Installation scope (defaults to `"system"`).
   */
  static async remove(packages: string[], scope: FlatpakScope = "system") {
    if (packages.length <= 0) return;

    if (scope === "user") {
      await spawn({
        cmd: ["flatpak", "uninstall", "--user", "-y", ...new Set(packages)],
        errMsg: "Failed to remove packages flatpak",
      });
    } else {
      await spawn({
        cmd: ["sudo", "flatpak", "uninstall", "-y", ...new Set(packages)],
        errMsg: "Failed to remove packages flatpak",
      });
    }
  }

  /**
   * Check whether requested Flatpak application IDs exist in configured remotes
   * via `flatpak remote-ls --app --columns=application`.
   *
   * @param packages - Flatpak application IDs to verify.
   * @param scope - Flatpak scope to query (defaults to `"system"`).
   * @returns Lists of `available` and `missing` app IDs, or a non-fatal `warning` on error.
   */
  static async checkAvailablePackages(
    packages: string[],
    scope: FlatpakScope = "system",
    _repos?: string[],
  ): Promise<PackageAvailabilityResult> {
    const unique = [...new Set(packages.map((p) => p.trim()).filter(Boolean))];
    if (unique.length === 0) return { available: [], missing: [] };

    try {
      const { stdout, stderr, exitCode } = await spawn({
        cmd: [
          "flatpak",
          ...scopeArgs(scope),
          "remote-ls",
          "--app",
          "--columns=application",
        ],
        reject: false,
        opt: { stdin: "ignore", stdout: "pipe", stderr: "pipe" },
      });

      const found = new Set(
        (stdout ?? "")
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean),
      );

      if (exitCode !== 0 && found.size === 0) {
        return {
          available: [],
          missing: [],
          warning: stderr?.trim() || "Failed to query Flatpak remotes",
        };
      }

      return {
        available: unique.filter((pkg) => found.has(pkg)),
        missing: unique.filter((pkg) => !found.has(pkg)),
      };
    } catch (error) {
      return {
        available: [],
        missing: [],
        warning: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
