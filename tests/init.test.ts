import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { parse as parseToml } from "smol-toml";
import * as v from "valibot";

import { detectHardwareFromText, generateInitConfig } from "#/commands/init";
import { ConfigSchema } from "#/core/config/schema";
import { getDefaultConfigDir } from "#/utils/path";

test("detectHardwareFromText identifies CPU, hybrid GPUs, and Wi-Fi without matching Ethernet", () => {
  const lspci = `
00:02.0 VGA compatible controller: Intel Corporation Alder Lake-P GT2 [Iris Xe Graphics]
00:14.3 Network controller: Intel Corporation Alder Lake-P PCH CNVi WiFi
01:00.0 3D controller: NVIDIA Corporation GA107M [GeForce RTX 3050 Mobile]
02:00.0 Ethernet controller: Realtek Semiconductor Co., Ltd. RTL8111/8168/8411
`;
  const result = detectHardwareFromText(
    "12th Gen Intel(R) Core(TM) i7-12700H",
    lspci,
  );
  assert.deepEqual(result, {
    cpu: "intel",
    gpus: ["intel", "nvidia"],
    wifi: "intel",
  });

  const amdResult = detectHardwareFromText(
    "AMD Ryzen 7 7840U w/ Radeon 780M",
    `
03:00.0 VGA compatible controller: Advanced Micro Devices, Inc. [AMD/ATI] Phoenix1
04:00.0 Network controller: MEDIATEK Corp. MT7922 802.11ax PCI Express Wireless Network Adapter
`,
  );
  assert.deepEqual(amdResult, {
    cpu: "amd",
    gpus: ["amd"],
    wifi: "mediatek",
  });
});

test("generateInitConfig produces schema-valid TOML for Arch and Fedora profiles without duplicates", () => {
  const archToml = generateInitConfig({
    distro: "arch",
    aurHelper: "yay",
    cpu: "intel",
    gpus: ["intel", "nvidia"],
    wifi: "intel",
    flatpak: true,
  });
  const archParsed = v.parse(ConfigSchema, parseToml(archToml));
  assert.equal(archParsed.pacman?.aur_helper, "yay");
  assert.ok(archParsed.pacman?.packages?.includes("intel-ucode"));
  assert.ok(archParsed.pacman?.packages?.includes("vulkan-intel"));
  assert.ok(archParsed.pacman?.packages?.includes("nvidia-open-dkms"));
  assert.ok(archParsed.pacman?.packages?.includes("linux-firmware-intel"));
  assert.equal(
    archParsed.pacman?.packages?.filter((p) => p === "libva-utils").length,
    1,
  );
  assert.equal(archParsed.flatpak?.enable, true);

  const fedoraToml = generateInitConfig({
    distro: "fedora",
    cpu: "amd",
    gpus: ["amd", "nvidia"],
    wifi: "realtek",
    flatpak: false,
  });
  const fedoraParsed = v.parse(ConfigSchema, parseToml(fedoraToml));
  assert.ok(fedoraParsed.dnf?.packages?.includes("NetworkManager-wifi"));
  assert.ok(fedoraParsed.dnf?.packages?.includes("realtek-firmware"));
  assert.ok(fedoraParsed.dnf?.packages?.includes("microcode_ctl"));
  assert.ok(fedoraParsed.dnf?.packages?.includes("libva-nvidia-driver"));
  assert.equal(
    fedoraParsed.dnf?.packages?.filter((p) => p === "libva-utils").length,
    1,
  );
  assert.equal(typeof fedoraParsed.dnf?.rpmfusion, "object");
  assert.equal(fedoraParsed.dnf?.terra, true);
  if (typeof fedoraParsed.dnf?.rpmfusion === "object") {
    assert.deepEqual(fedoraParsed.dnf.rpmfusion.packages, [
      "mesa-va-drivers-freeworld",
      "akmod-nvidia",
      "xorg-x11-drv-nvidia-cuda",
    ]);
  }
  assert.equal(fedoraParsed.flatpak?.enable, false);
  assert.equal(fedoraParsed.defaults, undefined);
  assert.equal(archParsed.defaults, undefined);
});

test("getDefaultConfigDir points to ~/.config/hofii", () => {
  const prevHome = process.env.HOME;
  process.env.HOME = "/tmp/hofii-fake-home";
  try {
    assert.equal(
      getDefaultConfigDir(),
      path.join("/tmp/hofii-fake-home", ".config", "hofii"),
    );
  } finally {
    process.env.HOME = prevHome;
  }
});
