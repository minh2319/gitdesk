import * as vscode from 'vscode';
import type { LogTarget } from '../shared/protocol';
import { registerEditorCommands } from './editor/editorCommands';
import { locateFile } from './editor/fileLocation';
import { AuthorsLens } from './editor/authorsLens';
import { BlameCache } from './editor/blameCache';
import { FileBlame } from './editor/fileBlame';
import { registerFileVersions } from './editor/fileVersions';
import { InlineBlame } from './editor/inlineBlame';
import { findRepoRoot, useGitPath } from './git/gitRunner';
import { getRepoStatus } from './git/gitStatus';
import { watchGitRepo, type RepoGitWatcher } from './git/repoWatcher';
import { GitDeskPanel, type FocusTarget } from './panel/GitDeskPanel';
import { GitDeskSidebarView } from './panel/GitDeskSidebarView';
import { createRefresher, type RefreshScope } from './panel/refresher';
import { setPreferenceStorage } from './panel/webviewHtml';

interface BuiltinGitRepository {
  rootUri?: vscode.Uri;
  state: { onDidChange: (listener: () => void) => vscode.Disposable };
}

interface BuiltinGitApi {
  git?: { path?: string };
  repositories: BuiltinGitRepository[];
  onDidOpenRepository: (listener: (repo: BuiltinGitRepository) => void) => vscode.Disposable;
}

