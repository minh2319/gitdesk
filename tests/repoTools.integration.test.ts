import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { countContributors } from '../src/extension/git/gitContributors';
import { hidePassword } from '../src/extension/git/gitRemote';
import { getFileRevisions, readFileAt } from '../src/extension/git/gitRevisions';
import type {
  BranchListItem,
  Contributor,
  GitStashEntry,
  RemoteInfo,
  StaleBranch,
  WorktreeInfo,
} from '../src/shared/protocol';
import { TestRepo } from './helpers/testRepo';

const extra: string[] = [];
afterEach(async () => {
  await TestRepo.cleanup();
  await Promise.all(extra.splice(0).map((d) => fs.rm(d, { recursive: true, force: true, maxRetries: 5 })));
});

async function repoWithCommit(): Promise<TestRepo> {
  const repo = await TestRepo.create();
  await repo.write('a.txt', 'a\n');
  repo.commitAll('base');
  return repo;
}

describe('worktrees', () => {
  const list = (repo: TestRepo) => repo.call<WorktreeInfo[]>({ type: 'listWorktrees' });

  it('are made with a new or an existing branch, listed and removed', async () => {
    const repo = await repoWithCommit();
    repo.git('branch', 'old');
    const dir = `${repo.dir} tiếng Việt`;
    extra.push(dir, `${repo.dir}-old`);
    expect(await repo.call({ type: 'addWorktree', path: dir, branch: 'feature/x', isNew: true })).toBe(dir);
    await repo.call({ type: 'addWorktree', path: `../${path.basename(repo.dir)}-old`, branch: 'old', isNew: false });

    const all = await list(repo);
    expect(all.map((w) => [w.branch, w.isMain, w.isCurrent])).toEqual([
      ['main', true, true],
      ['feature/x', false, false],
      ['old', false, false],
    ]);
    expect(all[1].path).toBe(dir);
    await repo.call({ type: 'removeWorktree', path: `${repo.dir}-old`, force: false });
    expect(await repo.git('branch', '--list', 'old')).toContain('old');

    await fs.writeFile(path.join(dir, 'new.txt'), 'x');
    const remove = { type: 'removeWorktree' as const, path: dir };
    await expect(repo.call({ ...remove, force: false })).rejects.toMatchObject({ code: 'WORKTREE_DIRTY' });
    expect(await fs.readFile(path.join(dir, 'new.txt'), 'utf8')).toBe('x');
    await repo.call({ ...remove, force: true });
    expect(await list(repo)).toHaveLength(1);
  });

  it('refuses folders in use, inside the repository, unknown ones and the open one', async () => {
    const repo = await repoWithCommit();
    const add = (dir: string) => repo.call({ type: 'addWorktree', path: dir, branch: 'x', isNew: true });
    for (const dir of ['', '.', 'inside', path.dirname(repo.dir)]) {
      await expect(add(dir)).rejects.toMatchObject({ code: 'INVALID_FOLDER' });
    }
    await expect(repo.call({ type: 'removeWorktree', path: 'C:/else', force: true })).rejects.toMatchObject({
      code: 'NO_WORKTREE',
    });
    await expect(repo.call({ type: 'removeWorktree', path: repo.dir, force: true })).rejects.toMatchObject({
      code: 'INVALID_WORKTREE',
    });
    expect(repo.git('branch').trim()).toBe('* main');
  });
});

describe('remotes', () => {
  it('are added, listed without passwords, and removed', async () => {
    const repo = await repoWithCommit();
    await repo.call({ type: 'addRemote', name: 'origin', url: 'https://me:secret@github.com/a/b.git' });
    await repo.call({ type: 'addRemote', name: 'team', url: 'git@github.com:a/b.git' });
    expect(await repo.call<RemoteInfo[]>({ type: 'listRemotes' })).toEqual([
      { name: 'origin', url: 'https://github.com/a/b.git' },
      { name: 'team', url: 'git@github.com:a/b.git' },
    ]);
    for (const [name, url] of [['origin', 'https://x'], ['-x', 'https://x'], ['a b', 'https://x'], ['n', 'ext::sh'], ['n', '']]) {
      await expect(repo.call({ type: 'addRemote', name, url })).rejects.toMatchObject({ code: 'INVALID_REMOTE' });
    }
    await repo.call({ type: 'removeRemote', name: 'team' });
    expect(repo.git('remote').trim()).toBe('origin');
    expect(hidePassword('ssh://git@host/x')).toBe('ssh://git@host/x');
  });

  it('are followed by the branches that are told to', async () => {
    const origin = await repoWithCommit();
    const repo = await TestRepo.cloneOf(origin);
    repo.git('branch', '--no-track', 'mine');
    const upstream = async () =>
      (await repo.call<BranchListItem[]>({ type: 'listBranches' })).find((b) => b.name === 'mine')?.upstream;
    await repo.call({ type: 'setUpstream', branch: 'mine', upstream: 'origin/main' });
    expect(await upstream()).toBe('origin/main');
    await repo.call({ type: 'setUpstream', branch: 'mine', upstream: null });
    expect(await upstream()).toBeUndefined();
  });
});

