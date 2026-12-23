/**
 * Pacman and AUR package manager adapter.
 *
 * Executes database syncs, package installations, removals, installed package
 * queries, and remote availability checks via the configured AUR helper (`yay`
 * or `paru`) or falls back to `sudo pacman` when no AUR helper is present.
 */

import { getHofiEnv } from "#/data/env";
import { spawn } from "#/utils/spawn";
import type { PackageAvailabilityResult } from "./index";

/**
 * Static adapter for Arch-family `pacman` and AUR helpers.
 */
export abstract class Pacman {
  /**
   * Sync package databases and upgrade installed packages (`sudo pacman -Syu --noconfirm`)
   * to avoid partial upgrades before installing new packages.
   */
  static async syncDatabase() {
    await spawn({
      cmd: ["sudo", "pacman", "-Syu", "--noconfirm"],
      errMsg: "Failed to sync package database pacman",
    });
  }

  /**
   * List all currently installed packages on the system using `pacman -Qq`.
   *
   * @returns Array of installed package names.
   */
  static async getInstalledPackages(): Promise<string[]> {
    const { stdout } = await spawn({
      cmd: ["pacman", "-Qq"],
      opt: { stdout: "pipe" },
    });
    return (stdout ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  /**
   * Install packages using the configured AUR helper or `sudo pacman`.
   *
   * @param packages - Package names to install.
   * @param _scope - Unused (Pacman operates system-wide).
   */
  static async install(
    packages: string[],
    _scope?: "user" | "system",
    _repos?: string[],
  ) {
    if (packages.length <= 0) return;

    const aurHelper = getHofiEnv("helperAur");
    const packagesSet = new Set(packages);
    const cmd = aurHelper
      ? [aurHelper, "-S", "--needed", "--noconfirm", ...packagesSet]
      : ["sudo", "pacman", "-S", "--needed", "--noconfirm", ...packagesSet];

    await spawn({
      cmd,
      errMsg: "Failed to install packages pacman",
    });
  }

  /**
   * Remove packages using the configured AUR helper or `sudo pacman`.
   *
   * @param packages - Package names to remove.
   * @param _scope - Unused (Pacman operates system-wide).
   */
  static async remove(packages: string[], _scope?: "user" | "system") {
    if (packages.length <= 0) return;

    const aurHelper = getHofiEnv("helperAur");
    const packagesSet = new Set(packages);
    const cmd = aurHelper
      ? [aurHelper, "-R", "--noconfirm", ...packagesSet]
      : ["sudo", "pacman", "-R", "--noconfirm", ...packagesSet];

    await spawn({
      cmd,
      errMsg: "Failed to uninstall packages pacman",
    });
  }

  /**
   * Query official repos and AUR (if an AUR helper is active) with `-Si` to check
   * whether requested packages exist remotely before applying changes.
   *
   * @param packages - Package names to verify.
   * @param _scope - Unused.
   * @returns Lists of `available` and `missing` packages, or a non-fatal `warning` if querying failed.
   */
  static async checkAvailablePackages(
    packages: string[],
    _scope?: "user" | "system",
    _repos?: string[],
  ): Promise<PackageAvailabilityResult> {
    const unique = [...new Set(packages.map((p) => p.trim()).filter(Boolean))];
    if (unique.length === 0) return { available: [], missing: [] };

    const helper = getHofiEnv("helperAur") ?? "pacman";
    try {
      const { stdout, stderr, exitCode } = await spawn({
        cmd: [helper, "-Si", ...unique],
        reject: false,
        opt: { stdin: "ignore", stdout: "pipe", stderr: "pipe" },
      });

      if (exitCode === 0) {
        return { available: unique, missing: [] };
      }

      const found = new Set<string>();
      for (const line of (stdout ?? "").split(/\r?\n/)) {
        const match = line.match(/^Name\s*:\s*(\S+)/);
        if (match?.[1]) found.add(match[1]);
      }

      const stderrText = stderr ?? "";
      if (found.size === 0 && !/not found|could not find/i.test(stderrText)) {
        return {
          available: [],
          missing: [],
          warning: stderrText.trim() || `Failed to query ${helper} remotes`,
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
