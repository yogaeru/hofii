import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import * as v from "valibot";

import { parseConfigTOML } from "#/core/config/parser";
import { ConfigSchema } from "#/core/config/schema";
import { ConfigError } from "#/core/errors";

test("parseConfigTOML lets main config override imported base config", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "hofii-cfg-test-"));
  try {
    await fs.writeFile(
      path.join(tmpDir, "base.toml"),
      `
[general]
backup = false

[pacman]
aur_helper = "yay"
packages = ["git"]
`,
      "utf8",
    );

    await fs.writeFile(
      path.join(tmpDir, "config.toml"),
      `
[general]
backup = true
imports = ["./base.toml"]

[pacman]
aur_helper = "paru"
packages = ["neovim"]
`,
      "utf8",
    );

    const parsed = await parseConfigTOML(path.join(tmpDir, "config.toml"));
    assert.equal(parsed.general?.backup, true);
    assert.equal(parsed.pacman?.aur_helper, "paru");
    assert.deepEqual(parsed.pacman?.packages, ["git", "neovim"]);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("parseConfigTOML detects circular imports", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "hofii-circ-test-"));
  try {
    await fs.writeFile(
      path.join(tmpDir, "a.toml"),
      `[general]\nimports = ["./b.toml"]\n`,
      "utf8",
    );
    await fs.writeFile(
      path.join(tmpDir, "b.toml"),
      `[general]\nimports = ["./a.toml"]\n`,
      "utf8",
    );

    await assert.rejects(
      () => parseConfigTOML(path.join(tmpDir, "a.toml")),
      ConfigError,
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("ConfigSchema accepts URL string arrays for remotes and rejects sudo on symlinks", () => {
  const valid = v.parse(ConfigSchema, {
    flatpak: {
      enabled: true,
      scope: "user",
      remotes: ["https://flathub.org/repo/flathub.flatpakrepo"],
    },
    dnf: {
      remotes: ["https://example.com/custom.repo"],
    },
    symlinks: [{ source: "./a", target: "~/.config/a" }],
  });
  assert.deepEqual(valid.flatpak?.remotes, [
    "https://flathub.org/repo/flathub.flatpakrepo",
  ]);
  assert.deepEqual(valid.dnf?.remotes, ["https://example.com/custom.repo"]);

  assert.throws(
    () =>
      v.parse(ConfigSchema, {
        symlinks: [{ source: "./a", target: "~/.config/a", sudo: true }],
      }),
    v.ValiError,
  );

  assert.throws(
    () =>
      v.parse(ConfigSchema, {
        flatpak: {
          remotes: [
            {
              name: "flathub",
              url: "https://flathub.org/repo/flathub.flatpakrepo",
            },
          ],
        },
      }),
    v.ValiError,
  );
});

test("ConfigSchema and parseConfigTOML support DNF repo packages and booleans", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "hofii-dnf-cfg-"));
  try {
    await fs.writeFile(
      path.join(tmpDir, "config.toml"),
      `
[dnf]
packages = ["git"]
terra = true

[dnf.rpmfusion]
packages = ["ffmpeg", "vlc"]

[[dnf.copr]]
repo = "atim/lazygit"
packages = ["lazygit"]

[[dnf.copr]]
repo = "owner/empty"
`,
      "utf8",
    );

    const parsed = await parseConfigTOML(path.join(tmpDir, "config.toml"));
    assert.equal(parsed.dnf?.terra, true);
    assert.deepEqual(parsed.dnf?.rpmfusion, { packages: ["ffmpeg", "vlc"] });
    assert.deepEqual(parsed.dnf?.copr, [
      { repo: "atim/lazygit", packages: ["lazygit"] },
      { repo: "owner/empty" },
    ]);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  assert.throws(
    () =>
      v.parse(ConfigSchema, {
        dnf: { rpmfusion: { package: ["ffmpeg"] } },
      }),
    v.ValiError,
  );
  assert.throws(
    () =>
      v.parse(ConfigSchema, {
        dnf: { copr: [{ repo: "not-a-copr", packages: ["pkg"] }] },
      }),
    v.ValiError,
  );
});
