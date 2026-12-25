import { beforeEach, describe, expect, it } from 'vitest';
import type { DiffDocument, HostEventEnvelope, RepoInfo, RepoStatus, WebviewRequest } from '../src/shared/protocol';
import type { GitBridge } from '../src/webview/bridge/vscodeBridge';
import { resetRepoStoreForTest, setBridgeForTest, useRepoStore } from '../src/webview/store/repoStore';

const status = (repoRoot: string, paths: string[]): RepoStatus => ({
  repoRoot,
  repoName: repoRoot,
  branch: { name: 'main', oid: 'abc1234', upstream: null, ahead: 0, behind: 0, detached: false, unborn: false },
  files: paths.map((path) => ({
    path,
    indexStatus: '.',
    worktreeStatus: 'M',
    stageState: 'unstaged',
    displayStatus: 'modified',
  })),
});

const diff = (path: string): DiffDocument => ({
  path,
  kind: 'text',
  leftContent: 'a\n',
  rightContent: 'b\n',
  leftSize: 2,
  rightSize: 2,
  hunks: [],
  wordDiffSkipped: false,
  lineEnding: '\n',
  editable: true,
});

/** A host whose answers about the status can be held back */
function fakeHost(files: Record<string, string[]>) {
  let emit: (evt: HostEventEnvelope) => void = () => undefined;
  const held: Array<() => void> = [];
  const host = {
    repos: Object.keys(files).map((r): RepoInfo => ({ repoRoot: r, repoName: r })),
    hold: false,
    release: () => held.splice(0).forEach((go) => go()),
    emit: (evt: HostEventEnvelope) => emit(evt),
  };
  setBridgeForTest({
    onSnapshot: () => () => undefined,
    onHostEvent: (listener: (evt: HostEventEnvelope) => void) => {
      emit = listener;
      return () => undefined;
    },
    listRepos: async () => host.repos,
    getRepoStatus: async (root: string) => {
      if (host.hold) {
        await new Promise<void>((resolve) => held.push(resolve));
      }
      return status(root, files[root] ?? []);
    },
    loadFileDiff: async (_root: string, path: string) => diff(path),
    getRecentCommitMessages: async () => [],
    request: async (_request: WebviewRequest) => null,
  } as unknown as GitBridge);
  return host;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('changing repository', () => {
  beforeEach(() => resetRepoStoreForTest());

  it('opens the file that was asked for, even while the other repository is being read', async () => {
    const host = fakeHost({ '/one': ['1.ts'], '/two': ['first.ts', 'wanted.ts'] });
    await useRepoStore.getState().init();
    expect(useRepoStore.getState().selectedPath).toBe('1.ts');

    host.hold = true;
    void useRepoStore.getState().refreshStatus(true, true);
    host.emit({ event: 'focusFile', repoRoot: '/two', path: 'wanted.ts' });
    await settle();
    host.hold = false;
    host.release();
    await settle();

    expect(useRepoStore.getState().status?.repoRoot).toBe('/two');
    expect(useRepoStore.getState().selectedPath).toBe('wanted.ts');
  });

  it('notices a repository that was made after the view opened', async () => {
    const host = fakeHost({ '/late': ['a.ts'] });
    const { repos } = host;
    host.repos = [];
    await useRepoStore.getState().init();
    expect(useRepoStore.getState().activeRepoRoot).toBeNull();
    host.repos = repos;
    host.emit({ event: 'refreshRequested' });
    await settle();
    expect(useRepoStore.getState().activeRepoRoot).toBe('/late');
  });
});
