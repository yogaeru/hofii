/**
 * Implementation of the `hofii diff` command.
 *
 * Parses the target configuration, compares it against the persisted lock state,
 * and prints pending symlink, package, and repository changes without mutating
 * the host or writing `hofii-lock.json`.
 */

import * as clack from "@clack/prompts";
import { loadAndParseConfig } from "#/core/config/parser";
import { buildDiffString, diffConfig } from "#/core/diff";
import { getDefaultConfigDir } from "#/utils/path";

/**
 * Preview differences between target config and current lock state without applying changes.
 *
 * @param dir - Path to a configuration directory or TOML file (defaults to `~/.config/hofii`).
 */
export async function diffCommand(dir = getDefaultConfigDir()) {
  clack.intro("Diffing configuration");

  const { config, configPath } = await loadAndParseConfig(dir);
  const diffResult = diffConfig(config);

  clack.log.info(`Config: ${configPath}`);
  clack.note(buildDiffString(diffResult), "Pending Changes");
  clack.outro("Diff completed (no changes applied)");
}
