import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { suggestCommitMessage } from '../src/extension/git/commitSuggest';
import { parseDecorateFullRefs } from '../src/extension/git/gitLog';
import { parsePorcelainV2Status } from '../src/extension/git/gitStatus';
import { parseRemoteUrl } from '../src/extension/git/webLinks';
import { computeNextIndexForHunk } from '../src/shared/hunkPatch';
import { computeNextIndexForLines } from '../src/shared/linePatch';
import type { BlameLineInfo, GitLogPage, RepoStatus } from '../src/shared/protocol';
import { TestRepo } from './helpers/testRepo';

afterEach(() => TestRepo.cleanup());

describe('many files at once', () => {
  // Together these names are longer than the longest command line Windows allows
  const names = Array.from({ length: 700 }, (_, i) => `folder-with-a-rather-long-name/file-number-${i}-[x].txt`);

  async function manyFiles(): Promise<TestRepo> {
    const repo = await TestRepo.create();
    await repo.write('base.txt', 'base\n');
    repo.commitAll('base');
    await fs.mkdir(path.join(repo.dir, 'folder-with-a-rather-long-name'));
    await Promise.all(names.map((n) => fs.writeFile(path.join(repo.dir, n), 'x\n')));
    return repo;
  }

  it('are staged and unstaged', async () => {
    const repo = await manyFiles();
    await repo.call({ type: 'stageFiles', paths: names });
    expect(repo.git('diff', '--cached', '--name-only').trim().split('\n')).toHaveLength(names.length);
    await repo.call({ type: 'unstageFiles', paths: names });
    expect(repo.git('diff', '--cached', '--name-only').trim()).toBe('');
  }, 60_000);

  it('are unstaged before the first commit', async () => {
    const repo = await TestRepo.create();
    await fs.mkdir(path.join(repo.dir, 'folder-with-a-rather-long-name'));
    await Promise.all(names.map((n) => fs.writeFile(path.join(repo.dir, n), 'x\n')));
    await repo.call({ type: 'stageFiles', paths: names });
    await repo.call({ type: 'unstageFiles', paths: names });
    expect(repo.git('ls-files').trim()).toBe('');
  }, 60_000);

  it('are staged when all of them were deleted', async () => {
    const repo = await manyFiles();
    repo.commitAll('files');
    await fs.rm(path.join(repo.dir, 'folder-with-a-rather-long-name'), { recursive: true });
    await repo.call({ type: 'stageFiles', paths: names });
    expect(repo.git('ls-files').trim()).toBe('base.txt');
    // A second time there is nothing left to stage, which is not an error
    await repo.call({ type: 'stageFiles', paths: names });
  }, 60_000);

  it('are stashed or refused as a whole, and come back when a snapshot of them is restored', async () => {
    const repo = await manyFiles();
    repo.commitAll('files');
    await Promise.all(names.map((n) => fs.writeFile(path.join(repo.dir, n), 'changed\n')));
    const stash = repo.call({ type: 'createStash', message: 'many', includeUntracked: false, paths: names });
    if (process.platform === 'win32') {
      // Git itself cannot do this there, and would stop halfway
      await expect(stash).rejects.toMatchObject({ code: 'TOO_MANY_FILES' });
      expect(repo.git('stash', 'list')).toBe('');
    } else {
      await stash;
      expect(repo.status()).toBe('');
      await repo.call({ type: 'popStash', stashRef: 'stash@{0}' });
    }
    const id = await repo.snapshotIdOf({
      type: 'discardFiles',
      items: names.slice(0, 3).map((p) => ({ path: p, isUntracked: false })),
    });
    await repo.call({ type: 'restoreSnapshot', id, paths: names });
    expect(await repo.read(names[0])).toBe('changed\n');
  }, 60_000);
});

describe('very long files', () => {
  const LINES = 150_000;
  const long = (first: string) => `${first}\n${'x\n'.repeat(LINES)}`;

  it('can have one of their lines or changes staged', () => {
    const [head, working] = [long('old'), long('new')];
    const selection = { side: 'right' as const, start: 0, end: 1 };
    expect(computeNextIndexForLines(head, head, working, selection, 'stage', 'none')).toBe(working);
    const added = `${head}${'y\n'.repeat(LINES)}`;
    expect(computeNextIndexForHunk(head, head, added, 0, 'stage', 'none')).toBe(added);
  }, 60_000);

  it('can be blamed', async () => {
    const repo = await TestRepo.create();
    await repo.write('long.txt', long('first'));
    repo.commitAll('a commit with a subject of an ordinary length, as people write them');
    const blame = await repo.call<BlameLineInfo[]>({ type: 'getFileBlame', path: 'long.txt' });
    expect(blame).toHaveLength(LINES + 1);
    expect(blame[LINES]).toMatchObject({ author: 'Test User', uncommitted: false });
  }, 60_000);
});

