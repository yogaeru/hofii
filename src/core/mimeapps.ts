/**
 * XDG `mimeapps.list` `[Default Applications]` manager.
 *
 * Normalizes MIME handler entries, reads/updates only the `[Default Applications]`
 * section while preserving unmanaged keys, comments, and other sections, writes
 * atomically, and updates `hofii-lock.json` metadata.
 */

import fs from "node:fs/promises";
import path from "node:path";
import * as clack from "@clack/prompts";
import { getHofiEnv } from "#/data/env";
import { getMetadata, setMetadata } from "#/data/metadata";
import type { DiffMimeAppsResponse } from "#/types/core";
import { createBackupSessionDir, resolveBackupDestination } from "#/utils/fs";
import { getHomedir } from "#/utils/path";
import type { ConfigDefaults, ConfigMimeApps } from "./config/schema";
import { type ExecutionReport, errorManager } from "./errors";

const DEFAULT_SECTION = "Default Applications";

/** Preset mappings from friendly `[defaults]` categories to XDG MIME types. */
export const DEFAULT_MIME_MAP = {
  browser: [
    "text/html",
    "x-scheme-handler/http",
    "x-scheme-handler/https",
    "x-scheme-handler/about",
    "x-scheme-handler/unknown",
    "application/xhtml+xml",
  ],
  file_manager: ["inode/directory"],
  editor: [
    "text/plain",
    "text/markdown",
    "application/json",
    "application/xml",
    "text/csv",
  ],
  image: [
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/svg+xml",
    "image/bmp",
    "image/tiff",
  ],
  video: [
    "video/mp4",
    "video/x-matroska",
    "video/webm",
    "video/quicktime",
    "video/x-msvideo",
  ],
  audio: [
    "audio/mpeg",
    "audio/flac",
    "audio/ogg",
    "audio/wav",
    "audio/mp4",
    "audio/x-wav",
  ],
  pdf: ["application/pdf"],
  archive: [
    "application/zip",
    "application/x-tar",
    "application/gzip",
    "application/x-xz",
    "application/x-7z-compressed",
    "application/x-rar",
  ],
} as const satisfies Record<string, readonly string[]>;

/** Expand `[defaults]` preset categories and merge explicit `defaults.mimeapps` on top. */
export function resolveDefaultsMimeApps(
  defaults: ConfigDefaults | undefined,
): Record<string, string> {
  if (!defaults) return {};
  const result: Record<string, string> = {};

  for (const [category, mimes] of Object.entries(DEFAULT_MIME_MAP)) {
    const handler = defaults[category as keyof typeof DEFAULT_MIME_MAP];
    if (!handler) continue;
    const value = formatMimeValue(handler);
    for (const mime of mimes) result[mime] = value;
  }

  return { ...result, ...normalizeMimeApps(defaults.mimeapps) };
}

/** Return `$XDG_CONFIG_HOME/mimeapps.list` (fallback `~/.config/mimeapps.list`). */
export function getMimeAppsPath(): string {
  const configHome =
    process.env.XDG_CONFIG_HOME || path.join(getHomedir(), ".config");
  return path.join(configHome, "mimeapps.list");
}

/** Normalize a handler string or array into canonical semicolon-terminated form. */
export function formatMimeValue(value: string | string[]): string {
  const parts = (Array.isArray(value) ? value : value.split(";"))
    .map((item) => item.trim())
    .filter(Boolean);
  return `${[...new Set(parts)].join(";")};`;
}

/** Normalize a raw `[mimeapps]` config map to `{ [mime]: "app.desktop;" }`. */
export function normalizeMimeApps(
  mimeapps: ConfigMimeApps | Record<string, string> | undefined,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(mimeapps ?? {})) {
    const key = rawKey.trim();
    if (!key) continue;
    const normalized = formatMimeValue(rawValue);
    if (normalized !== ";") result[key] = normalized;
  }
  return result;
}

