# Hofii Documentation

Hofii is a declarative Linux configuration tool. A TOML configuration describes
the desired symlinks, packages, and package-manager repositories. `hofii switch`
compares that desired state with the local lock file, shows a diff, asks for
confirmation, and applies the changes that are supported by the current host.

## Guides

- [Using Hofii](./usage.md) — installation, commands, and the switch workflow
- [General settings](./general.md) — backups and imported configuration files
- [Symlinks](./symlinks.md) — mapping repository files into the home directory
- [Packages](./packages.md) — pacman/AUR, DNF, and Flatpak packages and repositories

The [example configurations](../example/README.md) demonstrate Arch and Fedora
setups with modular CPU/GPU profiles.
