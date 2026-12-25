import type {
  Changelist,
  CommitDiffTarget,
  LogTarget,
  Preferences,
  RepoInfo,
  RpcRequestEnvelope,
  RpcResponseEnvelope,
  WebviewRequest,
} from '../../shared/protocol';
import { getFileBlame } from '../git/gitBlame';
import {
  cherryPickCommit,
  checkoutCommit,
  createBranchAtCommit,
  getCommitDetail,
  getCommitRange,
  getGitLog,
  loadCommitFileDiff,
  loadCompareWithBranchDiff,
  loadCompareWithLocalDiff,
  resetToCommit,
  revertCommit,
} from '../git/gitLog';
import {
  abortRebase,
  continueRebase,
  getRebasePlan,
  runInteractiveRebase,
} from '../git/gitRebase';
import {
  applyStash,
  createStash,
  dropStash,
  getStashFiles,
  listStashes,
  loadStashFileDiff,
  popStash,
  renameStash,
} from '../git/gitStash';
import {
  deleteBranch,
  deleteRemoteBranch,
  getPushPlan,
  listBranches,
  mergeBranch,
  pullRemote,
  pushRemote,
  rebaseBranch,
  renameBranch,
} from '../git/gitBranch';
import {
  getSnapshotFiles,
  listSnapshots,
  loadSnapshotFileDiff,
  restoreSnapshot,
  runWithSnapshot,
} from '../git/gitSafety';
import { createTag, deleteTag, getTagRemotes, listTags, pushTag } from '../git/gitTag';
import { addRemote, listRemotes, listStaleBranches, removeRemote, setUpstream } from '../git/gitRemote';
import { addWorktree, getWorktreeFolder, listWorktrees, removeWorktree } from '../git/gitWorktree';
import { listContributors } from '../git/gitContributors';
import { applyPatch, createPatch } from '../git/gitPatch';
import { getWebLink, getWebSite } from '../git/webLinks';
import { checkCommit } from '../git/commitChecks';
import {
  abortGitOperation,
  addToGitignore,
  applyLines,
  commit,
  commitAndPush,
  continueGitOperation,
  createBranch,
  discardFile,
  discardFiles,
  fetchRemote,
  getLastCommitMessage,
  getRecentCommitMessages,
  resolveConflictUsingSide,
  resolveMergeConflict,
  skipGitOperation,
  stageFiles,
  stageHunk,
  switchBranch,
  unstageFiles,
  unstageHunk,
  writeWorkingFile,
} from '../git/gitOps';
import { suggestCommitMessage } from '../git/commitSuggest';
import { GitError } from '../git/gitRunner';
import { findFixupTargets, fixupCommit } from '../git/gitFixup';
import { getRepoStatus, loadFileDiff, loadMergeConflict } from '../git/gitStatus';

export interface RpcHostAdapters {
  listRepos: () => Promise<RepoInfo[]>;
  openInEditor: (repoRoot: string, relPath: string, line: number) => Promise<void>;
  openFileDiff: (repoRoot: string, relPath: string, preserveFocus?: boolean) => Promise<void>;
  openGitLogPanel: (repoRoot: string, pathFilter?: string, target?: LogTarget) => Promise<void>;
  openStashPanel: (repoRoot: string) => Promise<void>;
  openRecoveryPanel: (repoRoot: string) => Promise<void>;
  /** Only where a separate editor tab can be opened */
  /** Says whether the tab went into a window of its own */
  openCommitDiffTab?: (target: CommitDiffTarget, newWindow: boolean) => Promise<{ newWindow: boolean }>;
  followCommitDiff?: (target: CommitDiffTarget) => void;
  setDiffFollowing?: (following: boolean) => void;
  loadPreferences: () => Preferences;
  loadChangelists: (repoRoot: string) => Changelist[];
  saveChangelists: (repoRoot: string, changelists: Changelist[]) => Promise<void>;
  savePreferences: (changed: Preferences) => Promise<void>;
  revealInOS: (repoRoot: string, relPath: string) => Promise<void>;
  /** Opens a page in the browser of the user */
  openExternal: (url: string) => Promise<void>;
  revealSidebar: () => Promise<void>;
  openFolder: () => Promise<void>;
  openInNewWindow: (folder: string) => Promise<void>;
  /** Asks for a folder if there are several. False when the user picked none. */
  initRepository: () => Promise<boolean>;
  /** Asks where to save it. False when the user did not say. */
  saveTextFile: (repoRoot: string, fileName: string, text: string) => Promise<boolean>;
  completeWithAi?: (prompt: string) => Promise<string | null>;
}

