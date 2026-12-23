/**
 * TOML configuration parser and recursive import resolver.
 *
 * Reads a root `config.toml` (or specified TOML file), validates each file
 * against `ConfigSchema`, expands relative symlink paths per file, detects
 * circular imports, and merges imported base configs so the main config
 * overrides imported defaults.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { deepmerge } from "deepmerge-ts";
import { parse as parseToml } from "smol-toml";
import * as v from "valibot";
import { ConfigError } from "#/core/errors";
import {
  expandPath,
  getDefaultConfigDir,
  resolveConfigPath,
} from "#/utils/path";
import { ConfigSchema, type ConfigSymlinks } from "./schema";

/**
 * Parse a TOML configuration file and recursively merge its `general.imports`.
 *
 * Imported files act as base layers that are overridden by the importing file.
 *
 * @param filePath - Path to the TOML file to parse.
 * @param visitedPaths - Set of already-visited absolute paths used to detect circular imports.
 * @returns Merged and schema-validated configuration object.
 * @throws {ConfigError} When a circular import is detected, the file cannot be read, or TOML syntax is invalid.
 */
export async function parseConfigTOML(
  filePath: string,
  visitedPaths = new Set<string>(),
): Promise<ConfigSchema> {
  const absoluteFilePath = path.resolve(filePath);
  if (visitedPaths.has(absoluteFilePath)) {
    throw new ConfigError(`Circular dependency detected: ${absoluteFilePath}`);
  }

  visitedPaths.add(absoluteFilePath);

  let content: string;
  try {
    content = await fs.readFile(absoluteFilePath, "utf8");
  } catch (error) {
    throw new ConfigError(`Failed to read config file: ${absoluteFilePath}`, {
      cause: error,
    });
  }

  let toml: unknown;
  try {
    toml = parseToml(content);
  } catch (error) {
    throw new ConfigError(
      `Invalid TOML syntax in ${absoluteFilePath}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  const parsedConfig = v.parse(ConfigSchema, toml);

  const { general = {}, symlinks: symlinkConfig = [] } = parsedConfig;
  const importedSources = general.imports ?? [];
  if (general.imports) delete general.imports;

  const parentAbsoluteDir = path.dirname(absoluteFilePath);
  parsedConfig.symlinks = expandSymlinkPath(parentAbsoluteDir, symlinkConfig);

  let mergedParentConfigs: ConfigSchema = {};

  for (const source of importedSources) {
    const absoluteChildPath = path.resolve(parentAbsoluteDir, source);
    const parsedChildConfig = await parseConfigTOML(
      absoluteChildPath,
      visitedPaths,
    );
    mergedParentConfigs = deepmerge(mergedParentConfigs, parsedChildConfig);
  }

  return deepmerge(mergedParentConfigs, parsedConfig);
}

/**
 * Resolve a directory or file path, then parse and validate the configuration tree.
 *
 * @param inputPath - Configuration directory or TOML file path (defaults to `"."`).
 * @returns Parsed configuration along with the resolved `configPath` and `configDir`.
 */
export async function loadAndParseConfig(inputPath = getDefaultConfigDir()) {
  const { configPath, configDir } = await resolveConfigPath(inputPath);
  const config = await parseConfigTOML(configPath);
  return { config, configPath, configDir };
}

/**
 * Resolve relative symlink `source` paths against the declaring TOML's directory
 * and expand `~` in symlink `target` paths.
 *
 * @param filePath - Directory containing the TOML file that declared these symlinks.
 * @param config - Raw symlink entries from the parsed TOML file.
 * @returns Normalized symlink entries with absolute `source` and expanded `target`.
 */
function expandSymlinkPath(
  filePath: string,
  config: ConfigSymlinks | undefined,
): ConfigSymlinks {
  if (!config || config.length === 0) return [];

  const result: ConfigSymlinks = [];

  for (const symlink of config) {
    if (!symlink) continue;
    const { source, target } = symlink;
    const expandSourcePath = path.resolve(filePath, source);
    const expandTargetPath = expandPath(target);
    result.push({
      source: expandSourcePath,
      target: expandTargetPath,
    });
  }
  return result;
}
