/**
 * Repository and remote management module.
 *
 * Applies Flatpak remotes (deriving names from remote URLs) and DNF
 * repositories (RPM Fusion, Terra, COPR, and custom `.repo` URLs) with safe
 * execution, updating `hofii-lock.json` only with repositories that succeeded.
 */

import path from "node:path";
import * as clack from "@clack/prompts";
import { getHofiEnv } from "#/data/env";
import { getMetadata, setMetadata } from "#/data/metadata";
import type {
  DiffRepositoriesResponse,
  DnfRepository,
  FlatpakRepository,
} from "#/types/core";
import { spawn } from "#/utils/spawn";
import type {
  ConfigDnf,
  ConfigFlatpak,
  DnfCoprEntry,
  DnfRepoOption,
} from "./config/schema";
import { type ExecutionReport, errorManager, type SkipEntry } from "./errors";

/** Built-in DNF repository IDs passed to `dnf --repo=...`. */
export const DNF_REPO_IDS = {
  rpmfusion: [
    "rpmfusion-free",
    "rpmfusion-free-updates",
    "rpmfusion-nonfree",
    "rpmfusion-nonfree-updates",
  ],
  terra: ["terra"],
} as const;

export function coprRepoId(copr: string): string {
  const [owner = "", project = ""] = copr.split("/");
  return `copr:copr.fedorainfracloud.org:${owner.replace(/^@/, "group_")}:${project}`;
}

export function isDnfRepoEnabled(entry: DnfRepoOption | undefined): boolean {
  return typeof entry === "boolean"
    ? entry
    : entry !== undefined && (entry.enabled ?? true);
}

export function getCoprRepo(entry: DnfCoprEntry): string {
  return typeof entry === "string" ? entry : entry.repo;
}

export function collectDnfPackages(dnf: ConfigDnf | undefined): {
  packages: string[];
  repos: Record<string, string[]>;
} {
  const packages: string[] = [...(dnf?.packages ?? [])];
  const repos: Record<string, string[]> = {};
  const add = (list: string[] | undefined, repoIds: readonly string[]) => {
    for (const raw of list ?? []) {
      const pkg = raw.trim();
      if (!pkg) continue;
      packages.push(pkg);
      repos[pkg] = [...repoIds];
    }
  };
  if (isDnfRepoEnabled(dnf?.rpmfusion) && typeof dnf?.rpmfusion === "object") {
    add(dnf.rpmfusion.packages, DNF_REPO_IDS.rpmfusion);
  }
  if (isDnfRepoEnabled(dnf?.terra) && typeof dnf?.terra === "object") {
    add(dnf.terra.packages, DNF_REPO_IDS.terra);
  }
  for (const entry of dnf?.copr ?? []) {
    if (typeof entry === "object") {
      add(entry.packages, [coprRepoId(entry.repo)]);
    }
  }
  return { packages, repos };
}

/** Default Flathub repository URL used when Flatpak is enabled without explicit remotes. */
export const DEFAULT_FLATHUB_URL =
  "https://flathub.org/repo/flathub.flatpakrepo";

/**
 * Derive a deterministic, filesystem/CLI-safe remote name from a repository URL
 * (for example `https://flathub.org/repo/flathub.flatpakrepo` -> `"flathub"`).
 *
 * @param url - Repository or `.flatpakrepo` URL.
 * @returns Sanitized remote identifier.
 */
export function deriveRemoteName(url: string): string {
  try {
    const parsed = new URL(url);
    const baseName = path.posix.basename(parsed.pathname);
    const stripped = baseName.replace(/\.(flatpakrepo|repo)$/i, "");
    const candidate = stripped && stripped !== "/" ? stripped : parsed.hostname;
    const sanitized = candidate
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return sanitized || "remote";
  } catch {
    return (
      url.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "remote"
    );
  }
}

/**
 * Return CLI scope flags for Flatpak commands (`["--user"]` or `[]` for system scope).
 *
 * @param scope - Configured Flatpak scope.
 * @returns Array of Flatpak scope flags.
 */
function flatpakScopeArgs(scope: "user" | "system" | undefined) {
  return scope === "user" ? ["--user"] : [];
}

/**
 * List currently configured Flatpak remote names on the host for a given scope.
 *
 * @param scope - Flatpak scope (`"user"` or `"system"`).
 * @returns Set of configured remote names.
 */
export async function getFlatpakRemotes(
  scope: "user" | "system" | undefined,
): Promise<Set<string>> {
  const { stdout } = await spawn({
    cmd: ["flatpak", ...flatpakScopeArgs(scope), "remotes", "--columns=name"],
    opt: { stdout: "pipe" },
  });
  return new Set(
    (stdout ?? "")
      .split(/\r?\n/)
      .map((name) => name.trim())
      .filter(Boolean),
  );
}

/**
 * Add a Flatpak remote using `flatpak remote-add --if-not-exists`.
 *
 * @param remote - Derived remote `{ name, url }` pair.
 * @param scope - Target Flatpak scope.
 */
