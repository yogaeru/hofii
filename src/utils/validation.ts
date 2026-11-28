/**
 * Validate the configuration
 *
 */
import * as clack from "@clack/prompts";
import { getFileInfo } from "./fs";
import type { SymlinksArgument } from "#/core/symlink";

async function symlinkValidation(symlinks: SymlinksArgument) {
  const { added = [], removed = [] } = symlinks;

  for (const symlink of added) {
    const infoSource = await getFileInfo(symlink.source);
    const infoTarget = await getFileInfo(symlink.target);

    if (!infoSource) clack.log.error(`Source not found: ${symlink.source}`);
  }

  for (const symlink of removed) {
    const infoTarget = await getFileInfo(symlink.target);

    if (!infoTarget) {
      clack.log.error(`Target not found: ${symlink.target}`);
      return;
    }
    if (!infoTarget.isSymbolicLink())
      clack.log.error(`Target is not a symlink: ${symlink.target}`);
  }
}

export { symlinkValidation };
