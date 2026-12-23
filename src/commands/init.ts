/**
 * Implementation of the `hofii init` command.
 *
 * Interactively generates a minimal, daily-driver `config.toml` under
 * `~/.config/hofii` (or a specified directory) with optional hardware
 * auto-detection for distro, CPU, GPU(s), and Wi-Fi firmware.
 */

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as clack from "@clack/prompts";
import { runScan } from "#/core/detect";
import {
  createBackupSessionDir,
  getFileInfo,
  resolveBackupDestination,
} from "#/utils/fs";
import { expandPath, getDefaultConfigDir } from "#/utils/path";
import { spawn } from "#/utils/spawn";

export type DistroProfile = "arch" | "fedora";
export type CpuVendor = "intel" | "amd";
export type GpuVendor = "intel" | "amd" | "nvidia";
export type WifiVendor =
  | "intel"
  | "mediatek"
  | "realtek"
  | "atheros"
  | "broadcom";

export interface DetectedHardware {
  cpu: CpuVendor | null;
  gpus: GpuVendor[];
  wifi: WifiVendor | null;
}

export interface InitSelection {
  distro: DistroProfile;
  aurHelper?: "paru" | "yay";
  cpu: CpuVendor | null;
  gpus: GpuVendor[];
  wifi: WifiVendor | null;
  flatpak: boolean;
}

const ARCH_BASE = [
  "git",
  "curl",
  "wget",
  "neovim",
  "btop",
  "fastfetch",
  "ripgrep",
  "fd",
  "unzip",
  "7zip",
  "networkmanager",
  "bluez",
  "bluez-utils",
  "pipewire",
  "pipewire-alsa",
  "pipewire-pulse",
  "wireplumber",
  "fwupd",
  "power-profiles-daemon",
  "noto-fonts",
  "noto-fonts-emoji",
  "ttf-liberation",
  "ffmpeg",
  "mpv",
  "wl-clipboard",
];

const FEDORA_BASE = [
  "git",
  "curl",
  "wget",
  "neovim",
  "btop",
  "fastfetch",
  "ripgrep",
  "fd-find",
  "unzip",
  "p7zip-plugins",
  "NetworkManager",
  "NetworkManager-wifi",
  "bluez",
  "pipewire",
  "pipewire-alsa",
  "pipewire-pulseaudio",
  "wireplumber",
  "fwupd",
  "power-profiles-daemon",
  "google-noto-emoji-fonts",
  "liberation-fonts",
  "mpv",
  "wl-clipboard",
];

const ARCH_CPU: Record<CpuVendor, string[]> = {
  intel: ["intel-ucode", "thermald"],
  amd: ["amd-ucode"],
};

const FEDORA_CPU: Record<CpuVendor, string[]> = {
  intel: ["microcode_ctl", "thermald"],
  amd: ["microcode_ctl"],
};

const ARCH_GPU: Record<GpuVendor, string[]> = {
  intel: [
    "mesa",
    "lib32-mesa",
    "vulkan-intel",
    "lib32-vulkan-intel",
    "intel-media-driver",
    "libva-utils",
    "intel-gpu-tools",
  ],
  amd: [
    "mesa",
    "lib32-mesa",
    "vulkan-radeon",
    "lib32-vulkan-radeon",
    "libva-utils",
  ],
  nvidia: [
    "linux-headers",
    "nvidia-open-dkms",
    "nvidia-utils",
    "lib32-nvidia-utils",
    "libva-nvidia-driver",
    "egl-wayland",
    "libva-utils",
  ],
};

const FEDORA_GPU: Record<GpuVendor, { dnf: string[]; rpmfusion: string[] }> = {
  intel: {
    dnf: ["mesa-dri-drivers", "mesa-vulkan-drivers", "libva-utils"],
    rpmfusion: ["intel-media-driver"],
  },
  amd: {
    dnf: ["mesa-dri-drivers", "mesa-vulkan-drivers", "libva-utils"],
    rpmfusion: ["mesa-va-drivers-freeworld"],
  },
  nvidia: {
    dnf: ["libva-nvidia-driver", "libva-utils"],
    rpmfusion: ["akmod-nvidia", "xorg-x11-drv-nvidia-cuda"],
  },
};

