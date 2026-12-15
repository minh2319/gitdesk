import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatchRpcRequest, type RpcHostAdapters } from '../src/extension/panel/rpcDispatcher';
import type { CommitDetail, CommitDiffTarget } from '../src/shared/protocol';
import { fitBox } from '../src/webview/lib/floatingBox';
import { readPreferences } from '../src/webview/lib/preferences';
import { useRepoStore } from '../src/webview/store/repoStore';
import {
  closeRealStore,
  emitHostEvent,
  openRealStore,
  sentRequests,
  usePreferences,
  waitFor,
} from './helpers/realStore';
import { TestRepo } from './helpers/testRepo';

describe('pane sizes', () => {
  it('keeps stored sizes only when every one is a number', () => {
    expect(readPreferences({ paneSizes: { 'log.diff': 300, 'stash.list': 0 } })).toEqual({
      paneSizes: { 'log.diff': 300, 'stash.list': 0 },
    });
    for (const paneSizes of [{ a: '300' }, { a: -1 }, { a: Number.NaN }, [300], null, 12]) {
      expect(readPreferences({ paneSizes })).toEqual({});
    }
  });

  it('keeps the diff placement and hidden columns only when they are known values', () => {
    expect(readPreferences({ logDiffPlacement: 'right', logHiddenColumns: ['hash', 'date'] })).toEqual({
      logDiffPlacement: 'right',
      logHiddenColumns: ['hash', 'date'],
    });
    expect(readPreferences({ logDiffPlacement: 'left', logHiddenColumns: ['subject'] })).toEqual({});
  });
});

