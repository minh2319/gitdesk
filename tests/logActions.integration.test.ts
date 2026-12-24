import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  BlameLineInfo,
  CommitDetail,
  DiffDocument,
  GitLogPage,
  GitLogQuery,
  RebasePlanItem,
} from '../src/shared/protocol';
import { TestRepo } from './helpers/testRepo';

afterEach(() => TestRepo.cleanup());

describe('merge commits in the Git Log', () => {
  let repo: TestRepo;
  let merge: string;

  beforeEach(async () => {
    repo = await TestRepo.create();
    await repo.write('base', '1\n');
    repo.commitAll('base');
    repo.git('checkout', '-qb', 'topic');
    await repo.write('topic', '1\n');
    repo.commitAll('topic');
    repo.git('checkout', '-q', 'main');
    await repo.write('mine', '1\n');
    repo.commitAll('mine');
    repo.git('merge', '-q', '--no-edit', 'topic');
    merge = repo.head();
  });

  it('reverts what the merge brought in and keeps the branch it was merged into', async () => {
    expect(await repo.call({ type: 'revertCommit', hash: merge })).toMatchObject({
      status: 'completed',
    });
    expect(await repo.exists('topic')).toBe(false);
    expect(await repo.exists('mine')).toBe(true);
  });

  it('cherry-picks a merge as one change', async () => {
    repo.git('checkout', '-qb', 'release', 'main~1');
    expect(await repo.call({ type: 'cherryPickCommit', hash: merge })).toMatchObject({
      status: 'completed',
    });
    expect(await repo.exists('topic')).toBe(true);
    expect(repo.git('rev-list', '--parents', '-1', 'HEAD').trim().split(' ')).toHaveLength(2);
  });
});

describe('text filters of the Git Log', () => {
  it('look for the text as typed, not as a pattern', async () => {
    const repo = await TestRepo.create();
    await repo.write('f', '1\n');
    repo.commitAll('unrelated');
    await repo.write('f', '2\n');
    repo.git('add', '-A');
    repo.git('commit', '-qm', '[UI] new button', '--author=dependabot[bot] <bot@example.com>');
    const subjects = async (query: GitLogQuery) =>
      (await repo.call<GitLogPage>({ type: 'getGitLog', query })).commits.map((c) => c.subject);

    expect(await subjects({ search: '[ui]' })).toEqual(['[UI] new button']);
    // Used to be an invalid pattern, which showed an empty log
    expect(await subjects({ search: '[ui' })).toEqual(['[UI] new button']);
    expect(await subjects({ author: 'dependabot[bot]' })).toEqual(['[UI] new button']);
    expect(await subjects({ author: 'test user' })).toEqual(['unrelated']);
    expect(await subjects({ search: 'unrel.ted' })).toEqual([]);
    expect(
      await subjects({ search: '[ui]', lines: { path: 'f', start: 1, end: 1, rev: repo.head() } }),
    ).toEqual(['[UI] new button']);
  });
});

describe('a repository that uses SHA-256', () => {
  it('shows, blames, rewrites and restores like any other', async () => {
    const repo = await TestRepo.create('--object-format=sha256');
    await repo.write('f', '1\n');
    const first = repo.commitAll('first');
    await repo.write('f', '1\n2\n');
    const second = repo.commitAll('second');
    expect(second).toHaveLength(64);

    const detail = await repo.call<CommitDetail>({ type: 'getCommitDetail', hash: second });
    expect(detail.files.map((f) => f.path)).toEqual(['f']);
    const diff = await repo.call<DiffDocument>({
      type: 'loadCommitFileDiff',
      hash: second,
      parentHash: first,
      path: 'f',
      whitespaceMode: 'none',
    });
    expect(diff.leftContent).toBe('1\n');

    await repo.write('f', '1\n2\n3\n');
    const blame = await repo.call<BlameLineInfo[]>({ type: 'getFileBlame', path: 'f' });
    expect(blame.map((l) => (l.uncommitted ? 'local' : l.hash))).toEqual([first, second, 'local']);

    // The file was not staged at the recovery point, so restoring has to take it out of the index
    await repo.write('new', 'x\n');
    const id = await repo.snapshotIdOf({ type: 'discardFile', path: 'new', isUntracked: true });
    await repo.call({ type: 'restoreSnapshot', id });
    expect(await repo.read('new')).toBe('x\n');
    expect(repo.status()).toBe(' M f\n?? new\n');

    repo.git('add', '-A');
    repo.git('commit', '-qm', 'third');
    const items = await repo.call<RebasePlanItem[]>({ type: 'getRebasePlan', ontoHash: first });
    items[1].action = 'drop';
    await repo.call({ type: 'runInteractiveRebase', ontoHash: first, items });
    expect(repo.subjects()).toEqual(['second', 'first']);
  });
});
