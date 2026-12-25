/**
 * Fedora/DNF package manager adapter.
 *
 * Wraps `dnf` CLI commands for metadata cache refresh, querying user-installed
 * packages, installing/removing packages, and verifying remote package
 * availability via `dnf repoquery`.
 */

import { spawn } from "#/utils/spawn";
import type { PackageAvailabilityResult } from "./index";

/**
 * Static adapter for Fedora-family `dnf` package operations.
 */
export abstract class DNF {
  /**
   * Refresh DNF repository metadata cache (`sudo dnf makecache`).
   */
  static async syncDatabase() {
    await spawn({
      cmd: ["sudo", "dnf", "makecache"],
      errMsg: "Failed to sync package database dnf",
    });
  }

  /**
   * List user-installed DNF package names (`dnf repoquery --userinstalled`).
   *
   * @returns Array of installed package names.
   */
  static async getInstalledPackages(): Promise<string[]> {
    const { stdout } = await spawn({
      cmd: ["dnf", "repoquery", "--userinstalled", "--qf", "%{name}\n"],
      opt: { stdout: "pipe" },
    });
    return (stdout ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  /**
   * Install packages non-interactively via `sudo dnf install -y -q`.
   *
   * @param packages - Package names to install.
   * @param _scope - Unused (DNF operates system-wide).
   */
  static async install(
    packages: string[],
    _scope?: "user" | "system",
    repos?: string[],
  ) {
    if (packages.length <= 0) return;

    const repoArgs = (repos ?? []).map((repo) => `--enablerepo=${repo}`);
    await spawn({
      cmd: [
        "sudo",
        "dnf",
        "install",
        "-y",
        "-q",
        ...repoArgs,
        ...new Set(packages),
      ],
      errMsg: "Failed to install packages dnf",
    });
  }

  /**
   * Remove packages non-interactively via `sudo dnf remove -y`.
   *
   * @param packages - Package names to remove.
   * @param _scope - Unused (DNF operates system-wide).
   */
  static async remove(packages: string[], _scope?: "user" | "system") {
    if (packages.length <= 0) return;

    await spawn({
      cmd: ["sudo", "dnf", "remove", "-y", ...new Set(packages)],
      errMsg: "Failed to remove packages dnf",
    });
  }

  /**
   * Query enabled DNF repositories with `dnf repoquery --available` to check
   * which requested packages exist remotely.
   *
   * @param packages - Package names to verify.
   * @param _scope - Unused.
   * @returns Lists of `available` and `missing` packages, or a non-fatal `warning` on query error.
   */
  static async checkAvailablePackages(
    packages: string[],
    _scope?: "user" | "system",
    repos?: string[],
  ): Promise<PackageAvailabilityResult> {
    const unique = [...new Set(packages.map((p) => p.trim()).filter(Boolean))];
    if (unique.length === 0) return { available: [], missing: [] };

    const repoArgs = (repos ?? []).map((repo) => `--enablerepo=${repo}`);
    try {
      const { stdout, stderr, exitCode } = await spawn({
        cmd: [
          "dnf",
          "repoquery",
          "--available",
          ...repoArgs,
          "--qf",
          "%{name}\n",
          ...unique,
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
          warning: stderr?.trim() || "Failed to query DNF repositories",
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
