import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { diffConfig } from "#/core/diff";
import { errorManager } from "#/core/errors";
import { installPackages } from "#/core/package";
import { applySymlinks } from "#/core/symlink";
import { setHofiEnv } from "#/data/env";
import { getMetadata, resetMetadata } from "#/data/metadata";
import type { PackageManager } from "#/pm";

test("diffConfig tracks URL-based remotes and flatpak default Flathub", () => {
  resetMetadata();
  const diff = diffConfig({
    flatpak: { enabled: true, scope: "user", packages: ["org.gnome.gitg"] },
    dnf: {
      rpmfusion: true,
      remotes: ["https://example.com/custom.repo"],
    },
  });

  assert.deepEqual(diff.repositories.flatpak.added, [
    {
      name: "flathub",
      url: "https://flathub.org/repo/flathub.flatpakrepo",
    },
  ]);
  assert.deepEqual(diff.repositories.dnf.added, [
    { name: "rpmfusion", kind: "rpmfusion" },
    {
      name: "custom",
      url: "https://example.com/custom.repo",
      kind: "remote",
    },
  ]);
});

test("applySymlinks warns and skips missing source while applying and backing up valid target", async () => {
  const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "hofii-sym-test-"));
  const prevHome = process.env.HOME;
  process.env.HOME = tmpHome;
  resetMetadata();
  errorManager.clearWarnings();
  setHofiEnv("general", { backup: true });

  try {
    const validSource = path.join(tmpHome, "dots", "zshrc");
    await fs.mkdir(path.dirname(validSource), { recursive: true });
    await fs.writeFile(validSource, "export ZSH=1\n", "utf8");

    const validTarget = path.join(tmpHome, ".zshrc");
    await fs.writeFile(validTarget, "# old zshrc\n", "utf8");

    const missingSource = path.join(tmpHome, "dots", "missing");
    const missingTarget = path.join(tmpHome, ".missing");

    const report = await applySymlinks(
      {
        added: [
          { source: validSource, target: validTarget },
          { source: missingSource, target: missingTarget },
        ],
        removed: [],
      },
      {
        backupSessionDir: path.join(
          tmpHome,
          ".config",
          "hofii",
          "backups",
          "test-session",
        ),
      },
    );

    assert.equal(report.applied.length, 1);
    assert.equal(report.skipped.length, 1);
    assert.equal(await fs.readlink(validTarget), validSource);
    assert.deepEqual(getMetadata().symlinks, [
      { source: validSource, target: validTarget },
    ]);
  } finally {
    process.env.HOME = prevHome;
    await fs.rm(tmpHome, { recursive: true, force: true });
  }
});

test("installPackages falls back to per-package retry and only records installed packages", async () => {
  resetMetadata();
  errorManager.clearWarnings();
  setHofiEnv("packageManager", "pacman");
  setHofiEnv("flatpak", false);

  const installedCalls: string[][] = [];
  const fakePacman: PackageManager = {
    name: "FakePacman",
    async syncDatabase() {},
    async getInstalledPackages() {
      return [];
    },
    async install(packages: string[]) {
      installedCalls.push(packages);
      if (packages.includes("bad-pkg")) {
        throw new Error("target not found: bad-pkg");
      }
    },
    async remove() {},
    async checkAvailablePackages() {
      return { available: [], missing: [] };
    },
  } as unknown as PackageManager;

  const report = await installPackages(
    {
      added: {
        pacman: { items: ["git", "bad-pkg", "neovim"] },
      },
      removed: {},
    },
    { managers: { pacman: fakePacman } },
  );

  assert.deepEqual(report.applied, ["git", "neovim"]);
  assert.equal(report.skipped.length, 1);
  assert.equal(report.skipped[0]?.item, "FakePacman:bad-pkg");
  assert.deepEqual(getMetadata().packages?.pacman?.items, ["git", "neovim"]);
  assert.equal(installedCalls.length, 4); // 1 batch + 3 single retries
});
