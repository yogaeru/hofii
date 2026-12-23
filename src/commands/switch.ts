/**
 * Implementation of the `hofii switch` command.
 *
 * Orchestrates the full apply flow: scans the host environment, runs
 * `validateCommand` (schema, strict symlink, and remote package checks),
 * displays the diff, requests user confirmation, executes symlink/repository/package
 * changes with safe execution (warn + skip on failure), persists only succeeded
 * items into `hofii-lock.json`, and prints a final execution summary.
 */

import * as clack from "@clack/prompts";
import { deepmerge } from "deepmerge-ts";

import { runScan } from "#/core/detect";
import { buildDiffString } from "#/core/diff";
import { errorManager } from "#/core/errors";
import { applyMimeApps } from "#/core/mimeapps";
import { installPackages } from "#/core/package";
import { applyRepositories } from "#/core/repository";
import { applySymlinks } from "#/core/symlink";
import { setHofiEnv } from "#/data/env";
import { setMetadata, writeMetadata } from "#/data/metadata";
import { createBackupSessionDir } from "#/utils/fs";
import { getDefaultConfigDir } from "#/utils/path";
import { validateCommand } from "./validate";

/**
 * Switch the host to a target configuration after running `validateCommand` and
 * applying changes using safe execution.
 *
 * @param dir - Path to a configuration directory or TOML file (defaults to `~/.config/hofii`).
 */
export async function switchCommand(dir = getDefaultConfigDir()) {
  clack.intro("Switching configuration");
  clack.log.info("Scanning system environment...");
  await runScan();

  const validated = await validateCommand(dir, { skipScan: true });
  if (!validated) {
    return;
  }

  const {
    config: validatedConfig,
    diff: diffValidatedConfig,
    configDir,
  } = validated;

  setHofiEnv("configDir", configDir);
  setHofiEnv(
    "general",
    deepmerge({ backup: true }, validatedConfig.general ?? {}),
  );

  const diffString = buildDiffString(diffValidatedConfig);
  clack.note(diffString, "Config To Apply");

  const isApplyConfig = await clack.confirm({
    message: "Apply config changes? (Please review the changes first!!)",
  });

  if (!isApplyConfig || clack.isCancel(isApplyConfig)) {
    clack.log.warn("Config changes not applied.");
    return;
  }

  errorManager.clearWarnings();
  const backupSessionDir = createBackupSessionDir();

  const symlinkReport = await applySymlinks(diffValidatedConfig.symlinks, {
    backupSessionDir,
  });
  const repoReport = await applyRepositories(
    diffValidatedConfig.repositories,
    validatedConfig,
  );
  const packageReport = await installPackages(diffValidatedConfig.packages);
  const mimeReport = await applyMimeApps(diffValidatedConfig.mimeapps, {
    backupSessionDir,
  });

  setMetadata("general", validatedConfig.general);
  await writeMetadata();

  const warnings = errorManager.getWarnings();
  const summaryLines = [
    `Applied symlinks     : ${symlinkReport.applied.length}`,
    `Applied repositories : ${repoReport.applied.length}`,
    `Applied packages     : ${packageReport.applied.length}`,
    `Applied mimeapps     : ${mimeReport.applied.length}`,
    `Skipped items        : ${warnings.length}`,
  ];

  if (warnings.length > 0) {
    summaryLines.push("", "Skipped Details:");
    for (const entry of warnings) {
      const prefix = entry.category ? `[${entry.category}] ` : "";
      summaryLines.push(`  - ${prefix}${entry.item}: ${entry.reason}`);
    }
  }

  clack.note(summaryLines.join("\n"), "Switch Summary");
  clack.outro("Switch completed");
}