describe('settings and names that Git allows', () => {
  it('shows the log when signatures are checked by default', async () => {
    const repo = await TestRepo.create();
    await repo.write('a.txt', 'a\n');
    repo.commitAll('unsigned');
    const raw = repo.git('cat-file', 'commit', 'HEAD');
    const signed = raw.replace(
      '\n\n',
      '\ngpgsig -----BEGIN SSH SIGNATURE-----\n bm90IGEgc2lnbmF0dXJl\n -----END SSH SIGNATURE-----\n\n',
    );
    await repo.write('.git/signed', signed);
    const hash = repo.git('hash-object', '-t', 'commit', '-w', '--literally', '.git/signed').trim();
    repo.git('update-ref', 'HEAD', hash);
    repo.git('config', 'log.showSignature', 'true');
    const page = await repo.call<GitLogPage>({ type: 'getGitLog', query: {} });
    expect(page.commits.map((c) => c.hash)).toEqual([hash]);
    expect(await repo.call({ type: 'getLastCommitMessage' })).toBe('unsigned');
    expect(await repo.call({ type: 'getCommitDetail', hash })).toMatchObject({ hash, subject: 'unsigned' });
  });

  it('keeps a branch name with a comma in one piece', () => {
    expect(parseDecorateFullRefs('HEAD -> refs/heads/fix/a,b, tag: refs/tags/v1,2')).toEqual([
      { name: 'fix/a,b', kind: 'local', isHead: true },
      { name: 'v1,2', kind: 'tag' },
    ]);
  });

  it('finds the site behind an SSH host alias, as used for a second account', () => {
    expect(parseRemoteUrl('git@github.com-work:me/repo.git')?.base).toBe('https://github.com/me/repo');
    expect(parseRemoteUrl('git@gitlab.com-work:me/repo.git')?.base).toBe('https://gitlab.com/me/repo');
    expect(parseRemoteUrl('git@github-work:me/repo.git')).toBeNull();
  });

  it('counts the lines of files whose names are not ASCII for a suggestion', async () => {
    const repo = await TestRepo.create();
    await repo.write('tài-liệu/ghi chú.ts', 'a\n');
    await repo.write('src/b.ts', 'a\n');
    repo.commitAll('base');
    await repo.write('tài-liệu/ghi chú.ts', 'a\nb\nc\n');
    await repo.write('src/b.ts', 'a\nb\n');
    let prompt = '';
    await suggestCommitMessage(repo.dir, async (p) => {
      prompt = p;
      return 'feat: x';
    });
    expect(prompt).toContain('tài-liệu/ghi chú.ts (+2/-0)');
    expect(prompt).toContain('+++ b/tài-liệu/ghi chú.ts');
  });

  it('reads every kind of status entry whose name holds a line break', () => {
    const o = '0'.repeat(40);
    const raw = [
      `1 .M N... 100644 100644 100644 ${o} ${o} a\nb.txt`,
      `2 R. N... 100644 100644 100644 ${o} ${o} R100 new\nname.txt`,
      'old\nname.txt',
      `u UU N... 100644 100644 100644 100644 ${o} ${o} ${o} both\nsides.txt`,
      '? un\ntracked.txt',
      '',
    ].join('\0');
    expect(parsePorcelainV2Status(raw, '/repo').files.map((f) => [f.path, f.origPath, f.stageState])).toEqual([
      ['a\nb.txt', undefined, 'unstaged'],
      ['new\nname.txt', 'old\nname.txt', 'staged'],
      ['both\nsides.txt', undefined, 'conflicted'],
      ['un\ntracked.txt', undefined, 'untracked'],
    ]);
  });

  it('reads the status of a file whose name holds a line break', async () => {
    if (process.platform === 'win32') {
      return;
    }
    const repo = await TestRepo.create();
    await repo.write('a\nb.txt', 'a\n');
    repo.commitAll('base');
    await repo.write('a\nb.txt', 'b\n');
    const status = await repo.call<RepoStatus>({ type: 'getRepoStatus' });
    expect(status.files.map((f) => f.path)).toEqual(['a\nb.txt']);
  });
});