describe('comparing two commits', () => {
  let repo: TestRepo;
  let first: string;
  let third: string;

  beforeEach(async () => {
    repo = await TestRepo.create();
    await repo.write('a.txt', 'one\n');
    await repo.write('gone.txt', 'x\n');
    first = repo.commitAll('first');
    await repo.write('a.txt', 'two\n');
    await repo.write('b.txt', 'new\n');
    repo.commitAll('second');
    await repo.write('a.txt', 'three\n');
    repo.git('rm', '-q', 'gone.txt');
    third = repo.commitAll('third');
  });
  afterEach(async () => {
    await closeRealStore();
    await TestRepo.cleanup();
  });

  it('lists every file that differs between them, as one change', async () => {
    const range = await repo.call<CommitDetail>({ type: 'getCommitRange', from: first, to: third });
    expect(range.hash).toBe(third);
    expect(range.subject).toBe('third');
    expect(range.parents).toEqual([first]);
    expect(range.rangeFrom).toBe(first);
    expect(range.files.map((f) => [f.path, f.status, f.additions, f.deletions])).toEqual([
      ['a.txt', 'modified', 1, 1],
      ['b.txt', 'added', 1, 0],
      ['gone.txt', 'deleted', 0, 1],
    ]);
    await expect(repo.call({ type: 'getCommitRange', from: 'not-a-hash', to: third })).rejects.toThrow();
  });

  it('compares from the older commit to the newer one, whichever is picked first', async () => {
    usePreferences();
    await openRealStore(repo.dir);
    useRepoStore.getState().setActiveTab('log');
    await waitFor(() => useRepoStore.getState().commitDetail?.hash === third, 'the newest commit');

    // The newest is selected; the oldest is picked second
    await useRepoStore.getState().compareWithSelectedCommit(first);
    let state = useRepoStore.getState();
    expect(state.selectedCommitHash).toBe(third);
    expect(state.compareFromHash).toBe(first);
    expect(state.commitDetail?.files.map((f) => f.path)).toEqual(['a.txt', 'b.txt', 'gone.txt']);

    await state.selectCommitFile(state.commitDetail!.files[0]);
    state = useRepoStore.getState();
    expect(state.commitDiffDoc?.leftContent).toBe('one\n');
    expect(state.commitDiffDoc?.rightContent).toBe('three\n');

    // The other way round gives the same comparison
    await state.selectCommit(first);
    await useRepoStore.getState().compareWithSelectedCommit(third);
    state = useRepoStore.getState();
    expect([state.compareFromHash, state.selectedCommitHash]).toEqual([first, third]);

    // Selecting a commit alone ends the comparison
    await state.selectCommit(third);
    state = useRepoStore.getState();
    expect(state.compareFromHash).toBeNull();
    expect(state.commitDetail?.rangeFrom).toBeUndefined();
    expect(state.commitDetail?.files.map((f) => f.path)).toEqual(['a.txt', 'gone.txt']);
  });

  it('steps through the files of the commit and stops at the ends', async () => {
    usePreferences();
    await openRealStore(repo.dir);
    useRepoStore.getState().setActiveTab('log');
    await waitFor(() => useRepoStore.getState().commitDetail?.hash === third, 'the newest commit');
    await useRepoStore.getState().compareWithSelectedCommit(first);
    const path = () => useRepoStore.getState().selectedCommitFile?.path;

    await useRepoStore.getState().stepCommitFile(1);
    expect(path()).toBe('a.txt');
    await useRepoStore.getState().stepCommitFile(1);
    expect(path()).toBe('b.txt');
    expect(useRepoStore.getState().commitDiffDoc?.rightContent).toBe('new\n');
    await useRepoStore.getState().stepCommitFile(1);
    await useRepoStore.getState().stepCommitFile(1);
    expect(path()).toBe('gone.txt');
    await useRepoStore.getState().stepCommitFile(-1);
    expect(path()).toBe('b.txt');
  });

  it('opens a comparison in its own tab with both commits', async () => {
    usePreferences();
    await openRealStore(repo.dir);
    emitHostEvent({
      event: 'openCommitDiff',
      target: { repoRoot: repo.dir, hash: third, from: first, path: 'a.txt', mode: 'commit' },
    });
    await waitFor(() => useRepoStore.getState().commitDiffDoc?.path === 'a.txt', 'the diff');
    expect(useRepoStore.getState().commitDiffDoc?.leftContent).toBe('one\n');
    expect(useRepoStore.getState().compareFromHash).toBe(first);
  });

  it('tells the host each file it shows, so separate tabs can follow it', async () => {
    usePreferences();
    await openRealStore(repo.dir);
    useRepoStore.getState().setActiveTab('log');
    await waitFor(() => useRepoStore.getState().commitDetail?.hash === third, 'the newest commit');
    const followed = () =>
      sentRequests.flatMap((r) => (r.type === 'followCommitDiff' ? [r.target] : []));
    expect(followed()).toEqual([]);

    await useRepoStore.getState().stepCommitFile(1);
    await useRepoStore.getState().stepCommitFile(1);
    await useRepoStore.getState().compareWithSelectedCommit(first);
    await useRepoStore.getState().stepCommitFile(1);
    expect(followed()).toEqual([
      { repoRoot: repo.dir, hash: third, path: 'a.txt', mode: 'commit' },
      { repoRoot: repo.dir, hash: third, path: 'gone.txt', mode: 'commit' },
      { repoRoot: repo.dir, hash: third, from: first, path: 'a.txt', mode: 'commit' },
    ]);
  });

  it('a separate tab shows the file the Git Log selects, unless it keeps its own', async () => {
    usePreferences();
    await openRealStore(repo.dir);
    emitHostEvent({
      event: 'openCommitDiff',
      target: { repoRoot: repo.dir, hash: third, path: 'a.txt', mode: 'commit' },
    });
    await waitFor(() => useRepoStore.getState().commitDiffDoc?.path === 'a.txt', 'the first diff');

    // Another file of the same commit
    emitHostEvent({
      event: 'followCommitDiff',
      target: { repoRoot: repo.dir, hash: third, path: 'gone.txt', mode: 'commit' },
    });
    await waitFor(() => useRepoStore.getState().commitDiffDoc?.path === 'gone.txt', 'the second file');

    // Another commit, compared with an older one
    emitHostEvent({
      event: 'followCommitDiff',
      target: { repoRoot: repo.dir, hash: third, from: first, path: 'b.txt', mode: 'commit' },
    });
    await waitFor(() => useRepoStore.getState().commitDiffDoc?.path === 'b.txt', 'the compared file');
    expect(useRepoStore.getState().commitDetail?.files).toHaveLength(3);

    // Keeping its own file: the Git Log no longer moves it
    useRepoStore.getState().setFollowingGitLog(false);
    expect(sentRequests).toContainEqual({ type: 'setDiffFollowing', following: false });
    emitHostEvent({
      event: 'followCommitDiff',
      target: { repoRoot: repo.dir, hash: third, path: 'a.txt', mode: 'commit' },
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(useRepoStore.getState().commitDiffDoc?.path).toBe('b.txt');
  });

  it('the main Git Log ignores what it would follow', async () => {
    usePreferences();
    await openRealStore(repo.dir);
    useRepoStore.getState().setActiveTab('log');
    await waitFor(() => useRepoStore.getState().commitDetail?.hash === third, 'the newest commit');
    emitHostEvent({
      event: 'followCommitDiff',
      target: { repoRoot: repo.dir, hash: first, path: 'a.txt', mode: 'commit' },
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(useRepoStore.getState().commitDetail?.hash).toBe(third);
    expect(useRepoStore.getState().selectedCommitFile).toBeNull();
  });

  it('saves the diff placement and hidden columns', async () => {
    const saved = usePreferences();
    await openRealStore(repo.dir);
    const store = useRepoStore.getState();
    store.setLogDiffPlacement('right');
    store.toggleLogColumn('hash');
    store.toggleLogColumn('author');
    store.toggleLogColumn('hash');
    await waitFor(() => saved.logDiffPlacement === 'right', 'the placement');
    await waitFor(() => saved.logHiddenColumns?.length === 1, 'the columns');
    expect(saved.logHiddenColumns).toEqual(['author']);
  });
});

describe('layout', () => {
  let repo: TestRepo;

  beforeEach(async () => {
    repo = await TestRepo.create();
    await repo.write('a.txt', 'one\n');
    repo.commitAll('first');
    await repo.write('a.txt', 'two\n');
    repo.commitAll('second');
    await repo.write('a.txt', 'three\n');
    repo.commitAll('third');
  });
  afterEach(async () => {
    await closeRealStore();
    await TestRepo.cleanup();
  });

  it('saves a dragged pane size and forgets it on reset', async () => {
    const saved = usePreferences();
    await openRealStore(repo.dir);
    const store = useRepoStore.getState();

    store.setPaneSize('log.diff', 312.6);
    expect(useRepoStore.getState().paneSizes).toEqual({ 'log.diff': 313 });
    await waitFor(() => saved.paneSizes?.['log.diff'] === 313, 'the size to be saved');

    store.setPaneSize('log.inspector', 400);
    store.setPaneSize('log.diff');
    await waitFor(() => saved.paneSizes !== undefined && !('log.diff' in saved.paneSizes), 'the reset');
    expect(saved.paneSizes).toEqual({ 'log.inspector': 400 });

    // A new tab starts with the sizes saved before
    await openRealStore(repo.dir);
    expect(useRepoStore.getState().paneSizes).toEqual({ 'log.inspector': 400 });
  });

  it('shows the asked file of a commit in a tab of its own, and keeps it there', async () => {
    // A commit no branch reaches, so the commit list would choose another one instead
    await repo.write('a.txt', 'two\n');
    const second = repo.commitAll('dropped');
    repo.git('reset', '-q', '--hard', 'HEAD~1');
    usePreferences();
    await openRealStore(repo.dir);
    emitHostEvent({
      event: 'openCommitDiff',
      target: { repoRoot: repo.dir, hash: second, path: 'a.txt', mode: 'commit' },
    });
    await waitFor(() => useRepoStore.getState().commitDiffDoc?.path === 'a.txt', 'the diff');

    let state = useRepoStore.getState();
    expect(state.activeTab).toBe('log');
    expect(state.logDiffMaximized).toBe(true);
    expect(state.pinnedCommitDiff).toBe(true);
    expect(state.commitDetail?.hash).toBe(second);
    expect(state.commitDiffDoc?.kind === 'text' && state.commitDiffDoc.rightContent).toBe('two\n');
    // The commit list is not loaded, as it would pick the newest commit instead
    expect(state.logCommits).toEqual([]);

    emitHostEvent({ event: 'refreshRequested' });
    await new Promise((r) => setTimeout(r, 300));
    state = useRepoStore.getState();
    expect(state.commitDetail?.hash).toBe(second);
    expect(state.selectedCommitFile?.path).toBe('a.txt');

    // Restoring shows the commit list
    state.setLogDiffMaximized(false);
    await waitFor(() => useRepoStore.getState().logCommits.length === 3, 'the commit list');
    expect(useRepoStore.getState().pinnedCommitDiff).toBe(false);
  });

  it('closing a maximized diff brings the commit list back', async () => {
    usePreferences();
    await openRealStore(repo.dir);
    useRepoStore.getState().setActiveTab('log');
    await waitFor(() => useRepoStore.getState().commitDetail !== null, 'the newest commit');
    const file = useRepoStore.getState().commitDetail!.files[0];
    await useRepoStore.getState().selectCommitFile(file);
    useRepoStore.getState().setLogDiffMaximized(true);

    useRepoStore.getState().closeCommitDiff();
    await waitFor(() => !useRepoStore.getState().logDiffMaximized, 'the list to come back');
    expect(useRepoStore.getState().selectedCommitFile).toBeNull();
  });
});

describe('opening a diff in its own tab', () => {
  const target: CommitDiffTarget = { repoRoot: '/r', hash: 'abc', path: 'a.txt', mode: 'compareLocal' };
  const request = { id: '1', request: { type: 'openCommitDiffTab' as const, target } };

  it('passes the diff to the host, and whether to give it a window of its own', async () => {
    const openCommitDiffTab = vi.fn(async (_target: CommitDiffTarget, newWindow: boolean) => ({ newWindow }));
    const adapters = { openCommitDiffTab } as unknown as RpcHostAdapters;
    expect(await dispatchRpcRequest(request, adapters)).toEqual({ id: '1', ok: true, data: { newWindow: false } });
    expect(openCommitDiffTab).toHaveBeenLastCalledWith(target, false);

    const inWindow = { id: '2', request: { ...request.request, newWindow: true } };
    expect(await dispatchRpcRequest(inWindow, adapters)).toEqual({ id: '2', ok: true, data: { newWindow: true } });
    expect(openCommitDiffTab).toHaveBeenLastCalledWith(target, true);
  });

  it('hands the shown file and the follow switch to the host, and ignores them where none listens', async () => {
    const followCommitDiff = vi.fn();
    const setDiffFollowing = vi.fn();
    const adapters = { followCommitDiff, setDiffFollowing } as unknown as RpcHostAdapters;
    const follow = { id: '3', request: { type: 'followCommitDiff' as const, target } };
    expect(await dispatchRpcRequest(follow, adapters)).toEqual({ id: '3', ok: true, data: null });
    expect(followCommitDiff).toHaveBeenCalledWith(target);
    const off = { id: '4', request: { type: 'setDiffFollowing' as const, following: false } };
    expect(await dispatchRpcRequest(off, adapters)).toEqual({ id: '4', ok: true, data: null });
    expect(setDiffFollowing).toHaveBeenCalledWith(false);
    expect((await dispatchRpcRequest(follow, {} as RpcHostAdapters)).ok).toBe(true);
  });

  it('says so where no tab can be opened, as in the sidebar', async () => {
    const response = await dispatchRpcRequest(request, {} as RpcHostAdapters);
    expect(response.ok).toBe(false);
  });
});

describe('the floating diff window', () => {
  it('stays whole inside a window that got smaller', () => {
    expect(fitBox({ left: 900, top: 700, width: 800, height: 500 }, 1000, 800)).toEqual({
      left: 192,
      top: 292,
      width: 800,
      height: 500,
    });
    // Larger than the window: it shrinks to fit, leaving a margin
    expect(fitBox({ left: -50, top: -50, width: 3000, height: 3000 }, 1000, 800)).toEqual({
      left: 8,
      top: 8,
      width: 984,
      height: 784,
    });
    // Never smaller than can be used, unless the window itself is smaller
    expect(fitBox({ left: 10, top: 10, width: 50, height: 50 }, 1000, 800)).toMatchObject({ width: 360, height: 220 });
    expect(fitBox({ left: 10, top: 10, width: 50, height: 50 }, 300, 200)).toMatchObject({ width: 284, height: 184 });
  });
});
