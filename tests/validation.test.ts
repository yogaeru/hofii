import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ValidationError } from "#/core/errors";
import { setHofiEnv } from "#/data/env";
import type { DiffPackagesResponse } from "#/types/core";
import { packageValidation, symlinkValidation } from "#/utils/validation";

test("symlinkValidation aggregates all issues and throws ValidationError", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "hofii-val-test-"));
  try {
    const regularTarget = path.join(tmpDir, "regular.txt");
    await fs.writeFile(regularTarget, "hello", "utf8");

    await assert.rejects(
      () =>
        symlinkValidation({
          added: [
            {
              source: path.join(tmpDir, "missing-source"),
              target: path.join(tmpDir, "target-1"),
            },
          ],
          removed: [
            {
              source: path.join(tmpDir, "s2"),
              target: path.join(tmpDir, "missing-target"),
            },
            {
              source: path.join(tmpDir, "s3"),
              target: regularTarget,
            },
          ],
        }),
      (err: unknown) => {
        assert.ok(err instanceof ValidationError);
        assert.equal(err.issues.length, 3);
        return true;
      },
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("packageValidation warns on missing packages and handles offline query warnings safely", async () => {
  setHofiEnv("packageManager", "pacman");
  setHofiEnv("flatpak", true);

  const diffPackages: DiffPackagesResponse = {
    added: {
      pacman: { items: ["git", "nonexistent-pkg"] },
      flatpak: { items: ["com.example.Missing"], scope: "user" },
      dnf: { items: ["ignored-because-host-is-pacman"] },
    },
    removed: {},
  };

  const result = await packageValidation(diffPackages, {
    hasNewFlatpakRemotes: true,
    checkers: {
      pacman: async () => ({
        available: ["git"],
        missing: ["nonexistent-pkg"],
      }),
      flatpak: async () => ({
        available: [],
        missing: [],
        warning: "network unreachable",
      }),
    },
  });

  assert.deepEqual(result.missingByManager, {
    pacman: ["nonexistent-pkg"],
  });
  assert.equal(result.warnings.length, 2);
  assert.match(result.warnings[0] ?? "", /nonexistent-pkg/);
  assert.match(result.warnings[1] ?? "", /network unreachable/);
});

test("packageValidation queries DNF packages grouped by repo", async () => {
  setHofiEnv("packageManager", "dnf");
  setHofiEnv("flatpak", false);

  const calls: Array<{ pkgs: string[]; repos?: string[] }> = [];
  const result = await packageValidation(
    {
      added: {
        dnf: {
          items: ["git", "zed", "missing-terra"],
          repos: {
            zed: ["terra"],
            "missing-terra": ["terra"],
          },
        },
      },
      removed: {},
    },
    {
      hasNewDnfRepos: true,
      checkers: {
        dnf: async (pkgs, _scope, repos) => {
          calls.push({ pkgs, repos });
          return {
            available: pkgs.filter((p) => p !== "missing-terra"),
            missing: pkgs.filter((p) => p === "missing-terra"),
          };
        },
      },
    },
  );

  assert.deepEqual(calls, [
    { pkgs: ["git"], repos: undefined },
    { pkgs: ["zed", "missing-terra"], repos: ["terra"] },
  ]);
  assert.deepEqual(result.missingByManager, { dnf: ["missing-terra"] });
  assert.match(result.warnings[0] ?? "", /new repositories in config/);
});