const ARCH_WIFI: Record<WifiVendor, string> = {
  intel: "linux-firmware-intel",
  mediatek: "linux-firmware-mediatek",
  realtek: "linux-firmware-realtek",
  atheros: "linux-firmware-atheros",
  broadcom: "linux-firmware-broadcom",
};

const FEDORA_WIFI: Record<WifiVendor, string> = {
  intel: "iwlwifi-mvm-firmware",
  mediatek: "mt7xxx-firmware",
  realtek: "realtek-firmware",
  atheros: "atheros-firmware",
  broadcom: "brcmfmac-firmware",
};

/** Parse CPU model and `lspci` output into normalized hardware vendors. */
export function detectHardwareFromText(
  cpuModel: string,
  lspciOutput: string,
): DetectedHardware {
  const cpu: CpuVendor | null = /intel/i.test(cpuModel)
    ? "intel"
    : /amd|ryzen|epyc|threadripper/i.test(cpuModel)
      ? "amd"
      : null;

  const gpus = new Set<GpuVendor>();
  let wifi: WifiVendor | null = null;

  for (const line of lspciOutput.split(/\r?\n/)) {
    if (
      /vga compatible controller|3d controller|display controller/i.test(line)
    ) {
      if (/\bnvidia\b/i.test(line)) gpus.add("nvidia");
      else if (/\b(amd|ati|radeon)\b/i.test(line)) gpus.add("amd");
      else if (/\bintel\b/i.test(line)) gpus.add("intel");
    } else if (!wifi && /network controller|wireless/i.test(line)) {
      if (/\bintel\b/i.test(line)) wifi = "intel";
      else if (/\bmediatek\b|\bmt7/i.test(line)) wifi = "mediatek";
      else if (/\brealtek\b|\brtl/i.test(line)) wifi = "realtek";
      else if (/\b(atheros|qualcomm)\b|\bqca|\bwcn/i.test(line))
        wifi = "atheros";
      else if (/\b(broadcom|cypress)\b|\bbcm/i.test(line)) wifi = "broadcom";
    }
  }

  return { cpu, gpus: [...gpus], wifi };
}

/** Detect CPU, GPU(s), and Wi-Fi chip on the current host (best-effort, non-fatal). */
export async function detectHardware(): Promise<DetectedHardware> {
  const cpuModel = os.cpus()[0]?.model ?? "";
  let lspciOutput = "";
  try {
    const res = await spawn({
      cmd: ["lspci"],
      reject: false,
      opt: { stdin: "ignore", stdout: "pipe", stderr: "ignore" },
    });
    lspciOutput = res.stdout ?? "";
  } catch {
    // lspci not installed — fall back to CPU-only detection
  }
  return detectHardwareFromText(cpuModel, lspciOutput);
}

function formatTomlArray(items: string[]): string {
  return `[\n${[...new Set(items)].map((item) => `  "${item}",`).join("\n")}\n]`;
}