/** Parse `[Default Applications]` key/value pairs from `mimeapps.list` content. */
export function parseMimeDefaults(content: string): Record<string, string> {
  const defaults: Record<string, string> = {};
  let inDefault = false;

  for (const line of content.split(/\r?\n/)) {
    const header = line.match(/^\s*\[([^\]]+)\]\s*$/);
    if (header?.[1]) {
      inDefault = header[1].trim() === DEFAULT_SECTION;
      continue;
    }
    if (!inDefault) continue;
    const entry = line.match(/^([^#;\s=][^=]*?)=(.*)$/);
    if (entry?.[1] && entry[2] !== undefined) {
      defaults[entry[1].trim()] = formatMimeValue(entry[2]);
    }
  }
  return defaults;
}

/** Apply `added` and `removed` entries to `[Default Applications]`, preserving everything else. */
export function applyMimeAppsContent(
  content: string,
  added: Record<string, string>,
  removed: string[],
): string {
  const removedSet = new Set(removed);
  const written = new Set<string>();
  const out: string[] = [];
  let inDefault = false;
  let sawDefault = false;

  const flushRemaining = () => {
    const pending = Object.entries(added).filter(([k]) => !written.has(k));
    if (pending.length === 0) return;

    const trailingBlanks: string[] = [];
    while (out.length > 0 && out[out.length - 1] === "") {
      trailingBlanks.unshift(out.pop() as string);
    }
    for (const [k, v] of pending) {
      out.push(`${k}=${v}`);
      written.add(k);
    }
    out.push(...trailingBlanks);
  };

  const lines = content ? content.replace(/\r?\n$/, "").split(/\r?\n/) : [];
  for (const line of lines) {
    const header = line.match(/^\s*\[([^\]]+)\]\s*$/);
    if (header?.[1]) {
      if (inDefault) flushRemaining();
      inDefault = header[1].trim() === DEFAULT_SECTION;
      if (inDefault) sawDefault = true;
      out.push(line);
      continue;
    }
    if (inDefault) {
      const entry = line.match(/^([^#;\s=][^=]*?)=(.*)$/);
      if (entry?.[1]) {
        const key = entry[1].trim();
        if (removedSet.has(key)) continue;
        if (Object.hasOwn(added, key)) {
          out.push(`${key}=${added[key]}`);
          written.add(key);
          continue;
        }
      }
    }
    out.push(line);
  }

  if (inDefault) {
    flushRemaining();
  } else if (!sawDefault && Object.keys(added).length > 0) {
    if (out.length > 0 && out[out.length - 1] !== "") out.push("");
    out.push(`[${DEFAULT_SECTION}]`);
    flushRemaining();
  }

  return out.length > 0 ? `${out.join("\n")}\n` : "";
}

/** Apply `mimeapps.list` changes atomically and persist tracked entries in lock metadata. */
export async function applyMimeApps(
  diff: DiffMimeAppsResponse,
  options: { backupSessionDir?: string } = {},
): Promise<ExecutionReport<string>> {
  const addedKeys = Object.keys(diff.added);
  if (addedKeys.length === 0 && diff.removed.length === 0) {
    return { applied: [], skipped: [] };
  }

  const filePath = getMimeAppsPath();
  let existing = "";
  let fileExists = true;
  try {
    existing = await fs.readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      fileExists = false;
    } else {
      return {
        applied: [],
        skipped: [errorManager.handleSafe(error, filePath, "mimeapps")],
      };
    }
  }

  try {
    if (fileExists && (getHofiEnv("general")?.backup ?? true)) {
      const backupDir = options.backupSessionDir ?? createBackupSessionDir();
      const destination = resolveBackupDestination(filePath, backupDir);
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await fs.copyFile(filePath, destination);
      clack.log.info(`Backed up ${filePath} -> ${destination}`);
    }

    const nextContent = applyMimeAppsContent(
      existing,
      diff.added,
      diff.removed,
    );
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp`;
    await fs.writeFile(tmpPath, nextContent, "utf8");
    await fs.rename(tmpPath, filePath);

    const nextState: Record<string, string> = {
      ...(getMetadata().mimeapps ?? {}),
    };
    for (const key of diff.removed) delete nextState[key];
    Object.assign(nextState, diff.added);
    setMetadata("mimeapps", nextState);

    const applied = [...addedKeys, ...diff.removed];
    clack.log.success(
      `Updated ${filePath} (${addedKeys.length} set, ${diff.removed.length} removed)`,
    );
    return { applied, skipped: [] };
  } catch (error) {
    return {
      applied: [],
      skipped: [errorManager.handleSafe(error, filePath, "mimeapps")],
    };
  }
}
