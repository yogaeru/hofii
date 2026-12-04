# General Settings

The `[general]` table controls behavior shared by the configuration.

```toml
[general]
backup = true
imports = ["home.toml", "work.toml"]
```

## `backup`

`backup` controls what happens when a desired symlink target already exists
and is not the expected symlink.

- `true` moves the existing target to `<target>.bak` before creating the
  symlink.
- `false` leaves the existing target in place and skips that symlink.

`switch` defaults this setting to `true` when applying a configuration.
Set it explicitly to `false` when existing target files must never be moved.

## `imports`

`imports` is an array of paths to additional TOML files. Paths are resolved
relative to the importing file, and imported files can import other files.

```toml
# config.toml
[general]
imports = ["home.toml", "work.toml"]
```

Imported configuration is merged into the main configuration before the
diff is calculated. Circular imports are rejected during validation.

Keep shared settings and symlinks in a common file, then use small
machine- or user-specific files for additional entries:

```toml
# home.toml
[[symlinks]]
source = "./config/nvim"
target = "~/.config/nvim"
```

An imported file follows the same schema as the main file. Unknown keys and
invalid values are rejected by validation.
