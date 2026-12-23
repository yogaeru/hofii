/**
 * Implementation of the `hofii validate` command.
 *
 * Performs strict schema and symlink pre-flight validation, followed by
 * non-fatal remote package availability checks against the host's active
 * package managers.
 */

import * as clack from "@clack/prompts";
import { loadAndParseConfig } from "#/core/config/parser";
import type { ConfigSchema } from "#/core/config/schema";
import { runScan } from "#/core/detect";
import { diffConfig } from "#/core/diff";
import { errorManager } from "#/core/errors";
import { setHofiEnv } from "#/data/env";
import type { DiffConfigResponse } from "#/types/core";
import { getDefaultConfigDir } from "#/utils/path";
import { packageValidation, symlinkValidation } from "#/utils/validation";

/** Validated configuration, computed diff, and resolved paths returned by `validateCommand`. */
export interface ValidateResult {
  config: ConfigSchema;
  diff: DiffConfigResponse;
  configPath: string;
  configDir: string;
}

/** Optional behavior flags for `validateCommand`. */
export interface ValidateCommandOptions {
  /** Skip running `runScan()` when the caller has already scanned the host. */
  skipScan?: boolean;
}

/**
 * Parse and validate configuration files without applying any changes.
 *
 * @param dir - Path to a configuration directory or TOML file (defaults to `"."`).
 * @param options - Optional flags (e.g. `skipScan` when invoked from `switchCommand`).
 * @returns `ValidateResult` on success, or `undefined` if strict validation fails.
 */
export async function validateCommand(
  dir = getDefaultConfigDir(),
  options: ValidateCommandOptions = {},
): Promise<ValidateResult | undefined> {
  clack.log.step("Validating Configuration");
  const spinner = clack.spinner();
  spinner.start("Validating...");

  try {
    if (!options.skipScan) {
      await runScan();
    }

    const { config, configPath, configDir } = await loadAndParseConfig(dir);
    if (config.pacman?.aur_helper) {
      setHofiEnv("helperAur", config.pacman.aur_helper);
    }

    const diff = diffConfig(config);

    await symlinkValidation(diff.symlinks);
    spinner.stop("Configuration validated with no symlink/schema errors!");

    await packageValidation(diff.packages, {
      hasNewDnfRepos: diff.repositories.dnf.added.length > 0,
      hasNewFlatpakRemotes: diff.repositories.flatpak.added.length > 0,
    });

    return { config, diff, configPath, configDir };
  } catch (error) {
    spinner.stop("Validation failed");
    errorManager.handleFatal(error);
    return;
  }
}
