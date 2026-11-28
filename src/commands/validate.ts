import * as v from "valibot";
import fs from "node:fs/promises";
import pathModule from "node:path";
import * as clack from "@clack/prompts";
import { expandPath } from "#/utils/path";
import { ConfigSchema } from "#/core/config/schema";
import { parseConfigTOML } from "#/core/config/parser";
import { symlinkValidation } from "#/utils/validation";
import { diffConfig } from "#/core/diff";
import type { DiffConfigResponse } from "#/types/core";

export async function validateCommand(
  path: string,
): Promise<[ConfigSchema, DiffConfigResponse] | undefined> {
  const expandedPath = expandPath(path);
  const absPath = (await fs.stat(expandedPath)).isDirectory()
    ? pathModule.join(expandedPath, "config.toml")
    : expandedPath;

  clack.log.step("Validating Configuration");
  const spinner = clack.spinner();
  spinner.start("Validating...");

  try {
    const config = await parseConfigTOML(absPath);
    const validatedConfig = v.parse(ConfigSchema, config);
    const diffValidatedConfig = diffConfig(validatedConfig);

    symlinkValidation(diffValidatedConfig.symlinks);
    // clack.note(JSON.stringify(validatedConfig, null, 2));
    //
    spinner.stop("Successfully validated with no errors!");
    return [validatedConfig, diffValidatedConfig];
  } catch (e) {
    clack.log.error(e instanceof Error ? e.message : String(e));
    spinner.stop("Validation failed");
    return ;
  }
}