/** Generate a minimal, valid `config.toml` string for the chosen hardware profile. */
export function generateInitConfig(selection: InitSelection): string {
  const lines = [
    "# Generated by `hofii init`",
    "",
    "[general]",
    "backup = true",
    "",
  ];

  if (selection.distro === "arch") {
    const packages = [
      ...ARCH_BASE,
      ...(selection.wifi ? [ARCH_WIFI[selection.wifi]] : []),
      ...(selection.cpu ? ARCH_CPU[selection.cpu] : []),
      ...selection.gpus.flatMap((gpu) => ARCH_GPU[gpu]),
    ];
    lines.push(
      "[pacman]",
      `aur_helper = "${selection.aurHelper ?? "paru"}"`,
      `packages = ${formatTomlArray(packages)}`,
      "",
    );
  } else {
    const dnfPackages = [
      ...FEDORA_BASE,
      ...(selection.wifi ? [FEDORA_WIFI[selection.wifi]] : []),
      ...(selection.cpu ? FEDORA_CPU[selection.cpu] : []),
      ...selection.gpus.flatMap((gpu) => FEDORA_GPU[gpu].dnf),
    ];
    const rpmfusionPackages = [
      "ffmpeg",
      ...selection.gpus.flatMap((gpu) => FEDORA_GPU[gpu].rpmfusion),
    ];
    lines.push(
      "[dnf]",
      `packages = ${formatTomlArray(dnfPackages)}`,
      "",
      "[dnf.rpmfusion]",
      `packages = ${formatTomlArray(rpmfusionPackages)}`,
      "",
    );
  }

  if (selection.flatpak) {
    lines.push(
      "[flatpak]",
      "enabled = true",
      'scope = "user"',
      "packages = []",
      "",
    );
  }

  lines.push(
    "[defaults]",
    'browser = "firefox.desktop"',
    'file_manager = "org.gnome.Nautilus.desktop"',
    'editor = "nvim.desktop"',
    'image = "org.gnome.Loupe.desktop"',
    'video = "mpv.desktop"',
    'audio = "mpv.desktop"',
    'pdf = "org.gnome.Evince.desktop"',
    'archive = "org.gnome.FileRoller.desktop"',
    "",
    "[defaults.mimeapps]",
    '# "x-scheme-handler/magnet" = "org.qbittorrent.qBittorrent.desktop"',
    "",
  );

  return lines.join("\n");
}

function exitIfCancelled<T>(value: T | symbol): T | undefined {
  if (clack.isCancel(value)) {
    clack.cancel("Init cancelled.");
    return undefined;
  }
  return value;
}

/**
 * Interactively initialize `config.toml` in `~/.config/hofii` (or `dir`).
 */
