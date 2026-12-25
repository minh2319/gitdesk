export type WhitespaceMode = 'none' | 'trim' | 'all';

export type StageState = 'staged' | 'unstaged' | 'partial' | 'untracked' | 'conflicted';

export type HunkStageState = 'staged' | 'unstaged' | 'partial';

export type DisplayStatus = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflicted';

export interface BranchInfo {
  name: string;
  oid: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  detached: boolean;
  unborn: boolean;
}

export interface BranchListItem {
  name: string;
  /** The commit it is on */
  hash?: string;
  current: boolean;
  remote: boolean;
  upstream?: string;
  ahead?: number;
  behind?: number;
  /** The upstream branch was deleted on the remote */
  upstreamGone?: boolean;
  lastCommitDate?: string;
  lastCommitSubject?: string;
}

/** View settings kept between sessions */
export interface Preferences {
  themePreference?: 'auto' | 'dark' | 'light';
  codeFontSize?: number;
  viewMode?: 'sideBySide' | 'unified';
  whitespaceMode?: WhitespaceMode;
  flatMode?: boolean;
  collapseUnchanged?: boolean;
  /** Where the Git Log shows the diff of a commit file */
  logDiffPlacement?: 'bottom' | 'right';
  /** Columns of the commit list the user hid */
  logHiddenColumns?: LogColumn[];
  /** Whether the Git Log hides the branches and tags beside the commit list */
  logRefsHidden?: boolean;
  /** Sizes in pixels of the panes the user dragged, by pane */
  paneSizes?: Record<string, number>;
}

export type LogColumn = 'author' | 'date' | 'hash';

/** One file of one commit, shown on its own in a separate tab */
export interface CommitDiffTarget {
  repoRoot: string;
  hash: string;
  /** With two commits compared, the older one */
  from?: string;
  path: string;
  mode: 'commit' | 'compareLocal';
}

/** A named group of changed files. A file is in one list at most. */
export interface Changelist {
  name: string;
  paths: string[];
  /** Files that are in no list yet belong to this one */
  active?: boolean;
  /** Commit message kept for when this list is committed */
  message?: string;
}

export type PullStrategy = 'merge' | 'rebase';

export interface PlannedCommit {
  hash: string;
  shortHash: string;
  authorName: string;
  subject: string;
}

export interface PushPlan {
  branch: string;
  remote: string | null;
  remotes: string[];
  remoteBranch: string;
  /** Last known commit of the remote branch, or null when it does not exist there yet */
  remoteHash: string | null;
  commits: PlannedCommit[];
  totalCommits: number;
  /** Commits on the remote that a force push would remove */
  behind: number;
}

export interface PushTarget {
  remote: string;
  remoteBranch: string;
  /** Force push, but only if the remote branch is still at this commit (empty: must not exist) */
  forceFrom?: string;
}

/** Where the repository can be seen in a browser */
export interface WebSite {
  name: 'GitHub' | 'GitLab' | 'Bitbucket';
  remote: string;
}

export type WebLinkTarget =
  | { kind: 'commit'; hash: string }
  /** Lines are 1-based and inclusive */
  | { kind: 'file'; hash: string; path: string; lines?: { start: number; end: number } }
  /** `newRequest` is the page that opens a pull request (GitLab: merge request) from the branch */
  | { kind: 'branch' | 'newRequest'; name: string; isRemote: boolean }
  /** An issue or pull request, by the number people write in commit messages */
  | { kind: 'issue'; number: number };

/** A folder with a branch of its own checked out, of the same repository */
export interface WorktreeInfo {
  path: string;
  name: string;
  hash: string;
  /** Missing when it is on a commit instead of a branch */
  branch?: string;
  /** The folder the repository was cloned to */
  isMain: boolean;
  isCurrent: boolean;
  isLocked: boolean;
  /** Its folder was deleted without telling Git */
  isMissing: boolean;
  isBare: boolean;
}

