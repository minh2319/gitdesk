import { create } from 'zustand';
import type {
  CommitFileChange,
  CommitWarning,
  Contributor,
  DiffDocument,
  FixupResult,
  FixupTarget,
  GitStashEntry,
  HunkBaseline,
  LineSelection,
  PatchSource,
  PullStrategy,
  PushPlan,
  PushTarget,
  RebaseRunResult,
  RemoteInfo,
  SnapshotEntry,
  StaleBranch,
  TagRemotes,
  WebLinkTarget,
  WhitespaceMode,
  WorktreeInfo,
} from '../../shared/protocol';
import { copyText } from '../lib/copyText';
import { describeShortcut } from '../lib/platform';
import { formatError, getBridge, useRepoStore, type UndoOffer } from './repoStore';

/** Selected lines of the open diff, and the texts they were selected in */
export interface FixupChange {
  path: string;
  origPath?: string;
  selection: LineSelection;
  whitespaceMode: WhitespaceMode;
  expected?: HunkBaseline;
}

export type ActionDialog =
  | { kind: 'fixup'; change: FixupChange; targets: FixupTarget[] }
  | { kind: 'pull'; reason: 'diverged' | 'localChanges' }
  | { kind: 'push'; plan: PushPlan; notice?: string }
  | { kind: 'switchBlocked'; branch: string; isRemote: boolean }
  | { kind: 'renameBranch'; name: string }
  | { kind: 'createTag'; hash: string; shortHash: string; subject: string }
  | { kind: 'pushTag'; name: string; remotes: TagRemotes }
  /** Renames the list, or with null makes a new one out of the paths */
  | { kind: 'changelist'; name: string | null; paths: string[] }
  | { kind: 'deleteUnmerged'; name: string }
  | { kind: 'deleteRemoteBranch'; name: string }
  | { kind: 'addWorktree'; branch?: string; mainFolder: string }
  | { kind: 'removeWorktree'; worktree: WorktreeInfo; isDirty: boolean }
  | { kind: 'remotes'; remotes: RemoteInfo[] }
  | { kind: 'upstream'; branch: string; upstream?: string }
  | { kind: 'cleanUp'; branches: StaleBranch[] }
  | { kind: 'contributors'; people: Contributor[] }
  | { kind: 'renameStash'; stash: GitStashEntry }
  | { kind: 'commitWarnings'; warnings: CommitWarning[]; push: boolean };

const NO_SNAPSHOT = { snapshotFiles: [], snapshotFile: null, snapshotDiff: null };

/** Actions that may need an answer from the user halfway, and the recovery points behind Undo. */
interface ActionStoreState {
  dialog: ActionDialog | null;
  busy: boolean;
  snapshots: SnapshotEntry[];
  snapshotId: string | null;
  snapshotFiles: CommitFileChange[];
  snapshotFile: string | null;
  snapshotDiff: DiffDocument | null;
  worktrees: WorktreeInfo[];

