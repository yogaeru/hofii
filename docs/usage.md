# Using Hofii

## Requirements

- Node.js 20 or newer
- Linux
- A supported package manager when managing packages:
  - Arch-family distributions: `pacman`, optionally with `yay` or `paru`
  - Fedora-family distributions: `dnf`
  - Flatpak is optional and is detected independently

## Install

For the published package:

```bash
npm install -g hofii
```

For a checkout of this repository:

```bash
npm ci
npm run build
```

The built executable is `dist/main.js`. During development, `npm run dev`
executes the TypeScript entry point directly.

## Commands

### Scan the host

```bash
hofii scan
# alias:
hofii s
```

`scan` reports the detected distribution, package manager, available AUR
helper, and Flatpak availability. It does not install or remove anything.

### Validate a configuration

```bash
hofii validate ~/.config/hofii
# alias:
hofii v ~/.config/hofii
```

The argument may be a configuration directory containing `config.toml` or a
specific TOML file. Validation parses TOML, validates its schema, resolves
imports, and expands paths; it does not apply changes.

### Apply a configuration

```bash
hofii switch ~/.config/hofii
# alias:
hofii sw ~/.config/hofii
```

`switch`:

1. Detects the current host.
2. Loads and validates `config.toml` and its imports.
3. Compares the desired state with `~/.config/hofii/hofii-lock.json`.
4. Displays changes to symlinks, packages, and repositories.
5. Requests confirmation.
6. Applies symlink, repository, and package changes.
7. Records successful changes in the lock file.

Review the diff carefully. Applying a configuration can create symlinks, move
conflicting files to `~/.config/hofii/backups/<timestamp>/`, and install or remove packages.

## Configuration layout

A typical configuration directory looks like this:

```text
~/.config/hofii/
├── config.toml
├── home.toml
└── config/
    └── nvim/
```

Sources in `[[symlinks]]` are resolved relative to the file that declares
them. Imported files can therefore contribute their own relative sources.

## State

Hofii stores applied state in:

```text
~/.config/hofii/hofii-lock.json
```

State is updated per feature, so a failed or skipped package, repository, or
symlink operation is not recorded as successfully applied.
