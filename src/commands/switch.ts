import path from "node:path";
import * as clack from "@clack/prompts";
import { deepmerge } from "deepmerge-ts";

import { runScan } from "#/core/detect";
import { setHofiEnv } from "#/data/env";
import { validateCommand } from "./validate";
import { applySymlinks } from "#/core/symlink";
import { setMetadata } from "#/data/metadata";
import { diffConfig, buildDiffString } from "#/core/diff";
import { installPackages } from "#/core/package";
import { applyRepositories } from "#/core/repository";

/**
 * Command to switch config into a new config
 */
export async function switchCommand(configDir: string) {
  const configPath = path.join(configDir, "config.toml");

  setHofiEnv("configDir", configDir);

  clack.intro("Switching configuration");
  clack.log.info("Scanning system environment...");
  await runScan(); // scan system environment

  // parse and validate config
  const [validatedConfig, diffValidatedConfig] =
    (await validateCommand(configPath)) ?? [];
  
  if (!validatedConfig || !diffValidatedConfig) {
    process.exitCode = 1;
    clack.log.error("Failed to parse or validate config");
    return;
  }

  setHofiEnv("general", deepmerge(validatedConfig.general, { backup: true }));
  if (validatedConfig.pacman?.aur_helper) {
    setHofiEnv("helperAur", validatedConfig.pacman.aur_helper);
  }

  // diff config and apply config changes
  const diffString = buildDiffString(diffValidatedConfig);

  // Print the diff string to the console for review
  // clack.note(JSON.stringify(parsedConfig, null, 2), "Parsed Config Response");
  // clack.note(JSON.stringify(diffConfigRes, null, 2));

  clack.note(diffString, "Config To Apply");

  const isApplyConfig = await clack.confirm({
    message: "Apply config changes? (Please review the changes first!!)",
  });

  if (!isApplyConfig || clack.isCancel(isApplyConfig)) {
    clack.log.warn("Config changes not applied.");
    return;
  }

  await applySymlinks(diffValidatedConfig.symlinks);
  await applyRepositories(diffValidatedConfig.repositories, validatedConfig);
  await installPackages(diffValidatedConfig.packages);
  setMetadata("general", validatedConfig.general);
}