async function handleRequest(request: WebviewRequest, adapters: RpcHostAdapters): Promise<unknown> {
  switch (request.type) {
    case 'listRepos':
      return adapters.listRepos();
    case 'getRepoStatus':
      return getRepoStatus(request.repoRoot);
    case 'loadFileDiff':
      return loadFileDiff(request.repoRoot, request.path, {
        origPath: request.origPath,
        whitespaceMode: request.whitespaceMode,
        isUntracked: request.isUntracked,
      });
    case 'loadMergeConflict':
      return loadMergeConflict(request.repoRoot, request.path);
    case 'resolveMergeConflict':
      await resolveMergeConflict(
        request.repoRoot,
        request.path,
        request.content,
        request.lineEnding,
        request.deleteFile,
      );
      return null;
    case 'resolveConflictUsingSide':
      await resolveConflictUsingSide(request.repoRoot, request.path, request.side);
      return null;
    case 'stageFiles':
      await stageFiles(request.repoRoot, request.paths);
      return null;
    case 'unstageFiles':
      await unstageFiles(request.repoRoot, request.paths);
      return null;
    case 'stageHunk':
      await stageHunk(
        request.repoRoot,
        request.path,
        request.hunkIndex,
        request.whitespaceMode,
        request.origPath,
        request.expected,
      );
      return null;
    case 'unstageHunk':
      await unstageHunk(
        request.repoRoot,
        request.path,
        request.hunkIndex,
        request.whitespaceMode,
        request.origPath,
        request.expected,
      );
      return null;
    case 'discardFile':
      await discardFile(request.repoRoot, request.path, request.isUntracked, request.origPath);
      return null;
    case 'discardFiles':
      await discardFiles(request.repoRoot, request.items);
      return null;
    case 'addToGitignore':
      return addToGitignore(request.repoRoot, request.pattern);
    case 'commit':
      return commit(request.repoRoot, request.message, request.amend);
    case 'commitAndPush':
      return commitAndPush(request.repoRoot, request.message, request.amend);
    case 'getLastCommitMessage':
      return getLastCommitMessage(request.repoRoot);
    case 'getRecentCommitMessages':
      return getRecentCommitMessages(request.repoRoot, request.limit);
    case 'suggestCommitMessage':
      return suggestCommitMessage(request.repoRoot, adapters.completeWithAi, {
        variant: request.variant,
        avoid: request.avoid,
      });
    case 'writeWorkingFile':
      await writeWorkingFile(
        request.repoRoot,
        request.path,
        request.content,
        request.lineEnding,
        request.expectedContent,
      );
      return null;
    case 'listBranches':
      return listBranches(request.repoRoot);
    case 'switchBranch':
      return switchBranch(
        request.repoRoot,
        request.branch,
        request.isRemote,
        request.carryChanges,
      );
    case 'mergeBranch':
      return mergeBranch(request.repoRoot, request.branch);
    case 'rebaseBranch':
      return rebaseBranch(request.repoRoot, request.onto);
    case 'renameBranch':
      await renameBranch(request.repoRoot, request.name, request.newName);
      return null;
    case 'deleteBranch':
      await deleteBranch(request.repoRoot, request.name, request.force);
      return null;
    case 'deleteRemoteBranch':
      return deleteRemoteBranch(request.repoRoot, request.name);
    case 'setUpstream':
      await setUpstream(request.repoRoot, request.branch, request.upstream);
      return null;
    case 'listStaleBranches':
      return listStaleBranches(request.repoRoot);
    case 'listRemotes':
      return listRemotes(request.repoRoot);
    case 'addRemote':
      await addRemote(request.repoRoot, request.name, request.url);
      return null;
    case 'removeRemote':
      await removeRemote(request.repoRoot, request.name);
      return null;
    case 'listWorktrees':
      return listWorktrees(request.repoRoot);
    case 'addWorktree':
      return addWorktree(request.repoRoot, request.path, request.branch, request);
    case 'removeWorktree':
      await removeWorktree(request.repoRoot, request.path, request.force);
      return null;
    case 'openWorktree':
      await adapters.openInNewWindow(await getWorktreeFolder(request.repoRoot, request.path));
      return null;
    case 'listContributors':
      return listContributors(request.repoRoot);
    case 'createPatch':
      return createPatch(request.repoRoot, request.source);
    case 'savePatch':
      return adapters.saveTextFile(
        request.repoRoot,
        request.fileName,
        await createPatch(request.repoRoot, request.source),
      );
    case 'applyPatch':
      return applyPatch(request.repoRoot, request.patch);
    case 'createTag':
      await createTag(request.repoRoot, request.name, request.hash, request.message);
      return null;
    case 'deleteTag':
      await deleteTag(request.repoRoot, request.name);
      return null;
    case 'getTagRemotes':
      return getTagRemotes(request.repoRoot);
    case 'listTags':
      return listTags(request.repoRoot);
    case 'getWebSite':
      return getWebSite(request.repoRoot);
    case 'getWebLink':
      return getWebLink(request.repoRoot, request.target);
    case 'openWebLink':
      await adapters.openExternal(await getWebLink(request.repoRoot, request.target));
      return null;
    case 'pushTag':
      await pushTag(request.repoRoot, request.name, request.remote);
      return null;
    case 'getPushPlan':
      return getPushPlan(request.repoRoot, request.remote);
    case 'checkCommit':
      return checkCommit(request.repoRoot);
    case 'applyLines':
      await applyLines(
        request.repoRoot,
        request.path,
        request.action,
        request.selection,
        request.whitespaceMode,
        request.origPath,
        request.expected,
      );
      return null;
    case 'findFixupTargets':
      return findFixupTargets(request.repoRoot, request);
    case 'fixupCommit':
      return fixupCommit(request.repoRoot, request, request.hash);
    case 'createSnapshot':
      return null; // Storing it is all there is to do, and runWithSnapshot already has
    case 'listSnapshots':
      return listSnapshots(request.repoRoot);
    case 'getSnapshotFiles':
      return getSnapshotFiles(request.repoRoot, request.id);
    case 'loadSnapshotFileDiff':
      return loadSnapshotFileDiff(
        request.repoRoot,
        request.id,
        request.path,
        request.whitespaceMode,
      );
    case 'restoreSnapshot':
      await restoreSnapshot(request.repoRoot, request.id, request.paths);
      return null;
    case 'createBranch':
      await createBranch(request.repoRoot, request.name, request.checkout);
      return null;
    case 'fetch':
      await fetchRemote(request.repoRoot, request.remote);
      return null;
    case 'pull':
      return pullRemote(request.repoRoot, request.strategy);
    case 'push':
      await pushRemote(request.repoRoot, request.target);
      return null;
    case 'getGitLog':
      return getGitLog(request.repoRoot, request.query);
    case 'getCommitRange':
      return getCommitRange(request.repoRoot, request.from, request.to, request.sinceFork);
    case 'getCommitDetail':
      return getCommitDetail(request.repoRoot, request.hash);
    case 'loadCommitFileDiff':
      return loadCommitFileDiff(
        request.repoRoot,
        request.hash,
        request.parentHash,
        request.path,
        request.origPath,
        request.whitespaceMode,
      );
    case 'loadCompareWithLocalDiff':
      return loadCompareWithLocalDiff(
        request.repoRoot,
        request.hash,
        request.path,
        request.whitespaceMode,
      );
    case 'loadCompareWithBranchDiff':
      return loadCompareWithBranchDiff(
        request.repoRoot,
        request.branch,
        request.path,
        request.whitespaceMode,
      );
    case 'listStashes':
      return listStashes(request.repoRoot);
    case 'createStash':
      await createStash(request.repoRoot, request.message, request.includeUntracked, request.paths);
      return null;
    case 'getStashFiles':
      return getStashFiles(request.repoRoot, request.stashRef);
    case 'loadStashFileDiff':
      return loadStashFileDiff(
        request.repoRoot,
        request.stashRef,
        request.path,
        request.origPath,
        request.whitespaceMode,
      );
    case 'applyStash':
      return applyStash(request.repoRoot, request.stashRef, request.expectedHash);
    case 'popStash':
      return popStash(request.repoRoot, request.stashRef, request.expectedHash);
    case 'dropStash':
      await dropStash(request.repoRoot, request.stashRef, request.expectedHash);
      return null;
    case 'renameStash':
      await renameStash(request.repoRoot, request.stashRef, request.message, request.expectedHash);
      return null;
    case 'getRebasePlan':
      return getRebasePlan(request.repoRoot, request.ontoHash);
    case 'runInteractiveRebase':
      return runInteractiveRebase(request.repoRoot, request.ontoHash, request.items);
    case 'continueRebase':
      return continueRebase(request.repoRoot);
    case 'abortRebase':
      await abortRebase(request.repoRoot);
      return null;
    case 'getFileBlame':
      return getFileBlame(request.repoRoot, request.path);
    case 'continueGitOperation':
      return continueGitOperation(request.repoRoot);
    case 'skipGitOperation':
      return skipGitOperation(request.repoRoot);
    case 'abortGitOperation':
      await abortGitOperation(request.repoRoot);
      return null;
    case 'cherryPickCommit':
      return cherryPickCommit(request.repoRoot, request.hash);
    case 'revertCommit':
      return revertCommit(request.repoRoot, request.hash);
    case 'resetToCommit':
      await resetToCommit(request.repoRoot, request.hash, request.mode);
      return null;
    case 'checkoutCommit':
      await checkoutCommit(request.repoRoot, request.hash);
      return null;
    case 'createBranchAtCommit':
      await createBranchAtCommit(request.repoRoot, request.name, request.hash);
      return null;
    case 'openGitLogPanel':
      await adapters.openGitLogPanel(request.repoRoot, request.pathFilter, request.target);
      return null;
    case 'openCommitDiffTab':
      if (!adapters.openCommitDiffTab) {
        throw new Error('A diff can only be opened in its own tab from the GitDesk panel.');
      }
      return adapters.openCommitDiffTab(request.target, request.newWindow === true);
    case 'followCommitDiff':
      adapters.followCommitDiff?.(request.target);
      return null;
    case 'setDiffFollowing':
      adapters.setDiffFollowing?.(request.following);
      return null;
    case 'openStashPanel':
      await adapters.openStashPanel(request.repoRoot);
      return null;
    case 'openRecoveryPanel':
      await adapters.openRecoveryPanel(request.repoRoot);
      return null;
    case 'loadChangelists':
      return adapters.loadChangelists(request.repoRoot);
    case 'saveChangelists':
      await adapters.saveChangelists(request.repoRoot, request.changelists);
      return null;
    case 'loadPreferences':
      return adapters.loadPreferences();
    case 'savePreferences':
      await adapters.savePreferences(request.preferences);
      return null;
    case 'openInEditor':
      await adapters.openInEditor(request.repoRoot, request.path, request.line);
      return null;
    case 'openFileDiff':
      await adapters.openFileDiff(request.repoRoot, request.path, request.preserveFocus);
      return null;
    case 'revealInOS':
      await adapters.revealInOS(request.repoRoot, request.path);
      return null;
    case 'revealSidebar':
      await adapters.revealSidebar();
      return null;
    case 'openFolder':
      await adapters.openFolder();
      return null;
    case 'initRepository':
      return adapters.initRepository();
  }
}

export async function dispatchRpcRequest(
  envelope: RpcRequestEnvelope,
  adapters: RpcHostAdapters,
): Promise<RpcResponseEnvelope> {
  try {
    const result = await runWithSnapshot(envelope.request, () =>
      handleRequest(envelope.request, adapters),
    );
    return { id: envelope.id, ok: true, ...result };
  } catch (err) {
    if (err instanceof GitError) {
      return {
        id: envelope.id,
        ok: false,
        error: {
          code: err.code,
          message: err.message,
          stderr: err.stderr || undefined,
        },
      };
    }
    const message = err instanceof Error ? err.message : String(err);
    return {
      id: envelope.id,
      ok: false,
      error: { code: 'UNKNOWN_ERROR', message },
    };
  }
}