async function applyFlatpakRemote(
  remote: FlatpakRepository,
  scope: "user" | "system" | undefined,
) {
  await spawn({
    cmd: [
      "flatpak",
      ...flatpakScopeArgs(scope),
      "remote-add",
      "--if-not-exists",
      remote.name,
      remote.url,
    ],
    errMsg: `Failed to add Flatpak remote ${remote.name}`,
  });
}

/**
 * Remove a Flatpak remote using `flatpak remote-delete`.
 *
 * @param remote - Derived remote `{ name, url }` pair.
 * @param scope - Target Flatpak scope.
 */
async function removeFlatpakRemote(
  remote: FlatpakRepository,
  scope: "user" | "system" | undefined,
) {
  await spawn({
    cmd: ["flatpak", ...flatpakScopeArgs(scope), "remote-delete", remote.name],
    errMsg: `Failed to remove Flatpak remote ${remote.name}`,
  });
}

/**
 * Apply added and removed Flatpak remotes with safe execution and update Flatpak metadata.
 *
 * @param diff - Added and removed Flatpak repositories.
 * @param config - Target Flatpak config section.
 * @returns `ExecutionReport` of applied and skipped remote URLs.
 */
async function applyFlatpak(
  diff: DiffRepositoriesResponse["flatpak"],
  config: ConfigFlatpak | undefined,
): Promise<ExecutionReport<string>> {
  const appliedList: string[] = [];
  const skipped: SkipEntry[] = [];

  if (!getHofiEnv("flatpak")) {
    return { applied: appliedList, skipped };
  }

  const previous = getMetadata().flatpak;
  const scope = config?.scope ?? previous?.scope ?? "system";
  const configuredUrls = config?.enabled
    ? config.remotes?.length
      ? [...new Set(config.remotes)]
      : [DEFAULT_FLATHUB_URL]
    : [];
  const configured = configuredUrls.map((url) => ({
    name: deriveRemoteName(url),
    url,
  }));

  let installed: Set<string>;
  try {
    installed = await getFlatpakRemotes(scope);
  } catch (error) {
    skipped.push(
      errorManager.handleSafe(error, "flatpak remotes", "repository"),
    );
    return { applied: appliedList, skipped };
  }

  const stateRemotes = [...(previous?.remotes ?? [])];

  for (const remote of configured) {
    if (installed.has(remote.name)) {
      if (!stateRemotes.includes(remote.url)) {
        stateRemotes.push(remote.url);
      }
      continue;
    }
    if (!diff.added.some((item) => item.url === remote.url)) continue;
    try {
      await applyFlatpakRemote(remote, scope);
      stateRemotes.push(remote.url);
      appliedList.push(remote.url);
      clack.log.success(`Added Flatpak remote ${remote.name}`);
    } catch (error) {
      skipped.push(
        errorManager.handleSafe(error, `flatpak:${remote.name}`, "repository"),
      );
    }
  }

  for (const remote of diff.removed) {
    try {
      await removeFlatpakRemote(remote, previous?.scope ?? scope);
      const index = stateRemotes.indexOf(remote.url);
      if (index >= 0) stateRemotes.splice(index, 1);
      appliedList.push(remote.url);
      clack.log.success(`Removed Flatpak remote ${remote.name}`);
    } catch (error) {
      skipped.push(
        errorManager.handleSafe(error, `flatpak:${remote.name}`, "repository"),
      );
    }
  }

  if (stateRemotes.length > 0 || (previous?.remotes?.length ?? 0) > 0) {
    setMetadata("flatpak", {
      ...(config ?? {}),
      enabled: Boolean(config?.enabled) || stateRemotes.length > 0,
      scope,
      remotes: stateRemotes,
    });
  }

  return { applied: appliedList, skipped };
}

/**
 * Query the current Fedora release version number via `rpm -E %fedora`.
 *
 * @returns Numeric Fedora release string (e.g. `"41"`).
 * @throws {Error} When the Fedora release cannot be determined.
 */
async function rpmRelease() {
  const { stdout } = await spawn({
    cmd: ["rpm", "-E", "%fedora"],
    opt: { stdout: "pipe" },
  });
  const release = (stdout ?? "").trim();
  if (!/^\d+$/.test(release)) {
    throw new Error("Unable to determine Fedora release");
  }
  return release;
}

/**
 * Enable a single DNF repository (`rpmfusion`, `terra`, `copr`, or custom `.repo` URL).
 *
 * @param repo - Typed DNF repository descriptor.
 */
