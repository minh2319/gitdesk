import { computeDiff } from '../../shared/diffEngine';
import { committedRange } from '../../shared/linePatch';
import type { LineRange } from '../../shared/protocol';
import { GitError, runGit } from './gitRunner';

/**
 * Where lines of a file, as they are in the editor now, are in a commit. `start` and `end` are
 * 1-based and inclusive, both in and out. Null when that commit has none of them.
 */
export async function linesInCommit(
  repoRoot: string,
  path: string,
  text: string,
  start: number,
  end: number,
  rev: string,
): Promise<LineRange | null> {
  const resolved = await runGit(repoRoot, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`], {
    allowExitCodes: [0, 1, 128],
  });
  if (resolved.exitCode !== 0) {
    throw new GitError('NO_COMMITS', 'This repository has no commits yet.');
  }
  const hash = String(resolved.stdout).trim();
  const committed = await runGit(repoRoot, ['show', `${hash}:${path}`], { allowExitCodes: [0, 128] });
  if (committed.exitCode !== 0) {
    return null;
  }
  const doc = computeDiff(String(committed.stdout), text, { path, whitespaceMode: 'none', editable: false });
  const range = committedRange(doc, { side: 'right', start: start - 1, end });
  return range && { path, start: range.start + 1, end: range.end, rev: hash };
}
