/**
 * Lock file state manager (`~/.config/hofii/hofii-lock.json`).
 *
 * Loads, reads, updates, and atomically writes the persisted state of applied
 * symlinks, packages, repositories, and general settings.
 */

import fs from "node:fs/promises";
import path from "node:path";
import type { ConfigSchema } from "#/core/config/schema";
import { ConfigError } from "#/core/errors";
import type { MetadataPackages } from "#/core/package";
import { getHomedir } from "#/utils/path";

type ConfigBase = Omit<ConfigSchema, "general" | "pacman" | "flatpak" | "dnf">;
type Config = ConfigBase & {
  general?: ConfigSchema["general"];
  flatpak?: Omit<NonNullable<ConfigSchema["flatpak"]>, "packages">;
  dnf?: {
    rpmfusion?: boolean;
    terra?: boolean;
    copr?: string[];
    remotes?: string[];
  };
  packages?: Partial<MetadataPackages>;
  mimeapps?: Record<string, string>;
};

export interface Metadata {
  config?: Config;
}

const CONFIG: Config = {};
const METADATA_FILENAME = "hofii-lock.json";

/**
 * Return the absolute path to the Hofii lock file (`~/.config/hofii/hofii-lock.json`).
 *
 * @returns Absolute path to `hofii-lock.json`.
 */
export function getMetadataPath() {
  return path.resolve(getHomedir(), ".config", "hofii", METADATA_FILENAME);
}

/**
 * Check whether `hofii-lock.json` currently exists on disk.
 *
 * @returns `true` if the lock file is accessible, `false` otherwise.
 */
export async function hasMetadataFile(): Promise<boolean> {
  try {
    await fs.access(getMetadataPath());
    return true;
  } catch {
    return false;
  }
}

/**
 * Return the in-memory configuration metadata object.
 *
 * @returns Current tracked `Config` state.
 */
export function getMetadata() {
  return CONFIG;
}

/**
 * Read a specific section from the in-memory metadata object.
 *
 * @param key - Section key (e.g. `"symlinks"`, `"packages"`, `"flatpak"`, `"dnf"`).
 * @returns Tracked state for `key`.
 */
export function getMetadataKey<K extends keyof Config>(key: K) {
  return CONFIG[key];
}

/**
 * Update a specific section in the in-memory metadata object.
 *
 * @param key - Section key to update.
 * @param value - New section state to store.
 */
export function setMetadata<K extends keyof Config>(key: K, value: Config[K]) {
  CONFIG[key] = value;
}

/**
 * Clear all keys from the in-memory metadata object (primarily used in tests).
 */
export function resetMetadata() {
  for (const key of Object.keys(CONFIG) as Array<keyof Config>) {
    delete CONFIG[key];
  }
}

/**
 * Load persisted state from `~/.config/hofii/hofii-lock.json` into memory.
 * Silently does nothing if the lock file does not exist yet (`ENOENT`).
 */
export async function setDefaultMetadata() {
  const metadataPath = getMetadataPath();

  try {
    await loadMetadataFile(metadataPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

/**
 * Atomically persist the current in-memory metadata to `~/.config/hofii/hofii-lock.json`
 * by writing to a temporary file (`0600`) and renaming it into place.
 */
export async function writeMetadata() {
  const metadataPath = getMetadataPath();
  const metadatadir = path.dirname(metadataPath);

  await fs.mkdir(metadatadir, { recursive: true });
  const metadata: Metadata = {
    config: CONFIG,
  };

  const temporaryPath = `${metadataPath}.tmp`;
  await fs.writeFile(temporaryPath, `${JSON.stringify(metadata, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  await fs.rename(temporaryPath, metadataPath);
}

/**
 * Read and validate JSON lock file contents into the in-memory `CONFIG` store.
 *
 * @param metadataPath - Absolute path to the JSON lock file.
 * @throws {ConfigError} When the file does not conform to the expected `Metadata` shape.
 */
async function loadMetadataFile(metadataPath: string) {
  const parsed: unknown = JSON.parse(await fs.readFile(metadataPath, "utf8"));
  if (!isMetadata(parsed)) {
    throw new ConfigError(`Invalid metadata file: ${metadataPath}`);
  }
  resetMetadata();
  Object.assign(CONFIG, parsed.config ?? {});
}

/**
 * Type guard verifying that parsed lock file JSON has an optional object `config` field.
 *
 * @param value - Unknown parsed JSON value.
 * @returns `true` if `value` matches `Metadata`.
 */
function isMetadata(value: unknown): value is Metadata {
  if (!value || typeof value !== "object") return false;
  const config = (value as { config?: unknown }).config;
  return (
    config === undefined || (typeof config === "object" && config !== null)
  );
}
