/**
 * Centralized error types and `ErrorManager` for Hofii.
 *
 * Provides typed error subclasses (`ConfigError`, `ValidationError`,
 * `PackageManagerError`, `SymlinkError`, `RepositoryError`) and a shared
 * `errorManager` that handles both strict fatal errors and non-fatal safe
 * execution skips (`warn -> skip -> continue`).
 */

import * as clack from "@clack/prompts";
import * as v from "valibot";

/** Record of a single item skipped during safe execution. */
export interface SkipEntry {
  item: string;
  reason: string;
  category?: string;
}

/** Uniform result returned by safe-execution runners (`applySymlinks`, `applyRepositories`, `installPackages`). */
export interface ExecutionReport<T> {
  applied: T[];
  skipped: SkipEntry[];
}

/** Optional metadata attached to a `HofiiError`. */
export interface HofiiErrorOptions {
  code?: string;
  cause?: unknown;
  context?: Record<string, unknown>;
}

/**
 * Base error class for all domain errors in Hofii.
 */
export class HofiiError extends Error {
  readonly code: string;
  readonly context?: Record<string, unknown>;

  /**
   * Create a `HofiiError`.
   *
   * @param message - Human-readable description of the error.
   * @param options - Optional error code, underlying cause, and structured context.
   */
  constructor(message: string, options: HofiiErrorOptions = {}) {
    super(
      message,
      options.cause !== undefined ? { cause: options.cause } : undefined,
    );
    this.name = new.target.name;
    this.code = options.code ?? "HOFII_ERROR";
    this.context = options.context;
  }
}

/** Error raised when reading, parsing, or resolving configuration files fails. */
export class ConfigError extends HofiiError {
  constructor(message: string, options: HofiiErrorOptions = {}) {
    super(message, { code: "CONFIG_ERROR", ...options });
  }
}

/** Error raised when strict pre-flight validation detects one or more issues. */
export class ValidationError extends HofiiError {
  readonly issues: string[];

  /**
   * Create a `ValidationError` aggregating all detected validation issues.
   *
   * @param message - Summary error message.
   * @param issues - List of individual validation failure descriptions.
   * @param options - Optional error metadata.
   */
  constructor(
    message: string,
    issues: string[] = [],
    options: HofiiErrorOptions = {},
  ) {
    super(message, { code: "VALIDATION_ERROR", ...options });
    this.issues = issues;
  }
}

/** Error raised when a package manager command fails or is unsupported. */
export class PackageManagerError extends HofiiError {
  constructor(message: string, options: HofiiErrorOptions = {}) {
    super(message, { code: "PACKAGE_MANAGER_ERROR", ...options });
  }
}

/** Error raised during symlink creation, removal, or backup. */
export class SymlinkError extends HofiiError {
  constructor(message: string, options: HofiiErrorOptions = {}) {
    super(message, { code: "SYMLINK_ERROR", ...options });
  }
}

/** Error raised when configuring Flatpak remotes or DNF repositories fails. */
export class RepositoryError extends HofiiError {
  constructor(message: string, options: HofiiErrorOptions = {}) {
    super(message, { code: "REPOSITORY_ERROR", ...options });
  }
}

/**
 * Coordinates error formatting, fatal abort handling, and safe-execution warning tracking.
 */
export class ErrorManager {
  private warnings: SkipEntry[] = [];

  /**
   * Format any thrown value (`ValiError`, `ValidationError`, `HofiiError`, `Error`, or unknown)
   * into a concise user-facing string.
   *
   * @param error - Unknown error value caught from an operation.
   * @returns Formatted error message.
   */
  format(error: unknown): string {
    if (v.isValiError(error)) {
      return error.issues
        .map((issue) => {
          const issuePath =
            issue.path
              ?.map((segment) => String(segment.key))
              .filter(Boolean)
              .join(".") || "<root>";
          return `✗ ${issue.message}\n  at: ${issuePath}`;
        })
        .join("\n\n");
    }

    if (error instanceof ValidationError) {
      if (error.issues.length === 0) return `[${error.code}] ${error.message}`;
      const details = error.issues.map((issue) => `  - ${issue}`).join("\n");
      return `[${error.code}] ${error.message}\n${details}`;
    }

    if (error instanceof HofiiError) {
      return `[${error.code}] ${error.message}`;
    }

    if (error instanceof Error) {
      const code =
        "code" in error && typeof error.code === "string" ? error.code : null;
      return code ? `[${code}] ${error.message}` : error.message;
    }

    return String(error);
  }

  /**
   * Log a fatal error via `@clack/prompts` and set `process.exitCode = 1`.
   *
   * @param error - Error that caused the command to fail.
   */
  handleFatal(error: unknown): void {
    clack.log.error(this.format(error));
    process.exitCode = 1;
  }

  /**
   * Format an error as a non-fatal warning, record the skipped item, and allow execution to continue.
   *
   * @param error - Error encountered for the item.
   * @param item - Identifier of the item being skipped.
   * @param category - Optional category label (e.g. `"symlink"`, `"package"`, `"repository"`).
   * @returns Recorded `SkipEntry`.
   */
  handleSafe(error: unknown, item: string, category?: string): SkipEntry {
    const reason = this.format(error);
    return this.recordSkip(item, reason, category);
  }

  /**
   * Log a warning and store a `SkipEntry` without requiring an `Error` instance.
   *
   * @param item - Identifier of the item being skipped.
   * @param reason - Explanation of why the item was skipped.
   * @param category - Optional category label.
   * @returns Recorded `SkipEntry`.
   */
  recordSkip(item: string, reason: string, category?: string): SkipEntry {
    const entry: SkipEntry = {
      item,
      reason,
      ...(category ? { category } : {}),
    };
    this.warnings.push(entry);
    clack.log.warn(`Skipped ${item}: ${reason}`);
    return entry;
  }

  /**
   * Return a shallow copy of all warnings recorded since the last `clearWarnings()` call.
   *
   * @returns Array of recorded `SkipEntry` items.
   */
  getWarnings(): SkipEntry[] {
    return [...this.warnings];
  }

  /**
   * Reset the accumulated warning list before starting a new execution session.
   */
  clearWarnings(): void {
    this.warnings = [];
  }
}

/** Shared singleton `ErrorManager` instance used across commands and core executors. */
export const errorManager = new ErrorManager();