export async function initCommand(dir = getDefaultConfigDir()) {
  clack.intro("Initializing Hofii configuration");

  const expanded = expandPath(dir);
  const configPath = expanded.endsWith(".toml")
    ? expanded
    : path.join(expanded, "config.toml");

  const existing = await getFileInfo(configPath);
  if (existing) {
    const overwrite = exitIfCancelled(
      await clack.confirm({
        message: `${configPath} already exists. Overwrite (a backup will be saved)?`,
        initialValue: false,
      }),
    );
    if (!overwrite) return;
  }

  const spinner = clack.spinner();
  spinner.start("Scanning system hardware...");
  const scan = await runScan();
  const detected = await detectHardware();
  spinner.stop("Detection complete");

  const detectedDistro: DistroProfile | null =
    scan.packageManager === "pacman"
      ? "arch"
      : scan.packageManager === "dnf"
        ? "fedora"
        : null;

  clack.note(
    [
      `Target   ${configPath}`,
      `Distro   ${scan.osName || "unknown"} (${detectedDistro ?? "unsupported"})`,
      `CPU      ${detected.cpu ?? "unknown"}`,
      `GPU      ${detected.gpus.length > 0 ? detected.gpus.join(", ") : "unknown"}`,
      `Wi-Fi    ${detected.wifi ?? "not detected"}`,
    ].join("\n"),
    "Detected System",
  );

  const mode = exitIfCancelled(
    await clack.select({
      message: "How would you like to configure hardware packages?",
      options: [
        {
          value: "auto",
          label: "Auto-detect from this system",
          hint: "uses detected distro, CPU, GPU, and Wi-Fi",
        },
        {
          value: "manual",
          label: "Select manually",
          hint: "choose distro, CPU, GPU(s), and Wi-Fi yourself",
        },
      ],
    }),
  );
  if (!mode) return;

  let distro: DistroProfile | undefined =
    mode === "auto" && detectedDistro ? detectedDistro : undefined;
  if (!distro) {
    distro = exitIfCancelled(
      await clack.select<DistroProfile>({
        message: "Select target distro family",
        initialValue: detectedDistro ?? "arch",
        options: [
          { value: "arch", label: "Arch Linux (pacman / AUR)" },
          { value: "fedora", label: "Fedora (dnf / RPM Fusion)" },
        ],
      }),
    );
    if (!distro) return;
  }

  let cpu: CpuVendor | null = mode === "auto" ? detected.cpu : null;
  if (mode === "manual" || !cpu) {
    const picked = exitIfCancelled(
      await clack.select<CpuVendor | "none">({
        message: "Select CPU vendor",
        initialValue: detected.cpu ?? "amd",
        options: [
          { value: "amd", label: "AMD" },
          { value: "intel", label: "Intel" },
          { value: "none", label: "Skip CPU packages" },
        ],
      }),
    );
    if (!picked) return;
    cpu = picked === "none" ? null : picked;
  }

  let gpus: GpuVendor[] = mode === "auto" ? detected.gpus : [];
  if (mode === "manual" || gpus.length === 0) {
    const picked = exitIfCancelled(
      await clack.multiselect<GpuVendor>({
        message: "Select GPU vendor(s) (space to toggle, enter to confirm)",
        initialValues: detected.gpus.length > 0 ? detected.gpus : undefined,
        required: false,
        options: [
          { value: "amd", label: "AMD" },
          { value: "intel", label: "Intel" },
          { value: "nvidia", label: "NVIDIA (proprietary / akmod)" },
        ],
      }),
    );
    if (!picked) return;
    gpus = picked;
  }

  let wifi: WifiVendor | null = mode === "auto" ? detected.wifi : null;
  if (mode === "manual") {
    const picked = exitIfCancelled(
      await clack.select<WifiVendor | "none">({
        message: "Select Wi-Fi firmware vendor",
        initialValue: detected.wifi ?? "none",
        options: [
          { value: "none", label: "None / skip" },
          { value: "intel", label: "Intel" },
          { value: "mediatek", label: "MediaTek" },
          { value: "realtek", label: "Realtek" },
          { value: "atheros", label: "Qualcomm Atheros" },
          { value: "broadcom", label: "Broadcom / Cypress" },
        ],
      }),
    );
    if (!picked) return;
    wifi = picked === "none" ? null : picked;
  }

  let aurHelper: "paru" | "yay" | undefined;
  if (distro === "arch") {
    const detectedHelper = (scan.aurHelper?.[0] ?? "paru") as "paru" | "yay";
    if (mode === "auto") {
      aurHelper = detectedHelper;
    } else {
      aurHelper = exitIfCancelled(
        await clack.select<"paru" | "yay">({
          message: "Select AUR helper",
          initialValue: detectedHelper,
          options: [
            { value: "paru", label: "paru" },
            { value: "yay", label: "yay" },
          ],
        }),
      );
      if (!aurHelper) return;
    }
  }

  const flatpak =
    mode === "auto"
      ? true
      : exitIfCancelled(
          await clack.confirm({
            message: "Enable Flatpak (user scope)?",
            initialValue: true,
          }),
        );
  if (flatpak === undefined) return;

  clack.note(
    [
      `File     ${configPath}`,
      `Distro   ${distro}${aurHelper ? ` (${aurHelper})` : ""}`,
      `CPU      ${cpu ?? "skip"}`,
      `GPU      ${gpus.length > 0 ? gpus.join(", ") : "skip"}`,
      `Wi-Fi    ${wifi ?? "skip"}`,
      `Flatpak  ${flatpak ? "enabled (user)" : "disabled"}`,
    ].join("\n"),
    "Configuration Summary",
  );

  const confirmed = exitIfCancelled(
    await clack.confirm({
      message: `Write configuration to ${configPath}?`,
      initialValue: true,
    }),
  );
  if (!confirmed) return;

  if (existing) {
    const backupDest = resolveBackupDestination(
      configPath,
      createBackupSessionDir(),
    );
    await fs.mkdir(path.dirname(backupDest), { recursive: true });
    await fs.copyFile(configPath, backupDest);
    clack.log.info(`Backed up ${configPath} -> ${backupDest}`);
  }

  await fs.mkdir(path.dirname(configPath), { recursive: true });
  const content = generateInitConfig({
    distro,
    aurHelper,
    cpu,
    gpus,
    wifi,
    flatpak,
  });
  const tmpPath = `${configPath}.tmp`;
  await fs.writeFile(tmpPath, content, "utf8");
  await fs.rename(tmpPath, configPath);

  clack.log.success(`Created ${configPath}`);
  clack.outro("Run `hofii diff`, `hofii validate`, or `hofii switch` next!");
}
