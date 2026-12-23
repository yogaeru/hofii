#!/usr/bin/env node

/**
 * CLI entry point for Hofii.
 *
 * Registers the `scan`, `validate`, `diff`, `status`, and `switch` commands
 * using `cac`, loads persisted lock metadata before execution, and delegates
 * any unhandled top-level errors to `errorManager.handleFatal`.
 */

import cac from "cac";
import { diffCommand } from "#/commands/diff";
import { initCommand } from "#/commands/init";
import { scanCommand } from "#/commands/scan";
import { statusCommand } from "#/commands/status";
import { switchCommand } from "#/commands/switch";
import { validateCommand } from "#/commands/validate";
import { errorManager } from "#/core/errors";
import { setDefaultMetadata } from "#/data/metadata";
import pkg from "../package.json" with { type: "json" };

const HofiiCli = cac("hofii");
HofiiCli.version(pkg.version);

HofiiCli.command("init [dir]", "Interactively create config.toml")
  .alias("i")
  .action(async (dir?: string) => {
    await initCommand(dir);
  });

HofiiCli.command("scan", "Detect system environment")
  .alias("s")
  .action(async () => {
    await scanCommand();
  });

HofiiCli.command("validate [dir]", "Validate configuration files")
  .alias("v")
  .action(async (dir?: string) => {
    await validateCommand(dir);
  });

HofiiCli.command("diff [dir]", "Show pending changes without applying")
  .alias("d")
  .action(async (dir?: string) => {
    await diffCommand(dir);
  });

HofiiCli.command("status", "Inspect system state against lock file")
  .alias("st")
  .action(async () => {
    await statusCommand();
  });

HofiiCli.command("switch [dir]", "Switch to new configuration")
  .alias("sw")
  .action(async (dir?: string) => {
    await switchCommand(dir);
  });

try {
  await setDefaultMetadata();

  if (process.argv.slice(2).length === 0) {
    HofiiCli.outputHelp();
    process.exitCode = 0;
  } else {
    HofiiCli.help().parse(process.argv, { run: false });
    await HofiiCli.runMatchedCommand();
  }
} catch (error) {
  errorManager.handleFatal(error);
}
