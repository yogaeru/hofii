/**
 * Symlink execution module.
 *
 * Creates and removes user-space symlinks according to the computed diff,
 * backs up conflicting targets into `~/.config/hofii/backups/<timestamp>/`
 * when `general.backup` is enabled, warns and skips on per-item errors, and
 * records only successfully applied changes in `hofii-lock.json`.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import * as clack from "@clack/prompts";
import { getHofiEnv } from "#/data/env";
import { getMetadata, setMetadata } from "#/data/metadata";
import {
  backupFile,
  createBackupSessionDir,
  createSymlink,
  getFileInfo,
  removeSymlink,
} from "#/utils/fs";
import type { ConfigSymlinks, SymlinkObject } from "./config/schema";
import { type ExecutionReport, errorManager, type SkipEntry } from "./errors";

/** Input diff shape accepted by `applySymlinks` and `symlinkValidation`. */
export interface SymlinksArgument {
  added: ConfigSymlinks;
  removed: ConfigSymlinks;
}

/** Optional settings for `applySymlinks`. */
export interface ApplySymlinksOptions {
  backupSessionDir?: string;
}

/**
 * Apply symlink additions and removals using safe execution (`warn -> skip -> continue`).
 *
 * Existing conflicting targets are moved into `backupSessionDir` when backup is enabled,
 * and `hofii-lock.json` metadata is updated only with symlinks that succeeded.
 *
 * @param symlinks - Symlinks to add and remove.
 * @param options - Optional shared backup directory path for this run.
 * @returns `ExecutionReport` listing applied and skipped symlink entries.
 */
export async function applySymlinks(
  symlinks: SymlinksArgument,
  options: ApplySymlinksOptions = {},
): Promise<ExecutionReport<SymlinkObject>> {
  if (!symlinks) return { applied: [], skipped: [] };

  const isBackup = getHofiEnv("general")?.backup ?? true;
  const backupSessionDir = options.backupSessionDir ?? createBackupSessionDir();
  const { added = [], removed = [] } = symlinks;

  const appliedAdded: SymlinkObject[] = [];
  const appliedRemoved: SymlinkObject[] = [];
  const skipped: SkipEntry[] = [];

  for (const link of removed) {
    try {
      const info = await getFileInfo(link.target);

      if (!info) {
        clack.log.warn(
          `Target doesn't exist: ${link.target}, removing stale entry from state`,
        );
        appliedRemoved.push(link);
        continue;
      }

      if (!info.isSymbolicLink()) {
        clack.log.warn(
          `${link.target} is not a symlink, leaving file untouched and removing from state`,
        );
        appliedRemoved.push(link);
        continue;
      }

      await removeSymlink(link.target);
      appliedRemoved.push(link);
      clack.log.success(`Successfully removed symlink ${link.target}`);
    } catch (error) {
      skipped.push(errorManager.handleSafe(error, link.target, "symlink"));
    }
  }

  for (const link of added) {
    try {
      const sourceInfo = await getFileInfo(link.source);
      if (!sourceInfo) {
        skipped.push(
          errorManager.recordSkip(
            link.target,
            `Source not found: ${link.source}`,
            "symlink",
          ),
        );
        continue;
      }

      const infoTarget = await getFileInfo(link.target);

      if (infoTarget) {
        if (infoTarget.isSymbolicLink()) {
          const rawLink = await fs.readlink(link.target);
          const resolvedLink = path.resolve(path.dirname(link.target), rawLink);
          if (resolvedLink === path.resolve(link.source)) {
            await removeSymlink(link.target);
            await createSymlink(link.source, link.target);
            appliedAdded.push(link);
            clack.log.success(
              `Recreated symlink ${link.source} -> ${link.target}`,
            );
            continue;
          }
        }

        if (isBackup) {
          const backupDest = await backupFile(link.target, backupSessionDir);
          if (backupDest) {
            clack.log.info(`Backed up ${link.target} -> ${backupDest}`);
          }
        } else {
          skipped.push(
            errorManager.recordSkip(
              link.target,
              "Target already exists and backup is disabled",
              "symlink",
            ),
          );
          continue;
        }
      }

      await createSymlink(link.source, link.target);
      appliedAdded.push(link);
      clack.log.success(
        `Successfully created symlink ${link.source} -> ${link.target}`,
      );
    } catch (error) {
      skipped.push(errorManager.handleSafe(error, link.target, "symlink"));
    }
  }

  const existingSymlinks = getMetadata().symlinks ?? [];
  const nextSymlinks = existingSymlinks
    .filter((link) => !appliedRemoved.some((r) => isDeepStrictEqual(r, link)))
    .filter((link) => !appliedAdded.some((a) => isDeepStrictEqual(a, link)))
    .concat(appliedAdded);

  setMetadata("symlinks", nextSymlinks);

  return {
    applied: [...appliedAdded, ...appliedRemoved],
    skipped,
  };
}