export interface RemoteInfo {
  name: string;
  /** Without the password, if there was one in it */
  url: string;
}

/** A local branch that is probably done with */
export interface StaleBranch {
  name: string;
  /** All of its commits are in the current branch too */
  isMerged: boolean;
  /** Its branch on the remote was deleted */
  isGone: boolean;
  lastCommitDate: string;
  lastCommitSubject: string;
}

export interface Contributor {
  name: string;
  email: string;
  commits: number;
  lastCommitIso: string;
  /** Commits in each of the last twelve months, oldest first */
  activity: number[];
}

/** What the Git Log shows when it is opened from somewhere else */
export type LogTarget =
  | { kind: 'commit'; hash: string; path?: string }
  | { kind: 'lines'; lines: LineRange }
  /** What `to` changed since it parted from `from` */
  | { kind: 'compare'; from: string; to: string };

/** What a patch is made of */
export type PatchSource =
  | { kind: 'commit'; hash: string }
  | { kind: 'range'; from: string; to: string }
  /** Everything that is not committed in these files */
  | { kind: 'files'; paths: string[] };

export interface TagListItem {
  name: string;
  /** The commit it is on */
  hash: string;
  date?: string;
  /** First line of its message, or of the commit's when it has none */
  subject?: string;
}

export interface TagRemotes {
  remotes: string[];
  /** The remote to offer first, or null when there is none */
  suggested: string | null;
}

/** Recovery point stored automatically before an action that can lose work */
export interface SnapshotEntry {
  id: string;
  label: string;
  dateMs: number;
  branch: string | null;
  shortHead: string | null;
  /** Set when the action touched only these files */
  paths?: string[];
  canRestoreAll: boolean;
  /** Untracked files too large to keep */
  skippedFiles: number;
}

/** 0-based half-open line range on one side of a diff */
export interface LineSelection {
  side: 'left' | 'right';
  start: number;
  end: number;
}

export interface CommitWarning {
  kind: 'secret' | 'conflict-marker' | 'leftover' | 'large-file';
  path: string;
  line?: number;
  message: string;
}

export interface CommitResult {
  hash: string;
  /** The commit was made, but pushing it failed */
  pushError?: RpcErrorPayload;
}

export interface FileChange {
  path: string;
  origPath?: string;
  indexStatus: string;
  worktreeStatus: string;
  stageState: StageState;
  displayStatus: DisplayStatus;
  conflictCode?: string;
  /** Lines added against HEAD, staged and unstaged together; absent for binary or untracked files */
  additions?: number;
  /** Lines removed against HEAD; absent for binary or untracked files */
  deletions?: number;
}

export interface RepoInfo {
  repoRoot: string;
  repoName: string;
}

export interface RepoStatus {
  repoRoot: string;
  repoName: string;
  branch: BranchInfo;
  files: FileChange[];
  operation?: GitOperationState | null;
}

export type GitOperationKind = 'merge' | 'rebase' | 'cherry-pick' | 'revert';

export interface GitOperationState {
  kind: GitOperationKind;
  label: string;
  step?: string;
}

export interface BlameLineInfo {
  /** 1-based line number */
  line: number;
  hash: string;
  shortHash: string;
  author: string;
  dateIso: string;
  dateShort: string;
  summary: string;
  uncommitted: boolean;
  /** Heat bucket 0 (oldest) .. 4 (newest) for subtle JetBrains age shading */
  heat: number;
}

export interface InlineSpan {
  /** 0-based line index within the document */
  line: number;
  /** UTF-16 start column (matches CodeMirror 6 string indexing) */
  startCol: number;
  /** UTF-16 exclusive end column */
  endCol: number;
}

export type HunkKind = 'insert' | 'delete' | 'modify';

