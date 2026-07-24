import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "bun:test";

import { createStandaloneMcpRequestContext, runWithRequestContext } from "../request-context.js";
import { findWorkspaceRoot, resolvePathInsideContext } from "./client-wrapper.js";
import { LspInvalidPathError } from "./errors.js";

const tempDirectories: string[] = [];

afterEach(() => {
	for (const directory of tempDirectories.splice(0)) {
		rmSync(directory, { recursive: true, force: true });
	}
});

function tempRoot(prefix: string): string {
	const root = mkdtempSync(join(tmpdir(), prefix));
	tempDirectories.push(root);
	return root;
}

describe("LSP client path confinement", () => {
	it("#given a relative file inside context cwd #when resolving workspace #then marker search stays inside cwd", () => {
		const root = tempRoot("lsp-client-wrapper-root-");
		mkdirSync(join(root, ".git"), { recursive: true });
		mkdirSync(join(root, "src"), { recursive: true });
		writeFileSync(join(root, "src", "file.ts"), "export const value = 1;\n");

		const workspace = runWithRequestContext(createStandaloneMcpRequestContext({ cwd: root }), () =>
			findWorkspaceRoot("src/file.ts"),
		);

		expect(workspace).toBe(realpathSync(root));
	});

	it("#given an absolute file outside context cwd #when resolving #then rejects before workspace inference", () => {
		const root = tempRoot("lsp-client-wrapper-cwd-");
		const outside = tempRoot("lsp-client-wrapper-outside-");
		mkdirSync(join(outside, ".git"), { recursive: true });
		writeFileSync(join(outside, "file.ts"), "export const outside = true;\n");

		expect(() =>
			runWithRequestContext(createStandaloneMcpRequestContext({ cwd: root }), () =>
				findWorkspaceRoot(join(outside, "file.ts")),
			),
		).toThrow(LspInvalidPathError);
	});

	it("#given a symlink inside cwd that points outside #when resolving #then rejects the escape", () => {
		const root = tempRoot("lsp-client-wrapper-symlink-root-");
		const outside = tempRoot("lsp-client-wrapper-symlink-outside-");
		writeFileSync(join(outside, "file.ts"), "export const outside = true;\n");
		symlinkSync(outside, join(root, "linked"));

		expect(() =>
			runWithRequestContext(createStandaloneMcpRequestContext({ cwd: root }), () =>
				resolvePathInsideContext("linked/file.ts"),
			),
		).toThrow(LspInvalidPathError);
	});

	describe("sibling worktree scope", () => {
		it("#given a target inside a linked worktree of the context repo #when resolving #then accepts the family member", () => {
			const root = tempRoot("lsp-client-wrapper-family-");
			const main = join(root, "main");
			const sibling = join(root, "sibling");
			const gitdir = join(main, ".git", "worktrees", "sibling");
			mkdirSync(gitdir, { recursive: true });
			mkdirSync(join(sibling, "src"), { recursive: true });
			writeFileSync(join(gitdir, "commondir"), "../..\n");
			writeFileSync(join(sibling, ".git"), `gitdir: ${gitdir}\n`);
			writeFileSync(join(sibling, "src", "file.ts"), "export const value = 1;\n");

			const resolved = runWithRequestContext(createStandaloneMcpRequestContext({ cwd: main }), () =>
				resolvePathInsideContext(join(sibling, "src", "file.ts")),
			);

			expect(resolved).toBe(realpathSync(join(sibling, "src", "file.ts")));
		});

		it("#given a target inside a linked worktree #when resolving workspace #then roots the workspace at the worktree", () => {
			const root = tempRoot("lsp-client-wrapper-family-root-");
			const main = join(root, "main");
			const sibling = join(root, "sibling");
			const gitdir = join(main, ".git", "worktrees", "sibling");
			mkdirSync(gitdir, { recursive: true });
			mkdirSync(join(sibling, "src"), { recursive: true });
			writeFileSync(join(gitdir, "commondir"), "../..\n");
			writeFileSync(join(sibling, ".git"), `gitdir: ${gitdir}\n`);
			writeFileSync(join(sibling, "src", "file.ts"), "export const value = 1;\n");

			const workspace = runWithRequestContext(createStandaloneMcpRequestContext({ cwd: main }), () =>
				findWorkspaceRoot(join(sibling, "src", "file.ts")),
			);

			expect(workspace).toBe(realpathSync(sibling));
		});

		it("#given a target inside an unrelated repository #when resolving #then still rejects", () => {
			const root = tempRoot("lsp-client-wrapper-foreign-cwd-");
			const foreign = tempRoot("lsp-client-wrapper-foreign-repo-");
			mkdirSync(join(root, ".git"), { recursive: true });
			mkdirSync(join(foreign, ".git"), { recursive: true });
			writeFileSync(join(foreign, "file.ts"), "export const foreign = true;\n");

			expect(() =>
				runWithRequestContext(createStandaloneMcpRequestContext({ cwd: root }), () =>
					resolvePathInsideContext(join(foreign, "file.ts")),
				),
			).toThrow(LspInvalidPathError);
		});

		it("#given a context cwd outside any git repository #when resolving an outside target #then still rejects", () => {
			const root = tempRoot("lsp-client-wrapper-nogit-cwd-");
			const repo = tempRoot("lsp-client-wrapper-nogit-repo-");
			mkdirSync(join(repo, ".git"), { recursive: true });
			writeFileSync(join(repo, "file.ts"), "export const value = 1;\n");

			expect(() =>
				runWithRequestContext(createStandaloneMcpRequestContext({ cwd: root }), () =>
					resolvePathInsideContext(join(repo, "file.ts")),
				),
			).toThrow(LspInvalidPathError);
		});

		it("#given a symlink inside a sibling worktree that points outside the repo family #when resolving #then still rejects the escape", () => {
			const root = tempRoot("lsp-client-wrapper-family-escape-");
			const main = join(root, "main");
			const sibling = join(root, "sibling");
			const gitdir = join(main, ".git", "worktrees", "sibling");
			mkdirSync(gitdir, { recursive: true });
			mkdirSync(sibling, { recursive: true });
			writeFileSync(join(gitdir, "commondir"), "../..\n");
			writeFileSync(join(sibling, ".git"), `gitdir: ${gitdir}\n`);
			const outside = tempRoot("lsp-client-wrapper-family-escape-target-");
			writeFileSync(join(outside, "file.ts"), "export const outside = true;\n");
			symlinkSync(outside, join(sibling, "linked"));

			expect(() =>
				runWithRequestContext(createStandaloneMcpRequestContext({ cwd: main }), () =>
					resolvePathInsideContext(join(sibling, "linked", "file.ts")),
				),
			).toThrow(LspInvalidPathError);
		});
	});
});
