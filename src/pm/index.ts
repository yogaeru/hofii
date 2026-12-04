/**
 * Package manager adapter registry and shared availability check types.
 */

import { DNF } from "./dnf";
import { Flatpak } from "./flatpak";
import { Pacman } from "./pacman";

/** Result returned by `checkAvailablePackages` when validating packages against remotes. */
export interface PackageAvailabilityResult {
  available: string[];
  missing: string[];
  warning?: string;
}

/** Union type of supported static package manager adapter classes. */
export type PackageManager = typeof Pacman | typeof DNF | typeof Flatpak;

/** Registry mapping config manager names to their adapter implementations. */
export const PackageManagers = {
  pacman: Pacman,
  dnf: DNF,
  flatpak: Flatpak,
};
