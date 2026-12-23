# Hofii

> Declarative dotfiles, packages, repositories, and default apps for Linux.

![Hofii](https://img.shields.io/badge/hofii-dotfiles-blue)
![License](https://img.shields.io/badge/license-MIT-green)
![Node.js](https://img.shields.io/badge/runtime-Node.js-green)

## Overview

- **Symlinks**: link dotfiles into `$HOME` with timestamped backups.
- **Packages & repositories**: manage `pacman`/AUR, `dnf` (RPM Fusion, Terra, COPR, custom repos), and `flatpak`.
- **Default apps**: configure `mimeapps.list` via friendly `[defaults]` presets and `[defaults.mimeapps]` overrides.
- **Safe execution**: diff before applying, warn and skip on failures, and record only succeeded changes in `~/.config/hofii/hofii-lock.json`.

## Installation

Requires [Node.js](https://nodejs.org/) v24+.

```bash
npm install -g hofii
```

## Commands

All config commands default to `~/.config/hofii`.

| Command                | Alias | Description                                                          |
| ---------------------- | ----- | -------------------------------------------------------------------- |
| `hofii init [dir]`     | `i`   | Interactively create `config.toml` (auto-detect or manual hardware)  |
| `hofii scan`           | `s`   | Detect system environment (OS, package manager, AUR helper, Flatpak) |
| `hofii validate [dir]` | `v`   | Validate configuration files and check remote package availability   |
| `hofii diff [dir]`     | `d`   | Show pending changes without applying                                |
| `hofii status`         | `st`  | Inspect live system state against the lock file                      |
| `hofii switch [dir]`   | `sw`  | Apply configuration changes safely                                   |

## Configuration Example

```toml
[general]
backup = true
imports = ["home.toml"]

[[symlinks]]
source = "./config/nvim"
target = "~/.config/nvim"

[pacman]
aur_helper = "paru" # or "yay"
packages = ["git", "neovim", "base-devel"]

[dnf]
packages = ["git", "neovim"]
rpmfusion = true # or [dnf.rpmfusion] with optional `enabled` and `packages`
terra = false    # or [dnf.terra] with optional `enabled` and `packages`
copr = [
  "owner/project",
  { repo = "atim/lazygit", packages = ["lazygit"] },
]
remotes = ["https://example.com/custom.repo"]

[flatpak]
enabled = true
scope = "user" # or "system"
packages = ["com.spotify.Client", "org.telegram.desktop"]
remotes = ["https://flathub.org/repo/flathub.flatpakrepo"]

[defaults]
browser = "firefox.desktop"
file_manager = "org.gnome.Nautilus.desktop"
editor = "nvim.desktop"
image = "loupe.desktop"
video = ["mpv.desktop", "vlc.desktop"]
audio = "rhythmbox.desktop"
pdf = "org.gnome.Evince.desktop"
archive = "org.gnome.FileRoller.desktop"

[defaults.mimeapps]
"text/html" = "zen.desktop" # overrides browser preset
"x-scheme-handler/magnet" = "org.qbittorrent.qBittorrent.desktop"
```

Package entries are applied only for managers detected on the host. Arbitrary
post-install hooks are intentionally not supported.

## Documentation

- [Using Hofii](docs/usage.md)
- [General settings](docs/general.md)
- [Symlinks](docs/symlinks.md)
- [Packages and repositories](docs/packages.md)

## License

MIT License — see [LICENSE](LICENSE).

> **Note:** Hofii is in early development. Always review the diff before confirming `switch`.
