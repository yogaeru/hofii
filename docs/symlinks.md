# Symlinks

Symlinks are declared with one `[[symlinks]]` table per link:

```toml
[[symlinks]]
source = "./config/nvim"
target = "~/.config/nvim"
```

## Fields

- `source` is the repository file or directory to expose.
- `target` is the path where the symlink is created. A leading `~` expands to
  the current user's home directory.

Relative `source` paths are resolved relative to the TOML file containing the
entry. `target` paths are expanded and normalized before diffing, so the diff
shows the actual paths Hofii will use.

## Applying changes

During `switch`, Hofii compares the declared links with the symlinks recorded
in the lock file:

- New links are created (parent directories are created automatically).
- Removed links are removed when the target is still a symlink.
- Existing links pointing to the same source may be recreated.
- A conflicting target is backed up under `~/.config/hofii/backups/<timestamp>/`
  when `[general].backup` is enabled.

Hofii warns instead of deleting a target that is missing or is no longer a
symlink. Only successfully applied changes are recorded in the lock file.

## Example

```toml
[general]
backup = true

[[symlinks]]
source = "./config/fastfetch"
target = "~/.config/fastfetch"
```

Use `hofii validate <directory>` before `hofii switch <directory>` to catch
invalid TOML or paths before applying anything.
