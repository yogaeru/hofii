/**
 * Linux distribution to native package manager mapping.
 *
 * Maps `/etc/os-release` `ID` values to supported native package managers
 * (`pacman` or `dnf`).
 */

/** Known distribution IDs grouped by their native package manager. */
export const OS_LIST: Record<string, string[]> = {
  pacman: [
    "arch",
    "endeavouros",
    "manjaro",
    "garuda",
    "cachyos",
    "arcolinux",
    "rebornos",
    "blendos",
    "steamos",
    "chimeraos",
  ],

  dnf: ["fedora", "nobara", "bazzite", "ultramarine"],
};

/**
 * Resolve the native package manager name for a Linux distribution `ID`.
 *
 * @param os - Distribution `ID` from `/etc/os-release` (e.g. `"arch"`, `"fedora"`).
 * @returns Package manager name (`"pacman"` or `"dnf"`), or `null` if unsupported.
 */
export const getPackageManager = (os: string): string | null => {
  for (const [key, value] of Object.entries(OS_LIST)) {
    if (value.includes(os)) {
      return key;
    }
  }
  return null;
};
