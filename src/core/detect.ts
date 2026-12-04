/**
 * Host environment detection module.
 *
 * Reads `/etc/os-release` on Linux to identify the distribution, maps it to a
 * native package manager (`pacman` or `dnf`), detects installed AUR helpers
 * (`yay`, `paru`) and `flatpak`, and stores the results in `env`.
 */

import fs from "node:fs/promises";
import { execa } from "execa";
import { setHofiEnv } from "#/data/env";
import { getPackageManager } from "../data/os";

type AurHelper = "yay" | "paru" | null;

/**
 * Check whether an executable is available on `PATH` using `which`.
 *
 * @param command - Binary name to look up.
 * @returns `true` if the command exists, `false` otherwise.
 */
async function commandExist(command: string): Promise<boolean> {
  try {
    await execa("which", [command]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Detect installed Arch Linux AUR helpers (`yay`, `paru`).
 *
 * @returns Array of detected AUR helper names in priority order.
 */
async function getAurHelper(): Promise<AurHelper[]> {
  const helpers: AurHelper[] = [];
  if (await commandExist("yay")) {
    helpers.push("yay");
  }
  if (await commandExist("paru")) {
    helpers.push("paru");
  }
  return helpers;
}

/**
 * Read OS ID and display name from `/etc/os-release` on Linux hosts.
 *
 * @returns Object containing `id` and `name` (or `"unknown"` on non-Linux hosts).
 */
async function getOSName(): Promise<{ id?: string; name?: string }> {
  if (process.platform === "linux") {
    const release = await fs.readFile("/etc/os-release", "utf8");
    const values = Object.fromEntries(
      release
        .split("\n")
        .map((line) => line.match(/^([A-Z_]+)=(.*)$/))
        .filter((match): match is RegExpMatchArray => match !== null)
        .map(([, key, value]) => [key, (value ?? "").replace(/^"|"$/g, "")]),
    );

    return {
      id: values.ID,
      name: values.NAME,
    };
  }

  return {
    id: "unknown",
    name: "unknown",
  };
}

/**
 * Scan the host system environment and populate in-memory `HofiEnv` state.
 *
 * @returns Summary of detected OS, package manager, AUR helpers, and Flatpak support.
 */
async function runScan() {
  const { name = "", id = "" } = await getOSName();
  const packageManager = getPackageManager(id);
  const aurHelper = packageManager === "pacman" ? await getAurHelper() : null;
  const flatpak = await commandExist("flatpak");

  setHofiEnv("osName", name);
  setHofiEnv("osId", id);
  setHofiEnv("flatpak", flatpak);
  const primaryAurHelper = aurHelper?.[0] ?? null;
  if (primaryAurHelper) setHofiEnv("helperAur", primaryAurHelper);
  if (packageManager) setHofiEnv("packageManager", packageManager);

  return {
    osName: name,
    osId: id,
    packageManager,
    aurHelper,
    flatpak,
  };
}

export { commandExist, getAurHelper, getOSName, runScan };
