import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { buildDiffString, diffConfig } from "#/core/diff";
import { errorManager } from "#/core/errors";
import { installPackages } from "#/core/package";
import { DNF_REPO_IDS } from "#/core/repository";
import { applySymlinks } from "#/core/symlink";
import { setHofiEnv } from "#/data/env";
import { getMetadata, resetMetadata } from "#/data/metadata";
import type { PackageManager } from "#/pm";
import { DNF } from "#/pm/dnf";

test("diffConfig tracks URL-based remotes and flatpak default Flathub", () => {
  resetMetadata();
  const diff = diffConfig({
    flatpak: { enable: true, scope: "user", packages: ["org.gnome.gitg"] },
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

test("diffConfig resolves DNF repo packages, respects enable=false, and deduplicates copr", () => {
  resetMetadata();
  const diff = diffConfig({
    dnf: {
      packages: ["git", "zed"],
      rpmfusion: { enable: false, packages: ["ffmpeg"] },
      terra: { packages: ["zed", "ghostty"] },
      copr: [
        "owner/a",
        { repo: "owner/a", packages: ["tool-a"] },
        { repo: "@group/b", packages: ["tool-b"] },
      ],
    },
  });

  assert.deepEqual(diff.repositories.dnf.added, [
    { name: "terra", kind: "terra" },
    { name: "copr:owner/a", kind: "copr" },
    { name: "copr:@group/b", kind: "copr" },
  ]);
  assert.deepEqual(diff.packages.added.dnf?.items, [
    "git",
    "zed",
    "ghostty",
    "tool-a",
    "tool-b",
  ]);
  assert.deepEqual(diff.packages.added.dnf?.repos, {
    zed: [...DNF_REPO_IDS.terra],
    ghostty: [...DNF_REPO_IDS.terra],
    "tool-a": ["copr:copr.fedorainfracloud.org:owner:a"],
    "tool-b": ["copr:copr.fedorainfracloud.org:group_group:b"],
  });

  const formatted = buildDiffString(diff);
  assert.match(formatted, /\[ADDED\] \(dnf\) -> git\n/);
  assert.match(formatted, /\[ADDED\] \(dnf\) -> zed \[--enablerepo=terra\]/);
  assert.match(
    formatted,
    /\[ADDED\] \(dnf\) -> tool-b \[--enablerepo=copr:copr\.fedorainfracloud\.org:group_group:b\]/,
  );
});

test("installPackages groups DNF installs by repo and retries failures with the same repo flags", async () => {
  resetMetadata();
  errorManager.clearWarnings();
  setHofiEnv("packageManager", "dnf");
  setHofiEnv("flatpak", false);

  const calls: Array<{ pkgs: string[]; repos?: string[] }> = [];
  const fakeDnf: PackageManager = {
    name: "FakeDNF",
    async syncDatabase() {},
    async getInstalledPackages() {
      return [];
    },
    async install(
      packages: string[],
      _scope?: "user" | "system",
      repos?: string[],
    ) {
      calls.push({ pkgs: packages, repos });
      if (packages.includes("bad-rpm")) {
        throw new Error("no match for bad-rpm");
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
        dnf: {
          items: ["git", "ffmpeg", "bad-rpm", "zed"],
          repos: {
            ffmpeg: [...DNF_REPO_IDS.rpmfusion],
            "bad-rpm": [...DNF_REPO_IDS.rpmfusion],
            zed: [...DNF_REPO_IDS.terra],
          },
        },
      },
      removed: {},
    },
    { managers: { dnf: fakeDnf } },
  );

  assert.deepEqual(calls, [
    { pkgs: ["git"], repos: undefined },
    { pkgs: ["ffmpeg", "bad-rpm"], repos: [...DNF_REPO_IDS.rpmfusion] },
    { pkgs: ["ffmpeg"], repos: [...DNF_REPO_IDS.rpmfusion] },
    { pkgs: ["bad-rpm"], repos: [...DNF_REPO_IDS.rpmfusion] },
    { pkgs: ["zed"], repos: [...DNF_REPO_IDS.terra] },
  ]);
  assert.deepEqual(report.applied, ["git", "ffmpeg", "zed"]);
  assert.equal(report.skipped.length, 1);
  assert.deepEqual(getMetadata().packages?.dnf, {
    items: ["git", "ffmpeg", "zed"],
  });
});

test("DNF.install and DNF.checkAvailablePackages pass --enablerepo instead of --repo", async () => {
  const tmpBin = await fs.mkdtemp(path.join(os.tmpdir(), "hofii-dnf-bin-"));
  const logFile = path.join(tmpBin, "calls.log");
  const prevPath = process.env.PATH;

  try {
    const sudoStub = path.join(tmpBin, "sudo");
    const dnfStub = path.join(tmpBin, "dnf");
    await fs.writeFile(sudoStub, '#!/bin/sh\nexec "$@"\n', { mode: 0o755 });
    await fs.writeFile(
      dnfStub,
      `#!/bin/sh\nprintf '%s\\n' "$*" >> "${logFile}"\nif [ "$1" = "repoquery" ]; then printf 'ffmpeg\\n'; fi\n`,
      { mode: 0o755 },
    );
    process.env.PATH = `${tmpBin}:${prevPath ?? ""}`;

    await DNF.install(["ffmpeg"], undefined, [...DNF_REPO_IDS.rpmfusion]);
    const availability = await DNF.checkAvailablePackages(
      ["ffmpeg", "missing-pkg"],
      undefined,
      ["terra"],
    );

    assert.deepEqual(availability, {
      available: ["ffmpeg"],
      missing: ["missing-pkg"],
    });
    const log = await fs.readFile(logFile, "utf8");
    assert.equal(
      log,
      [
        "install -y -q --enablerepo=rpmfusion-free --enablerepo=rpmfusion-free-updates --enablerepo=rpmfusion-nonfree --enablerepo=rpmfusion-nonfree-updates ffmpeg",
        "repoquery --available --enablerepo=terra --qf %{name}\n ffmpeg missing-pkg",
        "",
      ].join("\n"),
    );
  } finally {
    process.env.PATH = prevPath;
    await fs.rm(tmpBin, { recursive: true, force: true });
  }
});
