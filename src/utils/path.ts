/**
 * Path expansion and configuration file resolution helpers.
 */

import type { Stats } from "node:fs";
import fs from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { ConfigError } from "#/core/errors";

/**
 * Expand a leading `~` or `~/` to the current user's home directory,
 * or resolve relative paths against the current working directory.
 *
 * @param p - Raw input path string.
 * @returns Resolved absolute path.
 */
export function expandPath(p: string): string {
  if (p === "~") {
    return getHomedir();
  }
  if (p.startsWith("~/")) {
    return path.join(getHomedir(), p.slice(2));
  }
  return path.resolve(p);
}

/**
 * Return the current user's home directory via `node:os`.
 *
 * @returns Home directory path.
 */
export function getHomedir(): string {
  return homedir();
}

/**
 * Return the default Hofii configuration directory (`~/.config/hofii`).
 *
 * @returns Absolute path to `~/.config/hofii`.
 */
export function getDefaultConfigDir(): string {
  return path.join(getHomedir(), ".config", "hofii");
}

/**
 * Resolve a configuration directory (appending `config.toml`) or direct TOML file path,
 * verifying that the resolved file exists.
 *
 * @param inputPath - Path to a config directory or TOML file (defaults to `~/.config/hofii`).
 * @returns Object containing `configPath` and its parent `configDir`.
 * @throws {ConfigError} When the path or `config.toml` file does not exist.
 */
export async function resolveConfigPath(
  inputPath = getDefaultConfigDir(),
): Promise<{ configPath: string; configDir: string }> {
  const expanded = expandPath(inputPath);

  let stats: Stats;
  try {
    stats = await fs.stat(expanded);
  } catch (error) {
    throw new ConfigError(`Configuration path not found: ${expanded}`, {
      cause: error,
    });
  }

  const configPath = stats.isDirectory()
    ? path.join(expanded, "config.toml")
    : expanded;

  if (stats.isDirectory()) {
    try {
      const fileStats = await fs.stat(configPath);
      if (!fileStats.isFile()) {
        throw new ConfigError(
          `Configuration path is not a file: ${configPath}`,
        );
      }
    } catch (error) {
      if (error instanceof ConfigError) throw error;
      throw new ConfigError(`Configuration file not found: ${configPath}`, {
        cause: error,
      });
    }
  }

  return {
    configPath,
    configDir: path.dirname(configPath),
  };
}