describe('branches that are done with', () => {
  it('are the merged ones and those deleted on the remote, never the main ones', async () => {
    const origin = await repoWithCommit();
    origin.git('branch', 'gone');
    const repo = await TestRepo.cloneOf(origin);
    repo.git('switch', '-qc', 'gone', 'origin/gone');
    await repo.write('g.txt', 'g\n');
    repo.commitAll('not merged');
    origin.git('branch', '-D', 'gone');
    repo.git('fetch', '-q', '--prune');
    repo.git('switch', '-q', 'main');
    repo.git('branch', 'merged');
    repo.git('branch', 'develop');
    repo.git('switch', '-qc', 'open');
    await repo.write('o.txt', 'o\n');
    repo.commitAll('open work');
    repo.git('switch', '-qc', 'current', 'main');

    const stale = await repo.call<StaleBranch[]>({ type: 'listStaleBranches' });
    expect(stale.map((b) => [b.name, b.isMerged, b.isGone])).toEqual([
      ['gone', false, true],
      ['merged', true, false],
    ]);
  });
});

describe('contributors', () => {
  it('are counted by address, busiest first', async () => {
    const now = 1_800_000_000;
    const day = 24 * 3600;
    const raw = [
      `a@x.com\0An\0${now - day}`,
      `b@x.com\0Binh\0${now - 40 * day}`,
      `A@X.com\0An T.\0${now - 2 * day}`,
      `a@x.com\0An\0${now - 4000 * day}`,
      '',
    ].join('\n');
    const people = countContributors(raw, now);
    expect(people.map((p) => [p.name, p.commits])).toEqual([['An', 3], ['Binh', 1]]);
    expect(people[0].activity).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2]);
    expect(people[1].activity[10]).toBe(1);

    const empty = await TestRepo.create();
    expect(await empty.call({ type: 'listContributors' })).toEqual([]);
    const repo = await repoWithCommit();
    expect(await repo.call<Contributor[]>({ type: 'listContributors' })).toMatchObject([{ name: 'Test User', commits: 1 }]);
  });
});

describe('renaming a stash', () => {
  const list = (repo: TestRepo) => repo.call<GitStashEntry[]>({ type: 'listStashes' });

  it('keeps its files and branch', async () => {
    const repo = await repoWithCommit();
    for (const text of ['first', 'second']) {
      await repo.write('a.txt', `${text}\n`);
      await repo.call({ type: 'createStash', message: text, includeUntracked: false });
    }
    const [top, first] = await list(repo);
    await repo.call({
      type: 'renameStash', stashRef: first.ref, expectedHash: first.hash, message: ' new\nname ',
    });
    expect((await list(repo)).map((s) => [s.message, s.branch, s.hash])).toEqual([
      ['new name', 'main', first.hash],
      ['second', 'main', top.hash],
    ]);
    // The newest one, which Git keeps in another place than the rest
    const [newest] = await list(repo);
    await repo.call({ type: 'renameStash', stashRef: newest.ref, message: 'again' });
    expect((await list(repo)).map((s) => s.message)).toEqual(['again', 'second']);
    await expect(
      repo.call({ type: 'renameStash', stashRef: 'stash@{0}', expectedHash: top.hash, message: 'x' }),
    ).rejects.toMatchObject({ code: 'STASH_MOVED' });
    await expect(repo.call({ type: 'renameStash', stashRef: 'stash@{0}', message: ' ' })).rejects.toMatchObject({
      code: 'EMPTY_MESSAGE',
    });
  });
});

describe('versions of a file', () => {
  it('go back past a rename and hold the bytes of each', async () => {
    const repo = await TestRepo.create();
    await repo.write('old ă.txt', 'one\ntwo\nthree\n');
    repo.commitAll('add');
    repo.git('mv', 'old ă.txt', 'new.txt');
    repo.commitAll('rename');
    await repo.write('new.txt', 'one\ntwo\nthree\nfour\n');
    repo.commitAll('change');
    const all = await getFileRevisions(repo.dir, 'new.txt');
    expect(all.map((r) => [r.subject, r.path])).toEqual([
      ['change', 'new.txt'],
      ['rename', 'new.txt'],
      ['add', 'old ă.txt'],
    ]);
    expect(String(await readFileAt(repo.dir, all[2].hash, all[2].path))).toBe('one\ntwo\nthree\n');
    expect(await readFileAt(repo.dir, all[2].hash, 'new.txt')).toBeNull();
    expect(await getFileRevisions(repo.dir, 'none.txt')).toEqual([]);
  });
});

describe('links to issues', () => {
  it('lead to the site of the remote', async () => {
    const repo = await repoWithCommit();
    repo.git('remote', 'add', 'origin', 'git@github.com:a/b.git');
    const link = (number: number) => repo.call({ type: 'getWebLink', target: { kind: 'issue', number } });
    expect(await link(12)).toBe('https://github.com/a/b/issues/12');
    await expect(link(-1)).rejects.toMatchObject({ code: 'INVALID_ISSUE' });
  });
});
