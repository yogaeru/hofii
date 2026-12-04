/**
 * Shared subprocess runner wrapping `execa`.
 *
 * Standardizes stdio handling, argument-array execution, optional non-rejecting
 * inspection (`reject: false`), and contextual error wrapping.
 */

import { execa } from "execa";

type Options = "ignore" | "pipe" | "inherit";

/** Options accepted by the `spawn` subprocess helper. */
interface SpawnOptions {
  cmd: string[];
  errMsg?: string;
  reject?: boolean;
  opt?: {
    stdin?: Exclude<Options, "pipe">;
    stdout?: Options;
    stderr?: Options;
  };
}

/**
 * Execute an external command with `execa` using an argument array.
 *
 * @param options - Command array, optional error prefix, reject behavior, and stdio options.
 * @returns Captured `stdout`/`stderr` (when piped) and process `exitCode`.
 * @throws {Error} Wraps subprocess failures with `errMsg` when `reject` is `true`.
 */
export async function spawn({
  cmd,
  errMsg,
  reject = true,
  opt = {
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  },
}: SpawnOptions) {
  const [executable, ...args] = cmd;
  if (!executable) {
    throw new Error("Command cannot be empty");
  }

  try {
    const result = await execa(executable, args, {
      stdin: opt.stdin ?? "inherit",
      stdout: opt.stdout ?? "inherit",
      stderr: opt.stderr ?? "inherit",
      reject,
    });
    return {
      stdout: opt.stdout === "pipe" ? result.stdout : undefined,
      stderr: opt.stderr === "pipe" ? result.stderr : undefined,
      exitCode: result.exitCode,
    };
  } catch (error) {
    if (error instanceof Error && errMsg) {
      throw new Error(`${errMsg}: ${error.message}`, { cause: error });
    }
    throw error;
  }
}