export interface DiffHunk {
  id: number;
  kind: HunkKind;
  /** 0-based half-open line range [leftStart, leftEnd) */
  leftStart: number;
  leftEnd: number;
  /** 0-based half-open line range [rightStart, rightEnd) */
  rightStart: number;
  rightEnd: number;
  leftWordSpans: InlineSpan[];
  rightWordSpans: InlineSpan[];
  stageState: HunkStageState;
}

export interface DiffDocument {
  path: string;
  origPath?: string;
  kind: 'text' | 'binary';
  leftContent: string;
  rightContent: string;
  indexContent?: string;
  leftSize: number;
  rightSize: number;
  /** Data URIs, when the file is an image; the side it does not exist on has none */
  leftImage?: string;
  rightImage?: string;
  hunks: DiffHunk[];
  wordDiffSkipped: boolean;
  lineEnding: '\n' | '\r\n';
  editable: boolean;
  /** Not valid UTF-8: shown read-only, because saving or staging hunks would corrupt it */
  unsupportedEncoding?: boolean;
  isSubmodule?: boolean;
}

/** An earlier commit that uncommitted lines could be moved into */
export interface FixupTarget {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  dateShort: string;
  /** How many of the selected lines it wrote */
  lines: number;
  /** Commits that get a new hash: this one and all after it */
  rewrites: number;
  isPushed: boolean;
  /** Signatures that would be lost */
  signed: number;
  blocked?: 'merge' | 'renamed';
}

export interface FixupResult {
  /** The new hash of the changed commit */
  hash: string;
  rewritten: number;
}

/** The texts a diff was computed from. Hunk numbers are only meaningful against these. */
export interface HunkBaseline {
  head: string;
  index: string;
  working: string;
}

export interface RpcErrorPayload {
  code: string;
  message: string;
  stderr?: string;
}

export interface CommitSuggestionResult {
  message: string;
  source: 'ai' | 'heuristic';
  scope: 'staged' | 'workingTree';
  fileCount: number;
}

export interface DiscardTarget {
  path: string;
  isUntracked: boolean;
  origPath?: string;
}

export type MergeChangeKind = 'left' | 'right' | 'both-same' | 'conflict';
export type MergeSideState = 'pending' | 'applied' | 'ignored';

export interface MergeHunk {
  id: number;
  kind: MergeChangeKind;
  /** 0-based half-open line ranges */
  leftStart: number;
  leftEnd: number;
  baseStart: number;
  baseEnd: number;
  rightStart: number;
  rightEnd: number;
  resultStart: number;
  resultEnd: number;
  leftState: MergeSideState;
  rightState: MergeSideState;
}

export interface MergeDocument {
  path: string;
  conflictCode: string;
  kind: 'text' | 'binary';
  baseContent: string;
  leftContent: string;
  rightContent: string;
  initialResultContent: string;
  leftLabel: string;
  rightLabel: string;
  leftExists: boolean;
  rightExists: boolean;
  leftSize: number;
  rightSize: number;
  lineEnding: '\n' | '\r\n';
  hunks: MergeHunk[];
}

export interface GitRefBadge {
  name: string;
  kind: 'head' | 'local' | 'remote' | 'tag';
  isHead?: boolean;
}

export interface GitLogCommit {
  hash: string;
  shortHash: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  dateIso: string;
  relativeDate: string;
  subject: string;
  refs: GitRefBadge[];
  /** In the history of some lines: the name the file had in this commit */
  linePath?: string;
}

/** Lines of a file, 1-based and inclusive, as they are in one commit */
export interface LineRange {
  path: string;
  start: number;
  end: number;
  rev: string;
}

export interface GitLogQuery {
  /** Only commits that changed these lines. Branch, path and content do not count then. */
  lines?: LineRange;
  search?: string;
  branch?: string;
  author?: string;
  path?: string;
  /** Only commits that add or remove this text */
  content?: string;
  sinceDays?: number;
  limit?: number;
  skip?: number;
}

export interface GitLogPage {
  commits: GitLogCommit[];
  hasMore: boolean;
}

