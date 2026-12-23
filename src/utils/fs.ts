/**
 * Low-level filesystem helpers for symlinks, `lstat` inspection, and
 * centralized timestamped backups under `~/.config/hofii/backups/<timestamp>`.
 */

import type { Stats } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { getDefaultConfigDir, getHomedir } from "./path";

/**
 * Create a symlink from `source` to `target`, ensuring parent directories exist first.
 *
 * @param source - Existing dotfile or directory path to link to.
 * @param target - Symlink destination path on the host.
 */
async function createSymlink(source: string, target: string) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.symlink(source, target);
}

/**
 * Remove a symlink at `target` using `fs.unlink`.
 *
 * @param target - Path to the symlink to remove.
 */
async function removeSymlink(target: string) {
  await fs.unlink(target);
}

/**
 * Inspect file or symlink metadata using `fs.lstat` without following symlinks.
 *
 * @param filePath - Path to inspect.
 * @returns `Stats` object if the path exists, or `null` if missing/inaccessible.
 */
async function getFileInfo(filePath: string): Promise<Stats | null> {
  try {
    return await fs.lstat(filePath);
  } catch {
    return null;
  }
}

/**
 * Build a backup session directory path under `~/.config/hofii/backups/<timestamp>`.
 *
 * @param timestamp - Optional filesystem-safe timestamp string (defaults to current ISO timestamp).
 * @returns Absolute path to the backup session directory.
 */
function createBackupSessionDir(
  timestamp = new Date().toISOString().replace(/[:.]/g, "-"),
): string {
  return path.join(getDefaultConfigDir(), "backups", timestamp);
}

/**
 * Compute the destination path inside `backupSessionDir` for `targetPath`,
 * preserving relative structure from `$HOME` to prevent filename collisions.
 *
 * @param targetPath - Original target path being backed up.
 * @param backupSessionDir - Root directory for the current backup session.
 * @returns Absolute destination path inside `backupSessionDir`.
 */
function resolveBackupDestination(
  targetPath: string,
  backupSessionDir: string,
): string {
  const home = path.resolve(getHomedir());
  const resolvedTarget = path.resolve(targetPath);
  const relToHome = path.relative(home, resolvedTarget);

  const subPath =
    relToHome && !relToHome.startsWith("..") && !path.isAbsolute(relToHome)
      ? relToHome
      : resolvedTarget.replace(/^\/+/, "");

  return path.join(backupSessionDir, subPath);
}

/**
 * Move an existing file, directory, or symlink at `targetPath` into `backupSessionDir`.
 * Falls back to recursive copy + removal if `fs.rename` fails with `EXDEV` across mounts.
 *
 * @param targetPath - Existing target path to back up.
 * @param backupSessionDir - Backup session directory path.
 * @returns Destination path of the backup, or `null` if `targetPath` did not exist.
 */
async function backupFile(
  targetPath: string,
  backupSessionDir: string,
): Promise<string | null> {
  if (!(await getFileInfo(targetPath))) return null;

  const destination = resolveBackupDestination(targetPath, backupSessionDir);
  await fs.mkdir(path.dirname(destination), { recursive: true });

  try {
    await fs.rename(targetPath, destination);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EXDEV") {
      await fs.cp(targetPath, destination, {
        recursive: true,
        verbatimSymlinks: true,
      });
      await fs.rm(targetPath, { recursive: true, force: true });
    } else {
      throw error;
    }
  }

  return destination;
}

export {
  backupFile,
  createBackupSessionDir,
  createSymlink,
  getFileInfo,
  removeSymlink,
  resolveBackupDestination,
};
