import { afterEach, describe, expect, it } from 'vitest';
import { BLAME_BLOCK, blameBlock, describeBlame, timeAgo } from '../src/extension/editor/blameText';
import { linesInCommit } from '../src/extension/git/editorLines';
import type { BranchListItem, CommitDetail } from '../src/shared/protocol';
import { useRepoStore } from '../src/webview/store/repoStore';
import { useActionStore } from '../src/webview/store/actionStore';
import { emitHostEvent, openRealStore, waitFor } from './helpers/realStore';
import { TestRepo } from './helpers/testRepo';

afterEach(() => TestRepo.cleanup());

const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}\n`);

describe('patches', () => {
  it('of a commit apply to another copy, and undo takes them back', async () => {
    const repo = await TestRepo.create();
    await repo.write('a.txt', lines(20).join(''));
    repo.commitAll('base');
    const other = await TestRepo.cloneOf(repo);
    await repo.write('a.txt', lines(20).join('').replace('line 3\n', 'tiếng Việt\n'));
    await repo.write('new.bin', Buffer.from([0, 1, 2, 255]));
    const hash = repo.commitAll('change');
    // Settings of the user must not reach the patch
    repo.git('config', 'diff.noprefix', 'true');
    repo.git('config', 'format.attach', 'true');

    const patch = await repo.call<string>({ type: 'createPatch', source: { kind: 'commit', hash } });
    const id = await other.snapshotIdOf({ type: 'applyPatch', patch });
    expect(await other.read('a.txt')).toContain('tiếng Việt\n');
    expect(await other.exists('new.bin')).toBe(true);
    await other.call({ type: 'restoreSnapshot', id });
    expect(other.status()).toBe('');
  });

  it('of a merge, a range and changed files hold what is expected', async () => {
    const repo = await TestRepo.create();
    await repo.write('a.txt', 'a\n');
    const base = repo.commitAll('base');
    repo.git('switch', '-qc', 'side');
    await repo.write('side.txt', 'side\n');
    repo.commitAll('side');
    repo.git('switch', '-q', 'main');
    await repo.write('main.txt', 'main\n');
    repo.commitAll('main');
    repo.git('merge', '-q', '--no-edit', 'side');
    const head = repo.head();
    const merge = await repo.call<string>({ type: 'createPatch', source: { kind: 'commit', hash: head } });
    expect(merge).toContain('side.txt');
    expect(merge).not.toContain('main.txt');
    const range = await repo.call<string>({ type: 'createPatch', source: { kind: 'range', from: base, to: head } });
    expect(range).toContain('side.txt');
    expect(range).toContain('main.txt');

    const files = { type: 'createPatch' as const, source: { kind: 'files' as const, paths: ['a.txt'] } };
    await expect(repo.call(files)).rejects.toMatchObject({ code: 'EMPTY_PATCH' });
    await repo.write('a.txt', 'changed\n');
    await repo.write('main.txt', 'changed too\n');
    const patch = await repo.call<string>(files);
    expect(patch).toContain('+changed\n');
    expect(patch).not.toContain('main.txt');
  });

  it('that do not fit change nothing, and those that half fit leave conflicts', async () => {
    const repo = await TestRepo.create();
    await repo.write('a.txt', 'one\n');
    repo.commitAll('base');
    await repo.write('a.txt', 'two\n');
    const hash = repo.commitAll('two');
    const patch = await repo.call<string>({ type: 'createPatch', source: { kind: 'commit', hash } });
    await repo.write('a.txt', 'three\n');
    repo.commitAll('three');
    expect(await repo.call({ type: 'applyPatch', patch })).toMatchObject({ status: 'conflict' });
    repo.git('reset', '-q', '--hard');

    const foreign = patch.replace(/^index .*$/m, 'index 1111111..2222222 100644');
    await expect(repo.call({ type: 'applyPatch', patch: foreign })).rejects.toMatchObject({ code: 'PATCH_FAILED' });
    expect(repo.status()).toBe('');
    await expect(repo.call({ type: 'applyPatch', patch: 'hello' })).rejects.toMatchObject({ code: 'NOT_A_PATCH' });
  });
});

describe('deleting a branch on the remote', () => {
  it('works while it is where we saw it, and is refused when someone pushed to it', async () => {
    const origin = await TestRepo.create();
    await origin.write('a.txt', 'a\n');
    origin.commitAll('base');
    origin.git('branch', 'feature/x');
    origin.git('branch', 'busy');
    const repo = await TestRepo.cloneOf(origin);
    const all = await repo.call<BranchListItem[]>({ type: 'listBranches' });
    expect(all.find((b) => b.name === 'origin/feature/x')?.hash).toBe(origin.head('feature/x'));

    expect(await repo.call({ type: 'deleteRemoteBranch', name: 'origin/feature/x' })).toBe(repo.head());
    expect(origin.git('branch', '--list', 'feature/x')).toBe('');

    origin.git('switch', '-q', 'busy');
    await origin.write('b.txt', 'b\n');
    origin.commitAll('more');
    origin.git('switch', '-q', 'main');
    await expect(repo.call({ type: 'deleteRemoteBranch', name: 'origin/busy' })).rejects.toMatchObject({
      code: 'REMOTE_BRANCH_MOVED',
    });
    expect(origin.git('branch', '--list', 'busy')).toContain('busy');
    await expect(repo.call({ type: 'deleteRemoteBranch', name: 'main' })).rejects.toMatchObject({
      code: 'INVALID_BRANCH_NAME',
    });
  });
});

describe('lines of the editor in a commit', () => {
  it('are found behind lines that are not committed yet', async () => {
    const repo = await TestRepo.create();
    await repo.write('a.txt', lines(10).join(''));
    const rev = repo.commitAll('base');
    const text = `new 1\nnew 2\n${lines(10).join('')}`;
    expect(await linesInCommit(repo.dir, 'a.txt', text, 5, 6, 'HEAD')).toEqual({ path: 'a.txt', start: 3, end: 4, rev });
    expect(await linesInCommit(repo.dir, 'a.txt', text, 1, 2, 'HEAD')).toBeNull();
    expect(await linesInCommit(repo.dir, 'other.txt', text, 1, 2, 'HEAD')).toBeNull();
  });
});

describe('the text of inline blame', () => {
  const now = Date.parse('2026-06-15T12:00:00Z');
  it('says how long ago in the largest unit that fits', () => {
    expect(timeAgo('2026-06-15T11:59:40Z', now)).toBe('just now');
    expect(timeAgo('2026-06-15T11:59:00Z', now)).toBe('1 minute ago');
    expect(timeAgo('2026-06-13T11:00:00Z', now)).toBe('2 days ago');
    expect(timeAgo('2024-06-01T00:00:00Z', now)).toBe('2 years ago');
    expect(timeAgo('2027-01-01T00:00:00Z', now)).toBe('just now');
    expect(timeAgo('nonsense', now)).toBe('');
  });
  it('shortens long subjects', () => {
    const info = {
      line: 1, hash: 'a', shortHash: 'a', author: 'An', dateIso: '2026-06-15T11:00:00Z', dateShort: '', summary: 'x'.repeat(200),
    } as Parameters<typeof describeBlame>[0];
    expect(describeBlame(info, now)).toMatch(/^An, 1 hour ago • x{79}…$/);
    expect(describeBlame({ ...info, uncommitted: true }, now)).toBe('You • Not committed yet');
  });
  it('blames long files in parts and leaves the empty last line out', () => {
    expect(blameBlock(0, 1, true)).toBeNull();
    expect(blameBlock(9, 11, true)).toEqual({ start: 1, end: 10 });
    expect(blameBlock(10, 11, true)).toBeNull();
    expect(blameBlock(BLAME_BLOCK, BLAME_BLOCK + 5, false)).toEqual({ start: BLAME_BLOCK + 1, end: BLAME_BLOCK + 5 });
  });
});

describe('opening the Git Log on something', () => {
  async function branched() {
    const repo = await TestRepo.create();
    await repo.write('a.txt', 'a\nb\nc\n');
    const base = repo.commitAll('base');
    repo.git('switch', '-qc', 'side');
    await repo.write('side.txt', 'side\n');
    const side = repo.commitAll('side');
    repo.git('switch', '-q', 'main');
    await repo.write('a.txt', 'a\nB\nc\n');
    const head = repo.commitAll('main');
    await openRealStore(repo.dir);
    return { repo, base, side, head };
  }
  const detail = (): CommitDetail | null => useRepoStore.getState().commitDetail;

  it('selects the commit and its file, also when the log was filtered', async () => {
    const { repo, base } = await branched();
    emitHostEvent({ event: 'openTab', tab: 'log', repoRoot: repo.dir, target: { kind: 'commit', hash: base, path: 'a.txt' } });
    await waitFor(() => useRepoStore.getState().selectedCommitFile?.path === 'a.txt', 'the file of the commit');
    expect(detail()?.hash).toBe(base);
    expect(useRepoStore.getState().activeTab).toBe('log');
  });

  it('compares a branch with where it left the current one', async () => {
    const { base, side } = await branched();
    useRepoStore.setState({ surface: 'diff' });
    await useActionStore.getState().compareWithCurrent(side);
    expect(detail()?.files.map((f) => f.path)).toEqual(['side.txt']);
    expect(useRepoStore.getState().compareFromHash).toBe(base);
  });

  it('shows the history of lines', async () => {
    const { repo, head } = await branched();
    await useRepoStore.getState().showInLog({ kind: 'lines', lines: { path: 'a.txt', start: 2, end: 2, rev: head } });
    await waitFor(() => useRepoStore.getState().logCommits.length === 2, 'both commits of the line');
    expect(useRepoStore.getState().logQuery.lines?.start).toBe(2);
    expect(repo.head()).toBe(head);
  });
});

describe('lines of a file with Windows line breaks', () => {
  it('are found in a commit that holds them with plain ones', async () => {
    const repo = await TestRepo.create();
    await repo.write('a.txt', lines(6).join(''));
    const rev = repo.commitAll('base');
    const text = `new\r\n${lines(6).join('').replace(/\n/g, '\r\n')}`;
    expect(await linesInCommit(repo.dir, 'a.txt', text, 3, 4, 'HEAD')).toEqual({ path: 'a.txt', start: 2, end: 3, rev });
  });
});