export interface CommitFileChange {
  path: string;
  origPath?: string;
  status: DisplayStatus;
  additions: number;
  deletions: number;
}

export interface CommitDetail {
  hash: string;
  shortHash: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  dateIso: string;
  subject: string;
  body: string;
  refs: GitRefBadge[];
  files: CommitFileChange[];
  /** Set when two commits are compared: the older one, shown as the only parent */
  rangeFrom?: string;
}

export type ResetMode = 'soft' | 'mixed' | 'hard';

export interface GitStashEntry {
  ref: string;
  index: number;
  hash: string;
  shortHash: string;
  relativeDate: string;
  message: string;
  branch: string;
}

export type RebaseAction = 'pick' | 'reword' | 'squash' | 'fixup' | 'drop';

export interface RebasePlanItem {
  hash: string;
  shortHash: string;
  subject: string;
  authorName: string;
  action: RebaseAction;
  /** Full commit message, subject and body */
  message?: string;
  newMessage?: string;
}

export interface RebaseRunResult {
  status: 'completed' | 'conflict';
  message: string;
}

export type WebviewRequest =
  | { type: 'listRepos' }
  | { type: 'getRepoStatus'; repoRoot: string }
  | {
      type: 'loadFileDiff';
      repoRoot: string;
      path: string;
      origPath?: string;
      whitespaceMode: WhitespaceMode;
      isUntracked?: boolean;
    }
  | { type: 'loadMergeConflict'; repoRoot: string; path: string }
  | {
      type: 'resolveMergeConflict';
      repoRoot: string;
      path: string;
      content: string;
      lineEnding: '\n' | '\r\n';
      deleteFile?: boolean;
    }
  | {
      type: 'resolveConflictUsingSide';
      repoRoot: string;
      path: string;
      side: 'ours' | 'theirs';
    }
  | { type: 'stageFiles'; repoRoot: string; paths: string[] }
  | { type: 'unstageFiles'; repoRoot: string; paths: string[] }
  | {
      type: 'stageHunk';
      repoRoot: string;
      path: string;
      origPath?: string;
      hunkIndex: number;
      whitespaceMode: WhitespaceMode;
      expected?: HunkBaseline;
    }
  | {
      type: 'unstageHunk';
      repoRoot: string;
      path: string;
      origPath?: string;
      hunkIndex: number;
      whitespaceMode: WhitespaceMode;
      expected?: HunkBaseline;
    }
  | {
      type: 'discardFile';
      repoRoot: string;
      path: string;
      isUntracked: boolean;
      origPath?: string;
    }
  | { type: 'discardFiles'; repoRoot: string; items: DiscardTarget[] }
  | { type: 'addToGitignore'; repoRoot: string; pattern: string }
  | { type: 'commit'; repoRoot: string; message: string; amend: boolean }
  | { type: 'commitAndPush'; repoRoot: string; message: string; amend: boolean }
  | { type: 'getLastCommitMessage'; repoRoot: string }
  | { type: 'getRecentCommitMessages'; repoRoot: string; limit?: number }
  | { type: 'suggestCommitMessage'; repoRoot: string; variant?: number; avoid?: string[] }
  | {
      type: 'writeWorkingFile';
      repoRoot: string;
      path: string;
      content: string;
      lineEnding: '\n' | '\r\n';
      expectedContent?: string;
    }
  | { type: 'listBranches'; repoRoot: string }
  | {
      type: 'switchBranch';
      repoRoot: string;
      branch: string;
      isRemote?: boolean;
      /** Set uncommitted changes aside and put them back after switching */
      carryChanges?: boolean;
    }
  | { type: 'mergeBranch'; repoRoot: string; branch: string }
  | { type: 'rebaseBranch'; repoRoot: string; onto: string }
  | { type: 'renameBranch'; repoRoot: string; name: string; newName: string }
  | { type: 'deleteBranch'; repoRoot: string; name: string; force: boolean }
  /** `name` as listed here, such as origin/feature. Gives the commit it was on. */
  | { type: 'deleteRemoteBranch'; repoRoot: string; name: string }
  | { type: 'createBranch'; repoRoot: string; name: string; checkout: boolean }
  | { type: 'setUpstream'; repoRoot: string; branch: string; upstream: string | null }
  | { type: 'listStaleBranches'; repoRoot: string }
  | { type: 'listRemotes'; repoRoot: string }
  | { type: 'addRemote'; repoRoot: string; name: string; url: string }
  | { type: 'removeRemote'; repoRoot: string; name: string }
  | { type: 'listWorktrees'; repoRoot: string }
  /** Gives the folder it made. With `isNew`, the branch is made too, from `start` or the current commit. */
  | { type: 'addWorktree'; repoRoot: string; path: string; branch: string; isNew: boolean; start?: string }
  | { type: 'removeWorktree'; repoRoot: string; path: string; force: boolean }
  /** Opens it in a new window */
  | { type: 'openWorktree'; repoRoot: string; path: string }
  | { type: 'listContributors'; repoRoot: string }
  /** With a message, an annotated tag */
  | { type: 'createTag'; repoRoot: string; name: string; hash: string; message?: string }
  | { type: 'deleteTag'; repoRoot: string; name: string }
  | { type: 'getTagRemotes'; repoRoot: string }
  | { type: 'getWebSite'; repoRoot: string }
  | { type: 'getWebLink'; repoRoot: string; target: WebLinkTarget }
  | { type: 'openWebLink'; repoRoot: string; target: WebLinkTarget }
  | { type: 'listTags'; repoRoot: string }
  | { type: 'pushTag'; repoRoot: string; name: string; remote: string }
  /** Without a remote, the one the current branch follows */
  | { type: 'fetch'; repoRoot: string; remote?: string }
  | { type: 'pull'; repoRoot: string; strategy?: PullStrategy }
  | { type: 'getPushPlan'; repoRoot: string; remote?: string }
  | { type: 'push'; repoRoot: string; target?: PushTarget }
  | { type: 'checkCommit'; repoRoot: string }
  | {
      type: 'applyLines';
      repoRoot: string;
      path: string;
      origPath?: string;
      action: 'stage' | 'unstage';
      selection: LineSelection;
      whitespaceMode: WhitespaceMode;
      expected?: HunkBaseline;
    }
  | {
      type: 'findFixupTargets';
      repoRoot: string;
      path: string;
      origPath?: string;
      selection: LineSelection;
      whitespaceMode: WhitespaceMode;
      expected?: HunkBaseline;
    }
  | {
      type: 'fixupCommit';
      repoRoot: string;
      path: string;
      origPath?: string;
      selection: LineSelection;
      whitespaceMode: WhitespaceMode;
      expected?: HunkBaseline;
      hash: string;
    }
  | { type: 'createSnapshot'; repoRoot: string; label: string }
  | { type: 'listSnapshots'; repoRoot: string }
  | { type: 'getSnapshotFiles'; repoRoot: string; id: string }
  | {
      type: 'loadSnapshotFileDiff';
      repoRoot: string;
      id: string;
      path: string;
      whitespaceMode: WhitespaceMode;
    }
  | { type: 'restoreSnapshot'; repoRoot: string; id: string; paths?: string[] }
  | { type: 'getGitLog'; repoRoot: string; query: GitLogQuery }
  | { type: 'getCommitDetail'; repoRoot: string; hash: string }
  /** With `sinceFork`, compares with the commit where `to` parted from `from` */
  | { type: 'getCommitRange'; repoRoot: string; from: string; to: string; sinceFork?: boolean }
  | { type: 'createPatch'; repoRoot: string; source: PatchSource }
  | { type: 'savePatch'; repoRoot: string; source: PatchSource; fileName: string }
  | { type: 'applyPatch'; repoRoot: string; patch: string }
  | {
      type: 'loadCommitFileDiff';
      repoRoot: string;
      hash: string;
      parentHash?: string;
      path: string;
      origPath?: string;
      whitespaceMode: WhitespaceMode;
    }
  | {
      type: 'loadCompareWithLocalDiff';
      repoRoot: string;
      hash: string;
      path: string;
      whitespaceMode: WhitespaceMode;
    }
  | {
      type: 'loadCompareWithBranchDiff';
      repoRoot: string;
      branch: string;
      path: string;
      whitespaceMode: WhitespaceMode;
    }
  | { type: 'listStashes'; repoRoot: string }
  | {
      type: 'createStash';
      repoRoot: string;
      message: string;
      includeUntracked: boolean;
      /** Stash only these files */
      paths?: string[];
    }
  | { type: 'getStashFiles'; repoRoot: string; stashRef: string }
  | {
      type: 'loadStashFileDiff';
      repoRoot: string;
      stashRef: string;
      path: string;
      origPath?: string;
      whitespaceMode: WhitespaceMode;
    }
  | { type: 'applyStash'; repoRoot: string; stashRef: string; expectedHash?: string }
  | { type: 'popStash'; repoRoot: string; stashRef: string; expectedHash?: string }
  | { type: 'dropStash'; repoRoot: string; stashRef: string; expectedHash?: string }
  | { type: 'renameStash'; repoRoot: string; stashRef: string; message: string; expectedHash?: string }
  | { type: 'getRebasePlan'; repoRoot: string; ontoHash: string }
  | {
      type: 'runInteractiveRebase';
      repoRoot: string;
      ontoHash: string;
      items: RebasePlanItem[];
    }
  | { type: 'continueRebase'; repoRoot: string }
  | { type: 'abortRebase'; repoRoot: string }
  | { type: 'getFileBlame'; repoRoot: string; path: string }
  | { type: 'continueGitOperation'; repoRoot: string }
  | { type: 'skipGitOperation'; repoRoot: string }
  | { type: 'abortGitOperation'; repoRoot: string }
  | { type: 'cherryPickCommit'; repoRoot: string; hash: string }
  | { type: 'revertCommit'; repoRoot: string; hash: string }
  | { type: 'resetToCommit'; repoRoot: string; hash: string; mode: ResetMode }
  | { type: 'checkoutCommit'; repoRoot: string; hash: string }
  | { type: 'createBranchAtCommit'; repoRoot: string; name: string; hash: string }
  | { type: 'openGitLogPanel'; repoRoot: string; pathFilter?: string; target?: LogTarget }
  | { type: 'openStashPanel'; repoRoot: string }
  | { type: 'openRecoveryPanel'; repoRoot: string }
  /** With `newWindow`, the tab is moved into a window of its own where the editor allows it */
  | { type: 'openCommitDiffTab'; target: CommitDiffTarget; newWindow?: boolean }
  /** The commit file this tab shows now; separate diff tabs that follow the Git Log show it too */
  | { type: 'followCommitDiff'; target: CommitDiffTarget }
  /** Whether this separate diff tab follows the file selected in the Git Log */
  | { type: 'setDiffFollowing'; following: boolean }
  | { type: 'loadPreferences' }
  | { type: 'loadChangelists'; repoRoot: string }
  | { type: 'saveChangelists'; repoRoot: string; changelists: Changelist[] }
  | { type: 'savePreferences'; preferences: Preferences }
  | { type: 'openInEditor'; repoRoot: string; path: string; line: number }
  /** With `preserveFocus`, the keyboard stays where it was, such as in the file list */
  | { type: 'openFileDiff'; repoRoot: string; path: string; preserveFocus?: boolean }
  | { type: 'revealInOS'; repoRoot: string; path: string }
  | { type: 'revealSidebar' }
  | { type: 'openFolder' }
  /** Makes a repository of the open folder. Gives false when the user picked none. */
  | { type: 'initRepository' };

