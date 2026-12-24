import type { TagListItem, TagRemotes } from '../../shared/protocol';
import { GitError, runGit } from './gitRunner';

const HASH_RE = /^[0-9a-f]{40,64}$/;

async function assertTagName(repoRoot: string, rawName: string): Promise<string> {
  const name = rawName.trim();
  const res = await runGit(repoRoot, ['check-ref-format', `refs/tags/${name}`], {
    allowExitCodes: [0, 1],
  });
  if (!name || name.startsWith('-') || res.exitCode !== 0) {
    throw new GitError('INVALID_TAG_NAME', `Invalid tag name: ${rawName}`);
  }
  return name;
}

/** Tags on commits, newest first */
export async function listTags(repoRoot: string): Promise<TagListItem[]> {
  const res = await runGit(repoRoot, [
    'for-each-ref',
    '--sort=-version:refname',
    '--sort=-creatordate',
    '--format=%(refname)%00%(objecttype)%00%(objectname)%00%(*objecttype)%00%(*objectname)%00%(creatordate:relative)%00%(contents:subject)',
    'refs/tags',
  ]);
  const tags: TagListItem[] = [];
  for (const line of String(res.stdout).split('\n').filter(Boolean)) {
    const [ref, type, hash, taggedType, taggedHash, date, subject] = line.split('\0');
    const onCommit = type === 'commit' ? hash : taggedType === 'commit' ? taggedHash : null;
    if (onCommit) {
      tags.push({ name: ref.slice('refs/tags/'.length), hash: onCommit, date, subject });
    }
  }
  return tags;
}

/** Puts a tag on a commit: with a message one that records who made it and when, else a plain name */
export async function createTag(
  repoRoot: string,
  rawName: string,
  hash: string,
  message = '',
): Promise<void> {
  const name = await assertTagName(repoRoot, rawName);
  if (!HASH_RE.test(hash)) {
    throw new GitError('INVALID_HASH', `Invalid commit hash: ${hash}`);
  }
  const text = message.trim();
  // Someone who signs all tags would otherwise be asked for a message in an editor that never shows
  const args = text ? ['--annotate', '--cleanup=whitespace', '--file=-'] : ['--no-sign'];
  try {
    await runGit(repoRoot, ['tag', ...args, name, hash], text ? { stdin: text } : {});
  } catch (err) {
    if (err instanceof GitError && /already exists/i.test(err.stderr)) {
      throw new GitError('TAG_EXISTS', `There is already a tag named ${name}.`, err.stderr);
    }
    throw err;
  }
}

/** Deletes the tag here. A remote that has it keeps it. */
export async function deleteTag(repoRoot: string, rawName: string): Promise<void> {
  await runGit(repoRoot, ['tag', '--delete', await assertTagName(repoRoot, rawName)]);
}

/** Where a tag can be pushed, and which remote to suggest: the one this branch pushes to */
export async function getTagRemotes(repoRoot: string): Promise<TagRemotes> {
  const line = async (args: string[]) => {
    const res = await runGit(repoRoot, args, { allowExitCodes: [0, 1, 128] });
    return res.exitCode === 0 ? String(res.stdout).trim() : '';
  };
  const config = (key: string) => line(['config', '--get', key]);
  const remotes = (await line(['remote'])).split('\n').filter(Boolean);
  const branch = await line(['symbolic-ref', '--quiet', '--short', 'HEAD']);
  const preferred = [
    ...(branch ? [await config(`branch.${branch}.pushRemote`)] : []),
    await config('remote.pushDefault'),
    ...(branch ? [await config(`branch.${branch}.remote`)] : []),
    'origin',
    remotes[0],
  ];
  return { remotes, suggested: preferred.find((r) => r && remotes.includes(r)) ?? null };
}

export async function pushTag(repoRoot: string, rawName: string, remote: string): Promise<void> {
  const name = await assertTagName(repoRoot, rawName);
  const { remotes } = await getTagRemotes(repoRoot);
  if (!remotes.includes(remote)) {
    throw new GitError('NO_REMOTE', `This repository has no remote named ${remote}.`);
  }
  try {
    await runGit(repoRoot, ['push', remote, `refs/tags/${name}:refs/tags/${name}`]);
  } catch (err) {
    if (err instanceof GitError && /already exists/i.test(err.stderr)) {
      throw new GitError(
        'TAG_ON_REMOTE',
        `${remote} already has a different ${name}. Nothing was changed there.`,
        err.stderr,
      );
    }
    throw err;
  }
}
