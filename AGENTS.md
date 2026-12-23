# Agent Rules

Guidelines for working in this repository (`hofii`).

## Coding Philosophy

- Be lazy and write minimal code: keep changes small, direct, and easy to read. Avoid speculative abstractions and unnecessary churn.
- Prefer deleting dead or redundant code over adding more code.
- Reuse existing helpers and patterns (Valibot schemas, `ErrorManager`, safe execution, `deepmerge-ts`) instead of reimplementing them.
- Keep edits scoped to the task; never touch or commit unrelated modified files.

## Config & UX Design

- Design `config.toml` for end users first: prefer simple defaults and high-level presets (e.g. boolean repo flags, `[defaults]` app categories) while keeping explicit low-level options optional and cleanly merged on top (e.g. repo-scoped `packages`, `[defaults.mimeapps]`).
- Use `v.strictObject` in Valibot schemas so config typos fail fast instead of being silently ignored.
- Keep `hofii-lock.json` minimal and record only operations that succeeded.
- Preserve user-owned state outside Hofii's control (comments, other sections, and unmanaged keys in files like `mimeapps.list`).
- Respect `general.backup` (copy before in-place edits, atomic write via `.tmp` + `rename`).

## Verification (Always Run, Not Just Compile)

- Run `npm test`, `npm run lint` (Biome), and `npm run build` after changes.
- Always review the diff and actually execute every new/changed feature end-to-end—run the built CLI (`node dist/main.js ...`) against a temp `HOME` (and stub binaries on `PATH` when a host package manager like `dnf` is unavailable) rather than only checking compilation.
- Flag real-world CLI caveats clearly when following an explicit user request (e.g. `dnf --repo` restricting dependency resolution to only the named repo).

## Git Workflow

- Make small, atomic commits using Conventional Commits (`feat(scope): ...`, `test: ...`, `docs: ...`, `chore: ...`).
- Keep commits focused and ensure tests/lint/build stay green before committing.
