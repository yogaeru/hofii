import assert from "node:assert/strict";
import test from "node:test";
import * as v from "valibot";
import { ConfigError, ErrorManager, ValidationError } from "#/core/errors";

test("ErrorManager.format formats ValiError, ValidationError, HofiiError, and Error", () => {
  const manager = new ErrorManager();

  const schema = v.object({
    pacman: v.object({ aur_helper: v.picklist(["yay", "paru"]) }),
  });
  const parsed = v.safeParse(schema, { pacman: { aur_helper: "invalid" } });
  assert.equal(parsed.success, false);
  const valiErr = new v.ValiError(parsed.issues);
  const valiFormatted = manager.format(valiErr);
  assert.match(valiFormatted, /pacman\.aur_helper/);

  const valErr = new ValidationError("Symlink validation failed", [
    "Source not found: /a",
    "Target not found: /b",
  ]);
  const valFormatted = manager.format(valErr);
  assert.match(valFormatted, /\[VALIDATION_ERROR\] Symlink validation failed/);
  assert.match(valFormatted, /Source not found: \/a/);
  assert.match(valFormatted, /Target not found: \/b/);

  const cfgErr = new ConfigError("Missing config");
  assert.equal(manager.format(cfgErr), "[CONFIG_ERROR] Missing config");

  const errnoErr = Object.assign(new Error("no such file"), { code: "ENOENT" });
  assert.equal(manager.format(errnoErr), "[ENOENT] no such file");
});

test("ErrorManager.handleSafe tracks warnings and clearWarnings resets them", () => {
  const manager = new ErrorManager();
  const entry = manager.handleSafe(new Error("boom"), "pkg-foo", "package");
  assert.deepEqual(entry, {
    item: "pkg-foo",
    reason: "boom",
    category: "package",
  });
  assert.equal(manager.getWarnings().length, 1);

  manager.clearWarnings();
  assert.equal(manager.getWarnings().length, 0);
});

test("ErrorManager.handleFatal sets process.exitCode = 1", () => {
  const manager = new ErrorManager();
  const prevExitCode = process.exitCode;
  try {
    process.exitCode = 0;
    manager.handleFatal(new ConfigError("bad config"));
    assert.equal(process.exitCode, 1);
  } finally {
    process.exitCode = prevExitCode;
  }
});
