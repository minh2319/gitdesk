import fs from 'node:fs/promises';
import path from 'node:path';
import type { WorktreeInfo } from '../../shared/protocol';
import { assertBranchName } from './gitBranch';
import { GitError, runGit } from './gitRunner';

/** Reads `git worktree list --porcelain`, whose first entry is always the main one */
export function parseWorktrees(raw: string, currentRoot: string): WorktreeInfo[] {
  const same = (a: string, b: string) => {
    const [x, y] = [path.resolve(a), path.resolve(b)];
    return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
  };
  return raw
    .split(/\r?\n\r?\n/)
    .filter((block) => block.startsWith('worktree '))
    .map((block, index) => {
      const fields = new Map(
        block.split(/\r?\n/).map((line): [string, string] => {
          const at = line.indexOf(' ');
          return at < 0 ? [line, ''] : [line.slice(0, at), line.slice(at + 1)];
        }),
      );
      const dir = path.normalize(fields.get('worktree') ?? '');
      return {
        path: dir,
        name: path.basename(dir),
        hash: fields.get('HEAD') ?? '',
        branch: fields.get('branch')?.replace(/^refs\/heads\//, ''),
        isMain: index === 0,
        isCurrent: same(dir, currentRoot),
        isLocked: fields.has('locked'),
        isMissing: fields.has('prunable'),
        isBare: fields.has('bare'),
      };
    });
}

export async function listWorktrees(repoRoot: string): Promise<WorktreeInfo[]> {
  const res = await runGit(repoRoot, ['worktree', 'list', '--porcelain']);
  return parseWorktrees(String(res.stdout), await fs.realpath(repoRoot).catch(() => repoRoot));
}

/** Only folders Git itself names are opened or removed */
async function findWorktree(repoRoot: string, dir: string): Promise<WorktreeInfo> {
  const found = (await listWorktrees(repoRoot)).find((w) => w.path === dir);
  if (!found) {
    throw new GitError('NO_WORKTREE', 'This worktree does not exist any more.');
  }
  return found;
}

export async function getWorktreeFolder(repoRoot: string, dir: string): Promise<string> {
  const found = await findWorktree(repoRoot, dir);
  if (found.isMissing) {
    throw new GitError('NO_WORKTREE', `The folder ${found.path} is gone. Remove the worktree from the list.`);
  }
  return found.path;
}

/** Checks a branch out into a folder of its own. With `isNew`, makes the branch from `start` first. */
export async function addWorktree(
  repoRoot: string,
  rawDir: string,
  rawBranch: string,
  { isNew, start }: { isNew: boolean; start?: string },
): Promise<string> {
  if (!rawDir.trim()) {
    throw new GitError('INVALID_FOLDER', 'Choose a folder for the worktree.');
  }
  const dir = path.resolve(repoRoot, rawDir.trim());
  const branch = await assertBranchName(repoRoot, rawBranch);
  const fromInside = path.relative(repoRoot, dir);
  if (!fromInside || (!fromInside.startsWith('..') && !path.isAbsolute(fromInside))) {
    throw new GitError('INVALID_FOLDER', 'Choose a folder outside of this repository.');
  }
  const entries = await fs.readdir(dir).catch(() => []);
  if (entries.length > 0) {
    throw new GitError('INVALID_FOLDER', `${dir} is not empty.`);
  }
  const from = start ? await assertBranchName(repoRoot, start) : 'HEAD';
  await runGit(repoRoot, [
    'worktree',
    'add',
    // A new branch does not follow the one it starts from, as with `git switch -c` in GitDesk
    ...(isNew ? ['--no-track', '-b', branch, '--', dir, from] : ['--', dir, branch]),
  ]);
  return dir;
}

export async function removeWorktree(repoRoot: string, dir: string, force: boolean): Promise<void> {
  const found = await findWorktree(repoRoot, dir);
  if (found.isMain || found.isCurrent) {
    throw new GitError('INVALID_WORKTREE', 'The worktree that is open here cannot be removed.');
  }
  if (found.isLocked) {
    throw new GitError('INVALID_WORKTREE', `${found.name} is locked. Run "git worktree unlock" first.`);
  }
  try {
    await runGit(repoRoot, ['worktree', 'remove', ...(force ? ['--force'] : []), '--', found.path]);
  } catch (err) {
    if (err instanceof GitError && /contains modified or untracked files/i.test(err.stderr)) {
      throw new GitError('WORKTREE_DIRTY', `${found.name} has changes that are not committed.`, err.stderr);
    }
    throw err;
  }
}
