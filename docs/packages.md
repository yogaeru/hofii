# Packages and Repositories

Package declarations are grouped by package manager. Hofii only applies the
section matching the package manager detected on the current host. Flatpak is
handled separately when the `flatpak` command is available.

## Pacman and AUR

```toml
[pacman]
aur_helper = "paru" # or "yay"
packages = ["git", "neovim", "base-devel"]
```

`aur_helper` must be either `paru` or `yay`. The selected helper is used for
both regular repository packages and AUR packages. On a pacman host, Hofii
synchronizes the package database before installing additions.

## DNF

```toml
[dnf]
packages = ["git", "neovim"]
rpmfusion = true # or table below
terra = false    # or table below
copr = [
  "owner/project",
  { repo = "atim/lazygit", packages = ["lazygit"] },
]
remotes = [
  "https://example.com/custom.repo",
]

# Optional: attach repo-specific packages (installed with `dnf install --enablerepo=...`)
[dnf.rpmfusion]
enable = true # optional, defaults to true
packages = ["ffmpeg"]

[dnf.terra]
packages = ["zed"]
```

DNF packages are applied only on a DNF host. DNF repository entries can enable
the built-in RPM Fusion or Terra repositories (as a boolean or table with
optional `enable` and `packages`), enable COPR projects (as `"owner/project"`
or `{ repo, packages? }` / `[[dnf.copr]]`), or add a custom repository URL.
Packages declared inside `rpmfusion`, `terra`, or `copr` are installed with
`--enablerepo=...` (keeping other enabled repositories available for
dependency resolution, though it does not strictly force priority over another
enabled repo providing the same package); packages listed under `[dnf].packages`
install normally. DNF operations use `sudo`.

## Flatpak

```toml
[flatpak]
enable = true
scope = "user" # or "system"
packages = ["org.gnome.gitg", "org.gnome.Bijiben"]
remotes = [
  "https://flathub.org/repo/flathub.flatpakrepo",
]
```

Flatpak is opt-in. When `enable = true` and no remotes are listed, Hofii
uses Flathub by default. `scope` controls whether packages and remotes are
managed for the current user or system-wide. System scope may require
privileges.

## Package behavior

Package names are trimmed and de-duplicated before application. `switch`
computes additions and removals from the lock file, then updates metadata only
for operations that succeeded.

Packages in unsupported or unavailable sections are shown in the diff but
skipped with a warning; they are not silently treated as installed. Changing
Flatpak scope causes the package diff to treat the old-scope packages as
removed and the new-scope packages as added.

## Repository behavior

Repository state is tracked separately from package state:

- Flatpak remotes are added or removed with the configured scope.
- DNF repository changes are applied only when DNF is detected.
- An enabled Flatpak section without explicit remotes defaults to Flathub.
- Failed repository operations are logged and are not represented as
  successfully applied state.

Review repository URLs and package names before confirming `switch`, because
the command executes the corresponding system package-manager operations.
