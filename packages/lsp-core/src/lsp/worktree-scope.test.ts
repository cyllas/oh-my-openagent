import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "bun:test";

import { findGitWorktreeRoot, isSameGitWorktreeFamily, readGitCommonDir } from "./worktree-scope.js";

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

function makeMainCheckout(path: string): string {
	mkdirSync(join(path, ".git"), { recursive: true });
	return path;
}

function makeLinkedWorktree(mainRoot: string, worktreePath: string, name: string): string {
	const gitdir = join(mainRoot, ".git", "worktrees", name);
	mkdirSync(gitdir, { recursive: true });
	mkdirSync(worktreePath, { recursive: true });
	writeFileSync(join(gitdir, "commondir"), "../..\n");
	writeFileSync(join(worktreePath, ".git"), `gitdir: ${gitdir}\n`);
	return worktreePath;
}

describe("findGitWorktreeRoot", () => {
	it("#given a nested path inside a main checkout #when searching #then returns the checkout root", () => {
		const root = tempRoot("lsp-wt-scope-main-");
		makeMainCheckout(root);
		mkdirSync(join(root, "src", "deep"), { recursive: true });

		expect(findGitWorktreeRoot(join(root, "src", "deep", "file.ts"))).toBe(root);
	});

	it("#given a nested path inside a linked worktree #when searching #then returns the worktree root", () => {
		const root = tempRoot("lsp-wt-scope-linked-");
		const main = makeMainCheckout(join(root, "main"));
		const sibling = makeLinkedWorktree(main, join(root, "sibling"), "sibling");
		mkdirSync(join(sibling, "docs"), { recursive: true });

		expect(findGitWorktreeRoot(join(sibling, "docs", "example.md"))).toBe(sibling);
	});

	it("#given a path outside any git repository #when searching #then returns null", () => {
		const root = tempRoot("lsp-wt-scope-plain-");
		mkdirSync(join(root, "src"), { recursive: true });

		expect(findGitWorktreeRoot(join(root, "src", "file.ts"))).toBeNull();
	});
});

describe("readGitCommonDir", () => {
	it("#given a main checkout #when reading common dir #then returns the .git directory itself", () => {
		const root = tempRoot("lsp-wt-scope-common-main-");
		makeMainCheckout(root);

		expect(readGitCommonDir(root)).toBe(realpathSync(join(root, ".git")));
	});

	it("#given a linked worktree #when reading common dir #then follows gitdir and commondir back to the main .git", () => {
		const root = tempRoot("lsp-wt-scope-common-linked-");
		const main = makeMainCheckout(join(root, "main"));
		const sibling = makeLinkedWorktree(main, join(root, "sibling"), "sibling");

		expect(readGitCommonDir(sibling)).toBe(realpathSync(join(main, ".git")));
	});

	it("#given a linked worktree without a commondir file #when reading #then falls back to the gitdir itself", () => {
		const root = tempRoot("lsp-wt-scope-common-no-commondir-");
		const main = makeMainCheckout(join(root, "main"));
		const gitdir = join(main, ".git", "worktrees", "detached");
		mkdirSync(gitdir, { recursive: true });
		const worktree = join(root, "detached");
		mkdirSync(worktree, { recursive: true });
		writeFileSync(join(worktree, ".git"), `gitdir: ${gitdir}\n`);

		expect(readGitCommonDir(worktree)).toBe(realpathSync(gitdir));
	});

	it("#given a .git file with a relative gitdir #when reading #then resolves it against the worktree root", () => {
		const root = tempRoot("lsp-wt-scope-relative-gitdir-");
		const main = makeMainCheckout(join(root, "main"));
		const gitdir = join(main, ".git", "worktrees", "sibling");
		mkdirSync(gitdir, { recursive: true });
		writeFileSync(join(gitdir, "commondir"), "../..\n");
		const sibling = join(root, "sibling");
		mkdirSync(sibling, { recursive: true });
		writeFileSync(join(sibling, ".git"), "gitdir: ../main/.git/worktrees/sibling\n");

		expect(readGitCommonDir(sibling)).toBe(realpathSync(join(main, ".git")));
	});
});

describe("isSameGitWorktreeFamily", () => {
	it("#given a main checkout cwd and a target inside its linked worktree #when compared #then shares the family", () => {
		const root = tempRoot("lsp-wt-scope-family-");
		const main = makeMainCheckout(join(root, "main"));
		const sibling = makeLinkedWorktree(main, join(root, "sibling"), "sibling");
		mkdirSync(join(sibling, "docs"), { recursive: true });

		expect(isSameGitWorktreeFamily(realpathSync(main), join(sibling, "docs", "example.md"))).toBe(true);
	});

	it("#given two unrelated repositories #when compared #then does not share the family", () => {
		const root = tempRoot("lsp-wt-scope-unrelated-");
		const first = makeMainCheckout(join(root, "first"));
		const second = makeMainCheckout(join(root, "second"));
		mkdirSync(join(second, "docs"), { recursive: true });

		expect(isSameGitWorktreeFamily(realpathSync(first), join(second, "docs", "example.md"))).toBe(false);
	});

	it("#given a cwd outside any git repository #when compared #then does not share the family", () => {
		const root = tempRoot("lsp-wt-scope-nogit-");
		const repo = makeMainCheckout(join(root, "repo"));
		const plain = join(root, "plain");
		mkdirSync(plain, { recursive: true });

		expect(isSameGitWorktreeFamily(realpathSync(plain), join(repo, "example.md"))).toBe(false);
	});
});