export interface RpcRequestEnvelope {
  id: string;
  request: WebviewRequest;
}

export type RpcResponseEnvelope =
  | {
      id: string;
      ok: true;
      data: unknown;
      /** Recovery point that undoes this request */
      snapshotId?: string;
      /** The request ran, but no recovery point could be stored before it */
      snapshotFailed?: boolean;
    }
  | { id: string; ok: false; error: RpcErrorPayload };

export type HostEventEnvelope =
  | { event: 'focusFile'; path: string; repoRoot: string }
  | {
      event: 'openTab';
      tab: 'diff' | 'log' | 'stash' | 'recovery';
      repoRoot?: string;
      pathFilter?: string;
      target?: LogTarget;
    }
  | { event: 'openCommitDiff'; target: CommitDiffTarget }
  /** The Git Log selected another file, for a separate diff tab that follows it */
  | { event: 'followCommitDiff'; target: CommitDiffTarget }
  /** Folders were added to or removed from the workspace, or a repository was made in one */
  | { event: 'reposChanged' }
  /** With `filesOnly`, commits, branches and stashes are known to be unchanged */
  | { event: 'refreshRequested'; filesOnly?: boolean };

export function isRpcRequestEnvelope(msg: unknown): msg is RpcRequestEnvelope {
  if (typeof msg !== 'object' || msg === null) {
    return false;
  }
  const candidate = msg as Record<string, unknown>;
  if (typeof candidate.id !== 'string' || candidate.id.length === 0) {
    return false;
  }
  if (typeof candidate.request !== 'object' || candidate.request === null) {
    return false;
  }
  const req = candidate.request as Record<string, unknown>;
  return typeof req.type === 'string' && req.type.length > 0;
}

