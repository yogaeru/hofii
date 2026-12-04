import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ConfigError } from "#/core/errors";
import {
  backupFile,
  createBackupSessionDir,
  createSymlink,
  getFileInfo,
} from "#/utils/fs";
import { expandPath, resolveConfigPath } from "#/utils/path";

test("expandPath expands ~ and ~/ only, leaving ~user untouched", () => {
  const home = os.homedir();
  assert.equal(expandPath("~"), home);
  assert.equal(expandPath("~/.config/nvim"), path.join(home, ".config/nvim"));
  assert.equal(expandPath("~foo"), path.resolve("~foo"));
});

test("resolveConfigPath supports directory, file path, and throws ConfigError when missing", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "hofii-path-test-"));
  try {
    const cfgFile = path.join(tmpDir, "config.toml");
    await fs.writeFile(cfgFile, "[general]\nbackup = true\n", "utf8");

    const fromDir = await resolveConfigPath(tmpDir);
    assert.equal(fromDir.configPath, cfgFile);
    assert.equal(fromDir.configDir, tmpDir);

    const fromFile = await resolveConfigPath(cfgFile);
    assert.equal(fromFile.configPath, cfgFile);
    assert.equal(fromFile.configDir, tmpDir);

    await assert.rejects(
      () => resolveConfigPath(path.join(tmpDir, "nonexistent")),
      ConfigError,
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("createSymlink creates missing parent directories and backupFile moves to backups/<timestamp>", async () => {
  const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "hofii-home-test-"));
  const prevHome = process.env.HOME;
  process.env.HOME = tmpHome;

  try {
    const sourceFile = path.join(tmpHome, "dotfiles", "init.lua");
    await fs.mkdir(path.dirname(sourceFile), { recursive: true });
    await fs.writeFile(sourceFile, "-- nvim\n", "utf8");

    const nestedTarget = path.join(tmpHome, ".config", "nvim", "init.lua");
    await createSymlink(sourceFile, nestedTarget);

    const info = await getFileInfo(nestedTarget);
    assert.ok(info?.isSymbolicLink());
    assert.equal(await fs.readlink(nestedTarget), sourceFile);

    // Non-existent target backup returns null
    const sessionDir = createBackupSessionDir("2026-11-30T00-00-00-000Z");
    const missingBackup = await backupFile(
      path.join(tmpHome, "does-not-exist"),
      sessionDir,
    );
    assert.equal(missingBackup, null);

    // Existing file backup moves into ~/.config/hofii/backups/<timestamp>/...
    const existingTarget = path.join(tmpHome, ".bashrc");
    await fs.writeFile(existingTarget, "export FOO=1\n", "utf8");

    const backupDest = await backupFile(existingTarget, sessionDir);
    assert.equal(
      backupDest,
      path.join(
        tmpHome,
        ".config",
        "hofii",
        "backups",
        "2026-11-30T00-00-00-000Z",
        ".bashrc",
      ),
    );
    assert.equal(await getFileInfo(existingTarget), null);
    assert.ok(backupDest);
    assert.equal(await fs.readFile(backupDest, "utf8"), "export FOO=1\n");
  } finally {
    process.env.HOME = prevHome;
    await fs.rm(tmpHome, { recursive: true, force: true });
  }
});