async function applyDnfRepo(repo: DnfRepository) {
  if (repo.kind === "rpmfusion") {
    const release = await rpmRelease();
    await spawn({
      cmd: [
        "sudo",
        "dnf",
        "install",
        "-y",
        `https://mirrors.rpmfusion.org/free/fedora/rpmfusion-free-release-${release}.noarch.rpm`,
        `https://mirrors.rpmfusion.org/nonfree/fedora/rpmfusion-nonfree-release-${release}.noarch.rpm`,
      ],
      errMsg: "Failed to enable RPM Fusion",
    });
    return;
  }
  if (repo.kind === "terra") {
    const release = await rpmRelease();
    await spawn({
      cmd: [
        "sudo",
        "dnf",
        "install",
        "-y",
        `https://github.com/terrapkg/terra/releases/download/10/terra-release-${release}.noarch.rpm`,
      ],
      errMsg: "Failed to enable Terra",
    });
    return;
  }
  if (repo.kind === "copr") {
    const copr = repo.name.slice("copr:".length);
    if (!/^[^/ \t\n]+\/[^/ \t\n]+$/.test(copr)) {
      throw new Error(`Invalid COPR repository: ${copr}`);
    }
    await spawn({
      cmd: ["sudo", "dnf", "copr", "enable", "-y", copr],
      errMsg: `Failed to enable COPR ${copr}`,
    });
    return;
  }
  if (!repo.url) {
    throw new Error(`DNF remote ${repo.name} requires a URL`);
  }
  await spawn({
    cmd: ["sudo", "dnf", "config-manager", "--add-repo", repo.url],
    errMsg: `Failed to enable DNF repository ${repo.name}`,
  });
}

/**
 * Apply DNF repository additions with safe execution and persist applied entries in metadata.
 *
 * @param diff - Added and removed DNF repository entries.
 * @param config - Target DNF config section.
 * @returns `ExecutionReport` of applied and skipped DNF repository names/URLs.
 */
async function applyDnf(
  diff: DiffRepositoriesResponse["dnf"],
  config: ConfigDnf | undefined,
): Promise<ExecutionReport<string>> {
  const appliedList: string[] = [];
  const skipped: SkipEntry[] = [];

  if (!config || getHofiEnv("packageManager") !== "dnf") {
    return { applied: appliedList, skipped };
  }

  const previous = getMetadata().dnf;
  const applied = new Map<string, DnfRepository>();
  if (previous?.rpmfusion) {
    applied.set("rpmfusion", { name: "rpmfusion", kind: "rpmfusion" });
  }
  if (previous?.terra) {
    applied.set("terra", { name: "terra", kind: "terra" });
  }
  for (const copr of previous?.copr ?? []) {
    applied.set(`copr:${copr}`, {
      name: `copr:${copr}`,
      kind: "copr",
    });
  }
  for (const url of previous?.remotes ?? []) {
    const name = deriveRemoteName(url);
    applied.set(`remote:${url}`, { name, url, kind: "remote" });
  }

  for (const repo of diff.added) {
    const key =
      repo.kind === "remote" && repo.url ? `remote:${repo.url}` : repo.name;
    try {
      await applyDnfRepo(repo);
      applied.set(key, repo);
      appliedList.push(repo.url ?? repo.name);
      clack.log.success(`Enabled DNF repository ${repo.name}`);
    } catch (error) {
      skipped.push(
        errorManager.handleSafe(error, `dnf:${repo.name}`, "repository"),
      );
    }
  }

  for (const repo of diff.removed) {
    const key =
      repo.kind === "remote" && repo.url ? `remote:${repo.url}` : repo.name;
    applied.delete(key);
  }

  const next = {
    rpmfusion: applied.has("rpmfusion"),
    terra: applied.has("terra"),
    copr: [...applied.values()]
      .filter((repo) => repo.kind === "copr")
      .map((repo) => repo.name.slice("copr:".length)),
    remotes: [...applied.values()]
      .filter(
        (repo): repo is DnfRepository & { kind: "remote"; url: string } =>
          repo.kind === "remote" && Boolean(repo.url),
      )
      .map((repo) => repo.url),
  };
  setMetadata("dnf", next);

  return { applied: appliedList, skipped };
}

/**
 * Apply configured Flatpak remotes and DNF repositories on hosts where those
 * managers are available, skipping unavailable or failing entries safely.
 *
 * @param repositories - Diff of Flatpak and DNF repositories to apply/remove.
 * @param config - Target Flatpak and DNF configuration sections.
 * @returns Combined `ExecutionReport` across Flatpak and DNF repositories.
 */
export async function applyRepositories(
  repositories: DiffRepositoriesResponse,
  config: { flatpak?: ConfigFlatpak; dnf?: ConfigDnf },
): Promise<ExecutionReport<string>> {
  const applied: string[] = [];
  const skipped: SkipEntry[] = [];

  if (
    repositories.flatpak.added.length > 0 ||
    repositories.flatpak.removed.length > 0
  ) {
    if (!getHofiEnv("flatpak")) {
      skipped.push(
        errorManager.recordSkip(
          "flatpak repositories",
          "Flatpak is not available on this host",
          "repository",
        ),
      );
    } else {
      const res = await applyFlatpak(repositories.flatpak, config.flatpak);
      applied.push(...res.applied);
      skipped.push(...res.skipped);
    }
  }

  if (
    repositories.dnf.added.length > 0 ||
    repositories.dnf.removed.length > 0
  ) {
    if (getHofiEnv("packageManager") !== "dnf") {
      skipped.push(
        errorManager.recordSkip(
          "dnf repositories",
          "DNF is not available on this host",
          "repository",
        ),
      );
    } else {
      const res = await applyDnf(repositories.dnf, config.dnf);
      applied.push(...res.applied);
      skipped.push(...res.skipped);
    }
  }

  return { applied, skipped };
}