  openDialog: (dialog: ActionDialog) => void;
  closeDialog: () => void;
  commit: (push: boolean, skipChecks?: boolean) => Promise<void>;
  pull: (strategy?: PullStrategy) => Promise<void>;
  openPushDialog: (remote?: string, notice?: string) => Promise<void>;
  push: (target: PushTarget) => Promise<void>;
  switchBranch: (branch: string, isRemote: boolean, carryChanges?: boolean) => Promise<boolean>;
  mergeBranch: (branch: string) => Promise<void>;
  rebaseBranch: (onto: string) => Promise<void>;
  renameBranch: (name: string, newName: string) => Promise<void>;
  deleteBranch: (name: string, force: boolean) => Promise<void>;
  /** Deletes it on the remote, for everyone; ask first */
  deleteRemoteBranch: (name: string) => Promise<void>;
  loadWorktrees: () => Promise<void>;
  /** For a branch that exists, or without one for a new branch */
  openWorktreeDialog: (branch?: string) => Promise<void>;
  addWorktree: (path: string, branch: string, isNew: boolean) => Promise<void>;
  openWorktree: (path: string) => Promise<void>;
  removeWorktree: (worktree: WorktreeInfo, force: boolean) => Promise<void>;
  openRemotesDialog: () => Promise<void>;
  addRemote: (name: string, url: string) => Promise<void>;
  removeRemote: (name: string) => Promise<void>;
  setUpstream: (branch: string, upstream: string | null) => Promise<void>;
  openCleanUpDialog: () => Promise<void>;
  /** Also those that are not merged; ask first */
  deleteBranches: (names: string[]) => Promise<void>;
  openContributorsDialog: () => Promise<void>;
  renameStash: (stash: GitStashEntry, message: string) => Promise<void>;
  /** Shows what a branch changed since it parted from the current one */
  compareWithCurrent: (hash: string) => Promise<void>;
  copyPatch: (source: PatchSource) => Promise<void>;
  savePatch: (source: PatchSource, fileName: string) => Promise<void>;
  createTag: (name: string, hash: string, message: string) => Promise<void>;
  deleteTag: (name: string) => Promise<void>;
  /** Asks where to push the tag: others see it at once, and it may start a release */
  openPushTagDialog: (name: string) => Promise<void>;
  pushTag: (name: string, remote: string) => Promise<void>;
  openWebLink: (target: WebLinkTarget) => Promise<void>;
  copyWebLink: (target: WebLinkTarget) => Promise<void>;
  /** Looks up which commits the selected lines belong to and asks which one to change */
  openFixupDialog: (selection: LineSelection) => Promise<void>;
  fixup: (change: FixupChange, target: FixupTarget) => Promise<void>;
  undo: (offer: UndoOffer) => Promise<void>;
  restore: (id: string, paths?: string[]) => Promise<void>;
  createRecoveryPoint: (label: string) => Promise<void>;
  loadSnapshots: () => Promise<void>;
  selectSnapshot: (id: string) => Promise<void>;
  selectSnapshotFile: (path: string) => Promise<void>;
}

const repo = () => useRepoStore.getState();

