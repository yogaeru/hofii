# Hofii

> An orchestration tool for managing dotfiles and packages declaratively on Linux.

![Hofii](https://img.shields.io/badge/hofii-dotfiles-blue)
![License](https://img.shields.io/badge/license-MIT-green)
![Node.js](https://img.shields.io/badge/runtime-Node.js-green)

---

## Overview

Hofii is a declarative dotfile manager for Linux that helps you:

- **Manage symlinks** for configuration files across your system
- **Install packages** from multiple package managers (pacman, AUR, Flatpak)
- **Detect your environment** automatically (distro, package manager, AUR helper)
- **Track state** with a lock file for reproducible configurations
<!--
## Features

| Feature | Description |
|---------|-------------|
| 🔗 **Symlink Management** | Create, update, and remove symlinks with backup support |
| 📦 **Package Management** | Install packages via pacman, AUR (yay/paru), and Flatpak |
| 🔍 **Environment Detection** | Auto-detects OS, package manager, AUR helper, Flatpak |
| 📋 **Declarative Config** | TOML-based configuration with import support |
| 🔄 **Diff & Apply** | See changes before applying with interactive confirmation |
| 💾 **State Tracking** | Lock file (`~/.config/hofii/hofii-lock.json`) tracks applied config |-->

## Installation

### Prerequisites

- [Node.js](https://nodejs.org/) (v24+)
- Linux (Arch-based distributions fully supported)

```bash
npm install -g hofii
```

<!--## Quick Start

### 1. Create a Configuration Directory

```bash
mkdir -p ~/.config/hofii
cd ~/.config/hofii
```

### 2. Create `config.toml`

```toml
# ~/.config/hofii/config.toml
[general]
backup = true         # backup existing files before symlinking

# Symlinks: source (relative to config.toml) -> target (absolute path with ~ expansion)
[[symlinks]]
source = "./config/fastfetch"
target = "~/.config/fastfetch"

[[symlinks]]
source = "./config/nvim"
target = "~/.config/nvim"

[[symlinks]]
source = "./config/zed"
target = "~/.config/zed"

# Package-manager settings and packages
[pacman]
aur_helper = "yay"    # or "paru"
packages = ["git", "neovim", "zsh", "btop", "visual-studio-code-bin"]

[flatpak]
scope = "user"
packages = ["com.spotify.Client", "org.telegram.desktop"]
```

### 3. Add Your Dotfiles

```bash
mkdir -p ~/.config/hofii/config
# Copy or link your config directories here
cp -r ~/.config/nvim ~/.config/hofii/config/
cp -r ~/.config/fastfetch ~/.config/hofii/config/
```

### 4. Scan Your System

```bash
hofii scan
# or
hofii s
```

This detects your OS, package manager, AUR helper, and Flatpak availability.

### 5. Validate Configuration

```bash
hofii validate ~/.config/hofii
# or
hofii v ~/.config/hofii
```

Validates your TOML config without applying changes.

### 6. Apply Configuration

```bash
hofii switch ~/.config/hofii
# or
hofii sw ~/.config/hofii
```

Shows a diff of what will change, asks for confirmation, then applies symlinks.-->

## Commands

| Command                | Alias | Description                                                          |
| ---------------------- | ----- | -------------------------------------------------------------------- |
| `hofii scan`           | `s`   | Detect system environment (OS, package manager, AUR helper, Flatpak) |
| `hofii validate [dir]` | `v`   | Validate configuration files and check remote package availability   |
| `hofii diff [dir]`     | `d`   | Show pending changes without applying                                |
| `hofii status`         | `st`  | Inspect live system state against the lock file                      |
| `hofii switch [dir]`   | `sw`  | Switch to new configuration (safe execution)                         |

## Documentation

See the [documentation guide](docs/README.md) for detailed usage and feature
reference:

- [Using Hofii](docs/usage.md)
- [General settings](docs/general.md)
- [Symlinks](docs/symlinks.md)
- [Packages and repositories](docs/packages.md)

## Configuration Reference

### General settings

```toml
[general]
backup = true         # Backup existing files before creating symlinks
imports = ["home.toml"]
```

### Flatpak settings

Flatpak configuration is opt-in and is applied only when Flatpak is detected.
When enabled without explicit remotes, Hofii ensures Flathub is configured on
the first setup. Remote configuration is stored in metadata after successful
application.

```toml
[flatpak]
enabled = true
scope = "user"        # or "system"
remotes = [
  "https://flathub.org/repo/flathub.flatpakrepo",
]
packages = ["com.spotify.Client", "org.telegram.desktop"]
```

### DNF settings

DNF repository settings are applied only on hosts where DNF is detected.
RPM Fusion and Terra accept either a boolean or a table with optional `enabled`
and `packages` (installed via `--repo=...`). COPR entries accept
`"owner/project"` strings or `{ repo, packages? }` objects, while custom
repositories use URL strings.

```toml
[dnf]
packages = ["git", "neovim"]
rpmfusion = true # or [dnf.rpmfusion] with optional `enabled` and `packages`
terra = false    # or [dnf.terra] with optional `enabled` and `packages`
copr = [
  "owner/project",
  { repo = "atim/lazygit", packages = ["lazygit"] },
]
remotes = [
  "https://example.com/custom.repo",
]
```

### Symlinks

```toml
[[symlinks]]
source = "./config/nvim"    # Relative to config.toml directory
target = "~/.config/nvim"   # Target path (~ expands to $HOME)
```

Existing targets are backed up under `~/.config/hofii/backups/<timestamp>/` when `general.backup = true`.

### Default Applications (`mimeapps.list`)

Configure friendly default app categories under `[defaults]` (mapped automatically
to XDG MIME types) and optionally override or add raw entries under
`[defaults.mimeapps]`, which are merged on top. Changes apply only to
`[Default Applications]` in `$XDG_CONFIG_HOME/mimeapps.list` (fallback
`~/.config/mimeapps.list`), preserving other sections, comments, and unmanaged
entries.

Supported categories: `browser`, `file_manager`, `editor`, `image`, `video`,
`audio`, `pdf`, `archive`. Each accepts a `.desktop` string or fallback array.

```toml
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
"text/html" = "zen.desktop" # overrides browser's text/html mapping
"x-scheme-handler/magnet" = "org.qbittorrent.qBittorrent.desktop"
```

### Packages

#### Pacman and AUR

```toml
[pacman]
aur_helper = "paru"  # or "yay"
packages = ["git", "neovim", "base-devel", "google-chrome"]
```

#### DNF

```toml
[dnf]
packages = ["git", "neovim"]
rpmfusion = true
terra = false
copr = ["owner/project"]
remotes = [
  "https://example.com/custom.repo",
]
```

#### Flatpak

```toml
[flatpak]
scope = "user"      # or "system"
packages = ["com.spotify.Client", "org.telegram.desktop"]
```

Package entries are declarative, but `switch` only applies packages for the
package manager detected on the current host. All Flatpak packages inherit the
`user` or `system` scope from `[flatpak]`. Arbitrary post-install hooks are
intentionally not supported.

### Imports (Modular Config)

Split your config across multiple files:

```toml
# config.toml
[general]
imports = ["home.toml", "work.toml"]

[[symlinks]]
source = "./config/shared"
target = "~/.config/shared"
```

```toml
# home.toml
[[symlinks]]
source = "./config/hyprland"
target = "~/.config/hyprland"
```

## Architecture & Execution Flow

The diagram below shows how `src/cli.ts` dispatches each command, how configurations are parsed and diffed against `hofii-lock.json`, and how `switch` applies changes using safe execution (`warn -> skip -> continue`).

```mermaid
flowchart TD
    CLI["CLI Entry Point (src/cli.ts)"] --> LoadLock["Load Lock State (~/.config/hofii/hofii-lock.json)"]
    LoadLock --> Dispatch{"Command Dispatch"}

    Dispatch -->|"scan (s)"| ScanCmd["runScan(): OS, PM, AUR Helper, Flatpak"]
    Dispatch -->|"status (st)"| StatusCmd["Compare Live Symlinks, Packages, & Remotes vs Lock State"]
    Dispatch -->|"diff (d)"| DiffCmd["loadAndParseConfig() -> diffConfig() -> Print Diff"]
    Dispatch -->|"validate (v)"| ValidateCmd["runScan() -> loadAndParseConfig() -> Strict symlinkValidation()"]
    ValidateCmd --> ValidatePkgs["Non-Fatal Remote packageValidation()"]

    Dispatch -->|"switch (sw)"| SwitchScan["runScan() -> Populate Host Environment"]
    SwitchScan --> SwitchValidate["validateCommand(): Parse, Diff, Strict Symlink & Remote Package Checks"]
    SwitchValidate --> Confirm{"User Confirms Apply?"}
    Confirm -->|No| Cancel["Abort Without Writing Lock File"]
    Confirm -->|Yes| SafeExec["Safe Execution Pipeline"]

    subgraph SafeExec ["Safe Execution (Record Only Applied Changes)"]
        Symlinks["applySymlinks(): Backup Conflicts to ~/.config/hofii/backups/{timestamp}"]
        Repos["applyRepositories(): Flatpak Remotes & DNF Repos"]
        Pkgs["installPackages(): Batch Apply with Per-Package Retry Fallback"]
        ErrMgr["ErrorManager: Warn & Skip Failed Items, Continue Remaining"]

        Symlinks --> Repos --> Pkgs
        Symlinks -.->|"on item error"| ErrMgr
        Repos -.->|"on item error"| ErrMgr
        Pkgs -.->|"on item error"| ErrMgr
    end

    SafeExec --> WriteLock["writeMetadata(): Save Applied Items to hofii-lock.json"]
    WriteLock --> Summary["Print Switch Summary (Applied vs Skipped)"]
```

## Project Structure

```
hofii/
├── src/
│   ├── cli.ts         # CLI entry point
│   ├── commands/      # CLI commands (scan, validate, diff, status, switch)
│   ├── core/
│   │   ├── config/    # Config parsing & validation (schema, parser)
│   │   ├── detect.ts  # Environment detection
│   │   ├── diff.ts    # Config diffing
│   │   ├── errors.ts  # ErrorManager and typed errors
│   │   ├── package.ts # Package orchestration
│   │   ├── repository.ts # Flatpak/DNF repository management
│   │   └── symlink.ts # Symlink operations
│   ├── data/
│   │   ├── env.ts     # Environment variables
│   │   ├── metadata.ts # Lock file management (~/.config/hofii/)
│   │   └── os.ts      # OS/Package manager detection
│   ├── pm/            # Package manager adapters (pacman, dnf, flatpak)
│   ├── types/         # TypeScript types
│   └── utils/         # Utilities (fs, path, spawn, validation)
├── tests/             # Unit tests
├── example/           # Example configurations
└── dist/              # Built output
```

## Lock File

Hofii maintains a lock file at `~/.config/hofii/hofii-lock.json` that tracks:

- Applied symlinks (source, target)
- Successfully applied package and repository state
- Configuration state

Metadata is updated per section: only successfully executed symlink, repository, and package operations are recorded, so failed or skipped items are not claimed as applied.

This enables:

- Diffing between current and desired state
- Safe removal of symlinks no longer in config
- Reproducible deployments

## Example Configuration

See the `example/` directory for a complete working configuration:

```
example/
├── config.toml          # Main config with symlinks
├── home.toml            # Additional config (imported)
└── config/
    ├── fastfetch/
    ├── btop/
    └── ...              # Example lock file
```

## License

MIT License - see [LICENSE](LICENSE) for details.

---

**Note:** Hofii is in early development. Use with caution and always review the diff before applying changes.
