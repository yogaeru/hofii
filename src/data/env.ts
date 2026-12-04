/**
 * Process-local runtime environment store for Hofii.
 *
 * Holds host facts discovered by `runScan()` (OS ID, package manager, AUR helper,
 * Flatpak availability) as well as active config directory and `[general]` flags.
 */

import type { ConfigGeneral } from "#/core/config/schema";

interface HofiEnv {
  osId?: string;
  osName?: string;
  platform?: string;
  packageManager?: string;

  flatpak: boolean;
  isFlatpak: boolean;
  helperAur: "paru" | "yay" | null;

  general?: ConfigGeneral;
  configDir?: string;
}

const env: HofiEnv = {
  osName: undefined,
  osId: undefined,
  platform: process.platform,
  packageManager: undefined,
  helperAur: null,
  isFlatpak: false,
  flatpak: false,
};

/**
 * Retrieve a single value from the in-memory Hofii environment store.
 *
 * @param key - Environment property key.
 * @returns Current value for `key`.
 */
export function getHofiEnv<K extends keyof HofiEnv>(key: K): HofiEnv[K] {
  return env[key];
}

/**
 * Return the full mutable in-memory Hofii environment object.
 *
 * @returns The `HofiEnv` state object.
 */
export function getHofiEnvObject(): HofiEnv {
  return env;
}

/**
 * Update a single key in the in-memory Hofii environment store.
 *
 * @param key - Environment property key.
 * @param value - New value to store.
 */
export function setHofiEnv<K extends keyof HofiEnv>(
  key: K,
  value: HofiEnv[K],
): void {
  env[key] = value;
}