export const useActionStore = create<ActionStoreState>((set, get) => {
  /** Shows everything an action may have changed */
  async function refreshAll(): Promise<void> {
    await repo().refreshStatus(true);
    if (repo().branches.length > 0) {
      void repo().loadBranches();
    }
    void get().loadWorktrees();
    if (repo().activeTab === 'log') {
      await repo().loadGitLog(true, true);
    } else if (repo().activeTab === 'stash') {
      await repo().loadStashes();
    }
    void repo().loadRecentCommitMessages();
  }

  async function showResult(result: RebaseRunResult): Promise<void> {
    repo().showToast(result.status === 'completed' ? 'success' : 'info', result.message);
    await refreshAll();
    const conflict = repo().status?.files.find((f) => f.stageState === 'conflicted');
    if (result.status === 'conflict' && conflict && repo().surface === 'diff') {
      repo().setActiveTab('diff');
      await repo().requestSelectFile(conflict.path);
    }
  }

  /** Changes nothing in the repository, so nothing has to be read again */
  async function justRead(action: (repoRoot: string) => Promise<unknown>): Promise<void> {
    const repoRoot = repo().activeRepoRoot;
    if (!repoRoot) {
      return;
    }
    try {
      await action(repoRoot);
    } catch (err) {
      const { text, detail } = formatError(err);
      repo().showToast('error', text, detail === text ? undefined : detail);
    }
  }

  /**
   * Runs one action at a time and reports its outcome. Error codes listed in `questions` open a
   * dialog instead of failing.
   */
  async function run(
    what: string,
    action: (repoRoot: string) => Promise<void>,
    questions: Record<string, () => ActionDialog | Promise<void>> = {},
  ): Promise<boolean> {
    const repoRoot = repo().activeRepoRoot;
    if (!repoRoot || get().busy) {
      return false;
    }
    set({ busy: true });
    try {
      await action(repoRoot);
      return true;
    } catch (err) {
      const question = questions[(err as { code?: string }).code ?? ''];
      if (question) {
        const answer = await question();
        if (answer) {
          set({ dialog: answer });
        }
        return false;
      }
      const { text, detail } = formatError(err);
      await refreshAll();
      repo().showToast('error', `${what} failed: ${text}`, detail === text ? undefined : detail);
      return false;
    } finally {
      set({ busy: false });
      useRepoStore.setState({ remoteBusy: null });
    }
  }

  return {
    dialog: null,
    busy: false,
    snapshots: [],
    snapshotId: null,
    ...NO_SNAPSHOT,
    worktrees: [],

    openDialog: (dialog) => set({ dialog }),
    closeDialog: () => set({ dialog: null }),

    commit: async (push, skipChecks = false) => {
      const repoRoot = repo().activeRepoRoot;
      if (!repoRoot || repo().committing) {
        return;
      }
      set({ dialog: null });
      if (!skipChecks) {
        // A check that cannot run must not stand in the way of committing
        const warnings = await getBridge()
          .request<CommitWarning[]>({ type: 'checkCommit', repoRoot })
          .catch(() => []);
        if (warnings.length > 0) {
          set({ dialog: { kind: 'commitWarnings', warnings, push } });
          return;
        }
      }
      await (push ? repo().submitCommitAndPush() : repo().submitCommit());
    },

    pull: async (strategy) => {
      set({ dialog: null });
      useRepoStore.setState({ remoteBusy: 'pull' });
      await run(
        'Pull',
        async (repoRoot) =>
          showResult(await getBridge().request<RebaseRunResult>({ type: 'pull', repoRoot, strategy })),
        {
          PULL_DIVERGED: () => ({ kind: 'pull', reason: 'diverged' }),
          PULL_LOCAL_CHANGES: () => ({ kind: 'pull', reason: 'localChanges' }),
        },
      );
    },

    openPushDialog: async (remote, notice) => {
      const repoRoot = repo().activeRepoRoot;
      if (!repoRoot) {
        return;
      }
      try {
        const plan = await getBridge().request<PushPlan>({ type: 'getPushPlan', repoRoot, remote });
        set({ dialog: { kind: 'push', plan, notice } });
      } catch (err) {
        repo().showToast('error', formatError(err).text);
      }
    },

    push: async (target) => {
      const replan = (notice: string) => async () => {
        await getBridge()
          .request({ type: 'fetch', repoRoot: repo().activeRepoRoot! })
          .catch(() => undefined);
        await get().openPushDialog(target.remote, notice);
      };
      useRepoStore.setState({ remoteBusy: 'push' });
      await run(
        'Push',
        async (repoRoot) => {
          await getBridge().request({ type: 'push', repoRoot, target });
          set({ dialog: null });
          repo().showToast('success', `Pushed to ${target.remote}/${target.remoteBranch}`);
          await refreshAll();
        },
        {
          PUSH_REJECTED: replan('Nothing was pushed: the remote has commits you do not have yet.'),
          PUSH_LEASE_STALE: replan(
            'Nothing was overwritten: someone pushed new commits since you opened this.',
          ),
        },
      );
    },

    switchBranch: (branch, isRemote, carryChanges = false) => {
      set({ dialog: null });
      return run(
        'Switch branch',
        async (repoRoot) =>
          showResult(
            await getBridge().request<RebaseRunResult>({
              type: 'switchBranch',
              repoRoot,
              branch,
              isRemote,
              carryChanges,
            }),
          ),
        { LOCAL_CHANGES: () => ({ kind: 'switchBlocked', branch, isRemote }) },
      );
    },

    mergeBranch: async (branch) => {
      await run('Merge', async (repoRoot) =>
        showResult(await getBridge().request<RebaseRunResult>({ type: 'mergeBranch', repoRoot, branch })),
      );
    },

    rebaseBranch: async (onto) => {
      await run('Rebase', async (repoRoot) =>
        showResult(await getBridge().request<RebaseRunResult>({ type: 'rebaseBranch', repoRoot, onto })),
      );
    },

    renameBranch: async (name, newName) => {
      await run('Rename', async (repoRoot) => {
        await getBridge().request({ type: 'renameBranch', repoRoot, name, newName });
        set({ dialog: null });
        repo().showToast('success', `Renamed ${name} to ${newName}`);
        await refreshAll();
      });
    },

    deleteBranch: async (name, force) => {
      set({ dialog: null });
      await run(
        'Delete branch',
        async (repoRoot) => {
          await getBridge().request({ type: 'deleteBranch', repoRoot, name, force });
          repo().showToast('success', `Deleted ${name}`);
          await refreshAll();
        },
        { BRANCH_NOT_MERGED: () => ({ kind: 'deleteUnmerged', name }) },
      );
    },

    deleteRemoteBranch: async (name) => {
      set({ dialog: null });
      useRepoStore.setState({ remoteBusy: 'push' });
      await run('Delete remote branch', async (repoRoot) => {
        const hash = await getBridge().request<string>({ type: 'deleteRemoteBranch', repoRoot, name });
        repo().showToast('success', `Deleted ${name} (it was at ${hash.slice(0, 7)})`);
        await refreshAll();
      });
    },

    loadWorktrees: async () => {
      const repoRoot = repo().activeRepoRoot;
      const worktrees = repoRoot
        ? await getBridge()
            .request<WorktreeInfo[] | null>({ type: 'listWorktrees', repoRoot })
            .catch(() => null)
        : null;
      if (repo().activeRepoRoot === repoRoot) {
        set({ worktrees: worktrees ?? [] });
      }
    },

    openWorktreeDialog: async (branch) => {
      await get().loadWorktrees();
      const own = branch && get().worktrees.find((w) => w.branch === branch && !w.isMissing);
      if (own) {
        await get().openWorktree(own.path);
        return;
      }
      const mainFolder = get().worktrees.find((w) => w.isMain)?.path ?? repo().activeRepoRoot;
      if (mainFolder) {
        set({ dialog: { kind: 'addWorktree', branch, mainFolder } });
      }
    },

    addWorktree: async (path, branch, isNew) => {
      await run('Create worktree', async (repoRoot) => {
        const folder = await getBridge().request<string>({ type: 'addWorktree', repoRoot, path, branch, isNew });
        set({ dialog: null });
        repo().showToast('success', `Created ${folder}`);
        await refreshAll();
        await getBridge().request({ type: 'openWorktree', repoRoot, path: folder });
      });
    },

    openWorktree: async (path) => {
      await justRead((repoRoot) => getBridge().request({ type: 'openWorktree', repoRoot, path }));
    },

    removeWorktree: async (worktree, force) => {
      set({ dialog: null });
      await run(
        'Remove worktree',
        async (repoRoot) => {
          await getBridge().request({ type: 'removeWorktree', repoRoot, path: worktree.path, force });
          repo().showToast('success', `Removed ${worktree.name}`);
          await refreshAll();
        },
        { WORKTREE_DIRTY: () => ({ kind: 'removeWorktree', worktree, isDirty: true }) },
      );
    },

    openRemotesDialog: async () => {
      await justRead(async (repoRoot) => {
        const remotes = await getBridge().request<RemoteInfo[]>({ type: 'listRemotes', repoRoot });
        set({ dialog: { kind: 'remotes', remotes } });
      });
    },

    addRemote: async (name, url) => {
      const isAdded = await run('Add remote', async (repoRoot) => {
        await getBridge().request({ type: 'addRemote', repoRoot, name, url });
        set({ dialog: null });
      });
      if (isAdded) {
        useRepoStore.setState({ remoteBusy: 'fetch' });
        await run(`Added ${name}, but fetching from it`, async (repoRoot) => {
          await getBridge().request({ type: 'fetch', repoRoot, remote: name });
          repo().showToast('success', `Added ${name} and fetched its branches`);
          await refreshAll();
        });
      }
    },

    removeRemote: async (name) => {
      await run('Remove remote', async (repoRoot) => {
        await getBridge().request({ type: 'removeRemote', repoRoot, name });
        set({ dialog: null });
        repo().showToast('success', `Removed ${name}`);
        await refreshAll();
      });
    },

    setUpstream: async (branch, upstream) => {
      await run('Set upstream', async (repoRoot) => {
        await getBridge().request({ type: 'setUpstream', repoRoot, branch, upstream });
        set({ dialog: null });
        repo().showToast('success', upstream ? `${branch} now follows ${upstream}` : `${branch} follows no branch now`);
        await refreshAll();
      });
    },

    openCleanUpDialog: async () => {
      await justRead(async (repoRoot) => {
        const branches = await getBridge().request<StaleBranch[]>({ type: 'listStaleBranches', repoRoot });
        set({ dialog: { kind: 'cleanUp', branches } });
      });
    },

    deleteBranches: async (names) => {
      set({ dialog: null });
      let deleted = 0;
      const isDone = await run('Delete branches', async (repoRoot) => {
        for (const name of names) {
          await getBridge().request({ type: 'deleteBranch', repoRoot, name, force: true });
          deleted += 1;
        }
        await refreshAll();
      });
      if (isDone) {
        repo().showToast(
          'success',
          names.length === 1 ? `Deleted ${names[0]}` : `Deleted ${deleted} branches. Recovery can bring them back.`,
        );
        if (names.length > 1) {
          // Undo would bring back only the last one
          useRepoStore.setState((s) => ({ toast: s.toast && { ...s.toast, undo: undefined } }));
        }
      }
    },

    openContributorsDialog: async () => {
      await justRead(async (repoRoot) => {
        const people = await getBridge().request<Contributor[]>({ type: 'listContributors', repoRoot });
        set({ dialog: { kind: 'contributors', people } });
      });
    },

    renameStash: async (stash, message) => {
      await run('Rename stash', async (repoRoot) => {
        await getBridge().request({
          type: 'renameStash',
          repoRoot,
          stashRef: stash.ref,
          message,
          expectedHash: stash.hash,
        });
        set({ dialog: null });
        repo().showToast('success', 'Renamed the stash');
        await refreshAll();
      });
    },

    compareWithCurrent: async (hash) => {
      const head = repo().status?.branch.oid;
      if (head) {
        await repo().openGitLogPanel(undefined, { kind: 'compare', from: head, to: hash });
      }
    },

    copyPatch: async (source) => {
      await justRead(async (repoRoot) => {
        await copyText(await getBridge().request<string>({ type: 'createPatch', repoRoot, source }));
        repo().showToast('info', 'Copied as a patch');
      });
    },

    savePatch: async (source, fileName) => {
      await justRead(async (repoRoot) => {
        if (await getBridge().request<boolean>({ type: 'savePatch', repoRoot, source, fileName })) {
          repo().showToast('success', 'Saved the patch');
        }
      });
    },

    createTag: async (name, hash, message) => {
      await run('Create tag', async (repoRoot) => {
        await getBridge().request({ type: 'createTag', repoRoot, name, hash, message });
        set({ dialog: null });
        repo().showToast('success', `Created tag ${name}`);
        await refreshAll();
      });
    },

    deleteTag: async (name) => {
      await run('Delete tag', async (repoRoot) => {
        await getBridge().request({ type: 'deleteTag', repoRoot, name });
        repo().showToast('success', `Deleted tag ${name} on this computer`);
        await refreshAll();
      });
    },

    openPushTagDialog: async (name) => {
      await run('Push tag', async (repoRoot) => {
        const remotes = await getBridge().request<TagRemotes>({ type: 'getTagRemotes', repoRoot });
        set({ dialog: { kind: 'pushTag', name, remotes } });
      });
    },

    pushTag: async (name, remote) => {
      useRepoStore.setState({ remoteBusy: 'push' });
      await run('Push tag', async (repoRoot) => {
        await getBridge().request({ type: 'pushTag', repoRoot, name, remote });
        set({ dialog: null });
        repo().showToast('success', `Pushed tag ${name} to ${remote}`);
      });
    },

    openWebLink: async (target) => {
      await justRead((repoRoot) => getBridge().request({ type: 'openWebLink', repoRoot, target }));
    },

    copyWebLink: async (target) => {
      await justRead(async (repoRoot) => {
        await copyText(await getBridge().request<string>({ type: 'getWebLink', repoRoot, target }));
        repo().showToast('info', 'Copied link');
      });
    },

    openFixupDialog: async (selection) => {
      const { diffDoc, hasUnsavedChanges, whitespaceMode } = repo();
      if (!diffDoc) {
        return;
      }
      if (hasUnsavedChanges) {
        repo().showToast(
          'info',
          `Save the file (${describeShortcut('Mod+S')}) before adding parts of it to a commit.`,
        );
        return;
      }
      const change: FixupChange = {
        path: diffDoc.path,
        origPath: diffDoc.origPath,
        selection,
        whitespaceMode,
        expected:
          diffDoc.indexContent === undefined
            ? undefined
            : {
                head: diffDoc.leftContent,
                index: diffDoc.indexContent,
                working: diffDoc.rightContent,
              },
      };
      await run('Finding the commit', async (repoRoot) => {
        const targets = await getBridge().request<FixupTarget[]>({
          type: 'findFixupTargets',
          repoRoot,
          ...change,
        });
        if (targets.length === 0) {
          repo().showToast('info', 'No earlier commit wrote these lines.');
          return;
        }
        set({ dialog: { kind: 'fixup', change, targets } });
      });
    },

    fixup: async (change, target) => {
      set({ dialog: null });
      await run('Adding to the commit', async (repoRoot) => {
        await getBridge().request<FixupResult>({
          type: 'fixupCommit',
          repoRoot,
          ...change,
          hash: target.hash,
        });
        repo().showToast('success', `Added to ${target.shortHash} "${target.subject}"`);
        await refreshAll();
      });
    },

    undo: async (offer) => {
      if (offer.repoRoot !== repo().activeRepoRoot) {
        repo().showToast('info', 'Switch back to that repository to undo this.');
        return;
      }
      const done = await run('Undo', async (repoRoot) => {
        await getBridge().request({ type: 'restoreSnapshot', repoRoot, id: offer.id });
        repo().showToast('success', 'Undone');
        await refreshAll();
      });
      if (done && offer.commitMessage && !repo().commitMessage.trim()) {
        repo().setCommitMessage(offer.commitMessage);
      }
    },

    restore: async (id, paths) => {
      await run('Restore', async (repoRoot) => {
        await getBridge().request({ type: 'restoreSnapshot', repoRoot, id, paths });
        repo().showToast(
          'success',
          paths ? `Restored ${paths.length === 1 ? paths[0] : `${paths.length} files`}` : 'Restored',
        );
        await refreshAll();
      });
    },

    createRecoveryPoint: async (label) => {
      await run('Recovery point', async (repoRoot) => {
        await getBridge().request({
          type: 'createSnapshot',
          repoRoot,
          label: label.trim() || 'Manual recovery point',
        });
        await get().loadSnapshots();
      });
    },

    loadSnapshots: async () => {
      const repoRoot = repo().activeRepoRoot;
      if (!repoRoot) {
        return;
      }
      try {
        const snapshots = await getBridge().request<SnapshotEntry[]>({ type: 'listSnapshots', repoRoot });
        if (repo().activeRepoRoot !== repoRoot) {
          return;
        }
        set({ snapshots });
        const id = snapshots.find((s) => s.id === get().snapshotId)?.id ?? snapshots[0]?.id;
        if (id) {
          await get().selectSnapshot(id);
        } else {
          set({ snapshotId: null, ...NO_SNAPSHOT });
        }
      } catch (err) {
        repo().showToast('error', `Failed to list recovery points: ${formatError(err).text}`);
      }
    },

    selectSnapshot: async (id) => {
      const repoRoot = repo().activeRepoRoot;
      if (!repoRoot) {
        return;
      }
      const isSame = get().snapshotId === id;
      set({ snapshotId: id, ...(isSame ? {} : NO_SNAPSHOT) });
      try {
        const files = await getBridge().request<CommitFileChange[]>({
          type: 'getSnapshotFiles',
          repoRoot,
          id,
        });
        if (repo().activeRepoRoot !== repoRoot || get().snapshotId !== id) {
          return;
        }
        // Files the action was about come first: that is what people look for
        const own = new Set(get().snapshots.find((s) => s.id === id)?.paths);
        files.sort((a, b) => Number(own.has(b.path)) - Number(own.has(a.path)));
        set({ snapshotFiles: files });
        const file = files.find((f) => f.path === get().snapshotFile) ?? files[0];
        if (file) {
          await get().selectSnapshotFile(file.path);
        } else {
          set({ snapshotFile: null, snapshotDiff: null });
        }
      } catch (err) {
        repo().showToast('error', `Failed to read recovery point: ${formatError(err).text}`);
      }
    },

    selectSnapshotFile: async (path) => {
      const repoRoot = repo().activeRepoRoot;
      const id = get().snapshotId;
      if (!repoRoot || !id) {
        return;
      }
      set({ snapshotFile: path });
      try {
        const doc = await getBridge().request<DiffDocument>({
          type: 'loadSnapshotFileDiff',
          repoRoot,
          id,
          path,
          whitespaceMode: repo().whitespaceMode,
        });
        if (get().snapshotId === id && get().snapshotFile === path) {
          set({ snapshotDiff: doc });
        }
      } catch (err) {
        repo().showToast('error', `Failed to load file: ${formatError(err).text}`);
      }
    },
  };
});

// Every refresh replaces `status`, so the recovery list follows whatever happens to the repository
useRepoStore.subscribe((state, previous) => {
  if (state.activeRepoRoot !== previous.activeRepoRoot) {
    useActionStore.setState({ dialog: null, snapshots: [], snapshotId: null, ...NO_SNAPSHOT });
  }
  const isOpen = state.activeTab === 'recovery' && state.status !== null;
  if (isOpen && (previous.activeTab !== 'recovery' || state.status !== previous.status)) {
    void useActionStore.getState().loadSnapshots();
  }
});
