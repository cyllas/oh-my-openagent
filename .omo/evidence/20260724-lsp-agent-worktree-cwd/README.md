# LSP sibling worktree confinement — RED/GREEN evidence (2026-07-24)

Change under test: `packages/lsp-core/src/lsp/client-wrapper.ts` (`resolvePathInsideContext`)
now accepts a target inside a linked git worktree that shares the context repo's common git
directory, via `packages/lsp-core/src/lsp/worktree-scope.ts`.

Refs code-yeongyu/oh-my-openagent#6304.

## Live surface (real `omo-lsp-daemon` proxy + daemon over unix socket, isolated `OMO_LSP_DAEMON_DIR`)

Setup: scratch repo with a main checkout and one linked worktree (`git worktree add`),
proxy spawned with cwd = main checkout, targets in main, sibling, and an unrelated directory.
Values in `setup.txt`.

| Call | Target | Before | After |
|---|---|---|---|
| RED / GREEN | `<sibling>/docs/example.md` | `LSP file path must be inside request cwd` (`red-sibling-response.json`) | passes confinement, resolves to normal `missing_dependency` (`.md` has no server) (`green-sibling-response.json`) |
| Control | `<main>/docs/example.md` | `missing_dependency` (`control-main-response.json`) | unchanged (`green-control-main-response.json`) |
| Security | unrelated dir outside any repo | `LSP file path must be inside request cwd` | still rejected identically (`green-outside-response.json`) |

Symlink escapes remain rejected by construction: targets are canonicalized
(`canonicalizeExistingOrNearestAncestor`) before the family check, so an escape resolves
outside the family and fails the common-dir comparison. Covered by tests.

## Test gates

- RED (before fix): `test-red.txt` — 2 behavioral failures at `client-wrapper.ts:60`
  (`accepts the family member`, `roots the workspace at the worktree`) plus missing module.
- GREEN (after fix): `test-green.txt` — 18/18 in `worktree-scope.test.ts` + `client-wrapper.test.ts`.
- `bun test packages/lsp-core`: 107 pass, 0 fail.
- `npm --prefix packages/lsp-daemon test`: 150 pass, 0 fail.
- `npm --prefix packages/lsp-tools-mcp test`: 95 pass, 0 fail.
- `bun run typecheck`: exit 0 (root, script, and all package tsconfigs).
- `git diff --check`: exit 0.

## Not run

- Root `bun test` (monorepo suite): left to CI; focused suites above cover the changed seam.
- Codex `PostToolUse` hook CLI drive: the hook calls `callDiagnosticsViaDaemon`, the exact
  client path driven live here; hook-level formatting/filtering is unchanged.
