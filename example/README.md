# Example Configs (Arch & Fedora)

Minimal, daily-driver Hofii configs split by distro (`arch/` and `fedora/`),
with modular CPU/GPU imports via `[general].imports`.

> **Note:** `example/` is gitignored in this repository. Copy either
> `example/arch/` or `example/fedora/` to your dotfiles repo (e.g.
> `~/.config/hofii/`) and adjust `config.toml` + `base.toml`.

## Layout

```text
example/
├── README.md
├── arch/
│   ├── config.toml
│   ├── base.toml        # Daily driver, Wi-Fi firmware options, Flatpak, [defaults]
│   ├── cpu/{amd,intel}.toml
│   └── gpu/{amd,intel,nvidia}.toml
└── fedora/
    ├── config.toml
    ├── base.toml        # Daily driver, [dnf.rpmfusion], Wi-Fi firmware options, Flatpak, [defaults]
    ├── cpu/{amd,intel}.toml
    └── gpu/{amd,intel,nvidia}.toml
```

## Quick Start

```bash
# Arch
hofii diff example/arch
hofii validate example/arch
hofii switch example/arch

# Fedora
hofii diff example/fedora
hofii validate example/fedora
hofii switch example/fedora
```

Hybrid GPU laptop? Keep both GPU imports in `config.toml` (e.g. `./gpu/intel.toml` and `./gpu/nvidia.toml`).

## Notes & Caveats

- **Wi-Fi firmware**: uncomment your vendor package in `base.toml` (check with `lspci -nn | grep -iE 'network|wireless'`).
- **Arch `lib32-*` packages**: require `[multilib]` enabled in `/etc/pacman.conf`.
- **Arch Mesa**: `libva-mesa-driver` and `mesa-vdpau` were merged into `mesa` (and `lib32-mesa`).
- **Intel VA-API**: `intel-media-driver` is for Broadwell (Gen 8)+; use `libva-intel-driver` for Haswell and older.
- **NVIDIA**: `nvidia-open-dkms` is for Turing (RTX 20xx / GTX 16xx)+; older GPUs need `nvidia-dkms`/legacy. On Fedora with **Secure Boot**, enroll RPM Fusion's MOK key before rebooting after `akmod-nvidia` installs.
- **Fedora RPM Fusion**: packages from RPM Fusion are placed under `[dnf.rpmfusion].packages` so Hofii passes `--enablerepo=rpmfusion-*`, keeping other enabled repos (`fedora`/`updates`) available for dependency resolution. Note: `--enablerepo` enables the repo without strictly forcing priority if another enabled repo provides the same package name.
- **Verify video decode** after reboot with `vainfo` (Intel: `LIBVA_DRIVER_NAME=iHD vainfo`, NVIDIA: `LIBVA_DRIVER_NAME=nvidia vainfo`).
- **Default apps**: `[defaults]` `.desktop` names can vary by distro/Flatpak—check `/usr/share/applications/` and `~/.local/share/applications/`.
