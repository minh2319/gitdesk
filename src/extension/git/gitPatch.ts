import type { PatchSource, RebaseRunResult } from '../../shared/protocol';
import { assertSafeHash, chunkPaths, GitError, LITERAL_PATHS, runGit } from './gitRunner';

const MAX_PATCH_BYTES = 200 * 1024 * 1024;
// Settings such as diff.noprefix or an external diff tool would give a patch nobody can apply
const PORTABLE = ['--binary', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/'];

async function read(repoRoot: string, args: string[]): Promise<Buffer> {
  const res = await runGit(repoRoot, args, { encoding: 'buffer', maxBuffer: MAX_PATCH_BYTES });
  return res.stdout as Buffer;
}

/** A commit as `git am` reads it, or what changed in files since the last commit */
export async function createPatch(repoRoot: string, source: PatchSource): Promise<string> {
  const parts: Buffer[] = [];
  if (source.kind === 'commit') {
    const hash = assertSafeHash(source.hash);
    const parents = String((await runGit(repoRoot, ['rev-list', '--parents', '--max-count=1', hash])).stdout);
    // format-patch leaves merges out, so those are given as what they brought into the branch
    const isMerge = parents.trim().split(' ').length > 2;
    parts.push(
      await read(
        repoRoot,
        isMerge
          ? ['diff', ...PORTABLE, `${hash}^1`, hash]
          : ['format-patch', '--stdout', '-1', ...PORTABLE, hash],
      ),
    );
  } else if (source.kind === 'range') {
    parts.push(await read(repoRoot, ['diff', ...PORTABLE, assertSafeHash(source.from), assertSafeHash(source.to)]));
  } else {
    for (const paths of chunkPaths(source.paths)) {
      parts.push(await read(repoRoot, [LITERAL_PATHS, 'diff', ...PORTABLE, 'HEAD', '--', ...paths]));
    }
  }
  const patch = Buffer.concat(parts);
  if (patch.length === 0) {
    throw new GitError('EMPTY_PATCH', 'There are no changes to make a patch of.');
  }
  const text = patch.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(patch)) {
    throw new GitError('UNSUPPORTED_ENCODING', 'These changes hold text that is not UTF-8, so a patch would damage it.');
  }
  return text;
}

/** Applies a patch to the working tree. What does not fit is left as conflicts where Git can do that. */
export async function applyPatch(repoRoot: string, patch: string): Promise<RebaseRunResult> {
  if (!/^(diff --git |--- |Index: )/m.test(patch)) {
    throw new GitError('NOT_A_PATCH', 'This is not a patch. Copy or pick the output of "git diff" or "git format-patch".');
  }
  // Copying often loses the last line break, without which Git calls the patch corrupt
  const stdin = patch.endsWith('\n') ? patch : `${patch}\n`;
  const plain = await runGit(repoRoot, ['apply', '--whitespace=nowarn', '-'], { stdin, allowExitCodes: 'any' });
  if (plain.exitCode === 0) {
    return { status: 'completed', message: 'Applied the patch' };
  }
  const merged = await runGit(repoRoot, ['apply', '--3way', '--whitespace=nowarn', '-'], {
    stdin,
    allowExitCodes: 'any',
  });
  if (merged.exitCode === 0) {
    return { status: 'completed', message: 'Applied the patch' };
  }
  const unmerged = await runGit(repoRoot, ['ls-files', '--unmerged']);
  if (/with conflicts/i.test(merged.stderr) && String(unmerged.stdout).trim()) {
    return { status: 'conflict', message: 'The patch conflicts with your files. Resolve the conflicts to finish.' };
  }
  throw new GitError(
    'PATCH_FAILED',
    'The patch does not fit these files. Nothing was changed.',
    plain.stderr.trim(),
  );
}
