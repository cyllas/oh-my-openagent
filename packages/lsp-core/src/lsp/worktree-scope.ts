import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

const GITDIR_PREFIX = "gitdir:";

export function findGitWorktreeRoot(startPath: string): string | null {
	let dir = resolve(startPath);
	if (!isDirectory(dir)) {
		dir = dirname(dir);
	}
	let previous = "";
	while (dir !== previous) {
		if (existsSync(join(dir, ".git"))) return dir;
		previous = dir;
		dir = dirname(dir);
	}
	return null;
}

export function readGitCommonDir(worktreeRoot: string): string | null {
	const marker = join(worktreeRoot, ".git");
	let stats: ReturnType<typeof statSync>;
	try {
		stats = statSync(marker);
	} catch {
		return null;
	}
	if (stats.isDirectory()) return canonicalize(marker);

	const gitdir = readGitdirPointer(marker, worktreeRoot);
	if (gitdir === null) return null;

	try {
		const relative = readFileSync(join(gitdir, "commondir"), "utf8").trim();
		if (relative.length > 0) return canonicalize(resolve(gitdir, relative));
	} catch {
		// Linked worktrees normally record commondir; without it the gitdir itself is the common dir.
	}
	return canonicalize(gitdir);
}

export function isSameGitWorktreeFamily(cwd: string, targetPath: string): boolean {
	const cwdRoot = findGitWorktreeRoot(cwd);
	if (cwdRoot === null) return false;
	const targetRoot = findGitWorktreeRoot(targetPath);
	if (targetRoot === null) return false;

	const cwdCommon = readGitCommonDir(cwdRoot);
	const targetCommon = readGitCommonDir(targetRoot);
	return cwdCommon !== null && cwdCommon === targetCommon;
}

function isDirectory(path: string): boolean {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

function readGitdirPointer(markerPath: string, worktreeRoot: string): string | null {
	let content: string;
	try {
		content = readFileSync(markerPath, "utf8");
	} catch {
		return null;
	}
	const line = content.split("\n", 1)[0]?.trim() ?? "";
	if (!line.startsWith(GITDIR_PREFIX)) return null;
	const raw = line.slice(GITDIR_PREFIX.length).trim();
	if (raw.length === 0) return null;
	return isAbsolute(raw) ? raw : resolve(worktreeRoot, raw);
}

function canonicalize(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		return resolve(path);
	}
}