export function activate(context: vscode.ExtensionContext): void {
  setPreferenceStorage(context.globalState);
  const repoWatchers = new Map<string, RepoGitWatcher>();
  let cachedPrimaryRepoRoot: string | null | undefined;
  let sidebarView: GitDeskSidebarView;

  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 95);
  statusBarItem.command = 'gitdesk.open';
  statusBarItem.tooltip = 'Open GitDesk Git Diff';
  statusBarItem.text = '$(git-compare) GitDesk';
  statusBarItem.show();
  let shownStatus = 0;

  const ensureWatchingRepo = (repoRoot: string) => {
    if (repoWatchers.has(repoRoot)) {
      return;
    }
    const watcher = watchGitRepo(repoRoot, () => refresher.request('all', false), 100);
    repoWatchers.set(repoRoot, watcher);
  };

  const updateStatusBar = async () => {
    const turn = ++shownStatus;
    const show = (count: number, conflicts: number) => {
      if (turn !== shownStatus) {
        return; // A later one, which knows more, was faster
      }
      statusBarItem.text =
        conflicts > 0
          ? `$(warning) GitDesk: ${conflicts} conflict${conflicts === 1 ? '' : 's'}`
          : count > 0
            ? `$(git-compare) GitDesk: ${count}`
            : '$(git-compare) GitDesk';
      statusBarItem.backgroundColor =
        conflicts > 0 ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
      sidebarView.setChangeCount(count);
    };
    if (cachedPrimaryRepoRoot === undefined) {
      let found: string | null = null;
      for (const folder of vscode.workspace.workspaceFolders ?? []) {
        // Without git the panel explains the problem; the status bar just stays plain
        found ??= await findRepoRoot(folder.uri.fsPath).catch(() => null);
      }
      // Looked for again next time when there is none: someone may run "git init"
      cachedPrimaryRepoRoot = found ?? undefined;
      if (found) {
        ensureWatchingRepo(found);
      }
    }

    if (!cachedPrimaryRepoRoot) {
      show(0, 0);
      return;
    }

    try {
      const status = await getRepoStatus(cachedPrimaryRepoRoot);
      show(status.files.length, status.files.filter((f) => f.stageState === 'conflicted').length);
    } catch {
      show(0, 0);
    }
  };

  const refresher = createRefresher((scope: RefreshScope) => {
    void updateStatusBar();
    sidebarView.notifyRefresh(scope);
    GitDeskPanel.notifyAllRefresh(scope);
    if (scope === 'all') {
      blameCache.clear();
    }
  });
  const blameCache = new BlameCache();
  const inlineBlame = new InlineBlame(blameCache);
  const fileBlame = new FileBlame(blameCache);
  const authorsLens = new AuthorsLens(blameCache);

  const revealSidebar = async () => {
    await vscode.commands.executeCommand('workbench.view.extension.gitdesk');
  };

  const openDiffPanel = (focusTarget?: FocusTarget, preserveFocus = false) => {
    GitDeskPanel.createOrShow(
      context.extensionUri,
      focusTarget,
      {
        onRepoDiscovered: ensureWatchingRepo,
        onGitMutated: () => refresher.request('all', true),
        onRevealSidebar: revealSidebar,
      },
      preserveFocus,
    );
  };

  const openGitLogPanel = (repoRoot?: string, pathFilter?: string, target?: LogTarget) => {
    openDiffPanel();
    GitDeskPanel.currentPanel?.openTab('log', repoRoot, pathFilter, target);
  };

  const openStashPanel = (repoRoot?: string) => {
    openDiffPanel();
    GitDeskPanel.currentPanel?.openTab('stash', repoRoot);
  };

  const openRecoveryPanel = (repoRoot?: string) => {
    openDiffPanel();
    GitDeskPanel.currentPanel?.openTab('recovery', repoRoot);
  };

  sidebarView = new GitDeskSidebarView(context.extensionUri, {
    onRepoDiscovered: ensureWatchingRepo,
    onGitMutated: () => refresher.request('all', true),
    onOpenFileDiff: async (repoRoot, relPath, preserveFocus) => {
      openDiffPanel({ repoRoot, path: relPath }, preserveFocus);
    },
    onOpenGitLogPanel: async (repoRoot, pathFilter, target) => {
      openGitLogPanel(repoRoot, pathFilter, target);
    },
    onOpenStashPanel: async (repoRoot) => {
      openStashPanel(repoRoot);
    },
    onOpenRecoveryPanel: async (repoRoot) => {
      openRecoveryPanel(repoRoot);
    },
    onRevealSidebar: revealSidebar,
  });

  const openCmd = vscode.commands.registerCommand('gitdesk.open', () => {
    void revealSidebar();
    openDiffPanel();
  });

  const openLogCmd = vscode.commands.registerCommand('gitdesk.openGitLog', () => {
    openGitLogPanel(cachedPrimaryRepoRoot ?? undefined);
  });

  const openStashCmd = vscode.commands.registerCommand('gitdesk.openStash', () => {
    openStashPanel(cachedPrimaryRepoRoot ?? undefined);
  });

  const openRecoveryCmd = vscode.commands.registerCommand('gitdesk.openRecovery', () => {
    openRecoveryPanel(cachedPrimaryRepoRoot ?? undefined);
  });

  const openCurrentCmd = vscode.commands.registerCommand('gitdesk.openCurrentFile', async (uri?: vscode.Uri) => {
    const target = uri ?? vscode.window.activeTextEditor?.document.uri;
    const file = target && (await locateFile(target));
    if (!file) {
      openDiffPanel();
      return;
    }
    ensureWatchingRepo(file.repoRoot);
    openDiffPanel(file);
  });

  const editorCommands = registerEditorCommands({
    openLog: (repoRoot, pathFilter, target) => {
      ensureWatchingRepo(repoRoot);
      openGitLogPanel(repoRoot, pathFilter, target);
    },
    mainRepo: () => cachedPrimaryRepoRoot ?? undefined,
    onGitMutated: () => refresher.request('all', true),
    fileBlame,
  });

  const viewReg = vscode.window.registerWebviewViewProvider(
    GitDeskSidebarView.viewId,
    sidebarView,
    { webviewOptions: { retainContextWhenHidden: true } },
  );

  const shouldIgnoreUri = (uri: vscode.Uri): boolean => {
    const normalized = uri.fsPath.replace(/\\/g, '/');
    return (
      normalized.includes('/node_modules/') ||
      normalized.includes('/.git/objects/') ||
      normalized.includes('/.git/logs/') ||
      normalized.includes('/dist/') ||
      normalized.includes('/.superpowers/')
    );
  };

  const treeWatcher = vscode.workspace.createFileSystemWatcher('**/*');
  const onTreeEvent = (uri: vscode.Uri) => {
    if (!shouldIgnoreUri(uri)) {
      refresher.request(/[\\/]\.git[\\/]/.test(uri.fsPath) ? 'all' : 'files', false);
    }
  };
  treeWatcher.onDidChange(onTreeEvent);
  treeWatcher.onDidCreate(onTreeEvent);
  treeWatcher.onDidDelete(onTreeEvent);

  const saveSub = vscode.workspace.onDidSaveTextDocument(() => {
    refresher.request('files', true);
  });

  const focusSub = vscode.window.onDidChangeWindowState((e) => {
    if (e.focused) {
      refresher.request('all', true);
    }
  });

  const folderSub = vscode.workspace.onDidChangeWorkspaceFolders(() => {
    cachedPrimaryRepoRoot = undefined;
    sidebarView.notifyReposChanged();
    GitDeskPanel.notifyReposChanged();
    refresher.request('all', true);
  });

  const gitDisposables: vscode.Disposable[] = [];
  const subscribeBuiltinGit = async (): Promise<string | undefined> => {
    try {
      const gitExt = vscode.extensions.getExtension('vscode.git');
      if (!gitExt) {
        return undefined;
      }
      const exported = (gitExt.isActive ? gitExt.exports : await gitExt.activate()) as
        | { getAPI?: (version: number) => BuiltinGitApi }
        | undefined;
      const api = exported?.getAPI?.(1);
      if (!api) {
        return undefined;
      }
      const watchRepo = (repo: BuiltinGitRepository) => {
        if (repo.rootUri?.fsPath) {
          ensureWatchingRepo(repo.rootUri.fsPath);
        }
        gitDisposables.push(repo.state.onDidChange(() => refresher.request('all', false)));
      };
      api.repositories.forEach(watchRepo);
      gitDisposables.push(api.onDidOpenRepository(watchRepo));
      return api.git?.path;
    } catch {
      // Optional vscode.git integration; native fs.watch still covers .git
      return undefined;
    }
  };
  useGitPath(
    Promise.race([
      subscribeBuiltinGit(),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 5000)),
    ]),
  );

  void updateStatusBar();

  const cleanupDisposable = new vscode.Disposable(() => {
    refresher.dispose();
    for (const w of repoWatchers.values()) {
      w.dispose();
    }
    repoWatchers.clear();
    while (gitDisposables.length > 0) {
      gitDisposables.pop()?.dispose();
    }
  });

  context.subscriptions.push(
    openCmd,
    openLogCmd,
    openStashCmd,
    openRecoveryCmd,
    openCurrentCmd,
    ...editorCommands,
    inlineBlame,
    fileBlame,
    authorsLens,
    blameCache,
    registerFileVersions(),
    viewReg,
    statusBarItem,
    treeWatcher,
    saveSub,
    focusSub,
    folderSub,
    cleanupDisposable,
  );
}

export function deactivate(): void {
  GitDeskPanel.disposeAll();
}