const MUTATING_REQUEST_TYPES = new Set<WebviewRequest['type']>([
  'stageFiles',
  'unstageFiles',
  'stageHunk',
  'unstageHunk',
  'discardFile',
  'discardFiles',
  'addToGitignore',
  'resolveMergeConflict',
  'resolveConflictUsingSide',
  'commit',
  'commitAndPush',
  'writeWorkingFile',
  'switchBranch',
  'createBranch',
  'mergeBranch',
  'rebaseBranch',
  'renameBranch',
  'deleteBranch',
  'deleteRemoteBranch',
  'setUpstream',
  'addRemote',
  'removeRemote',
  'addWorktree',
  'removeWorktree',
  'renameStash',
  'applyPatch',
  'createTag',
  'deleteTag',
  'pushTag',
  'applyLines',
  'fixupCommit',
  'createSnapshot',
  'restoreSnapshot',
  'fetch',
  'pull',
  'push',
  'cherryPickCommit',
  'revertCommit',
  'resetToCommit',
  'checkoutCommit',
  'createBranchAtCommit',
  'createStash',
  'applyStash',
  'popStash',
  'dropStash',
  'runInteractiveRebase',
  'continueRebase',
  'abortRebase',
  'continueGitOperation',
  'skipGitOperation',
  'abortGitOperation',
]);

export function isMutatingGitRequest(type: WebviewRequest['type']): boolean {
  return MUTATING_REQUEST_TYPES.has(type);
}

const READ_TIMEOUT_MS = 30_000;
// Commit hooks, large pushes and long rebases are slow, and git keeps going even if we stop waiting
const MUTATION_TIMEOUT_MS = 15 * 60_000;

/** These wait for an answer to a dialog of the editor */
const ASKS_USER = new Set<WebviewRequest['type']>(['savePatch', 'initRepository', 'openFolder']);

export function requestTimeoutMs(type: WebviewRequest['type']): number {
  return isMutatingGitRequest(type) || ASKS_USER.has(type) ? MUTATION_TIMEOUT_MS : READ_TIMEOUT_MS;
}
