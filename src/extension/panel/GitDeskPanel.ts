import * as vscode from 'vscode';
import * as path from 'node:path';
import {
  isMutatingGitRequest,
  isRpcRequestEnvelope,
  type CommitDiffTarget,
  type HostEventEnvelope,
  type LogTarget,
} from '../../shared/protocol';
import type { RefreshScope } from './refresher';
import { dispatchRpcRequest } from './rpcDispatcher';
import { buildWebviewHtml, createHostAdapters } from './webviewHtml';

type WorkspaceTab = Extract<HostEventEnvelope, { event: 'openTab' }>['tab'];

export interface FocusTarget {
  repoRoot: string;
  path: string;
}

export interface DiffPanelCallbacks {
  onRepoDiscovered?: (repoRoot: string) => void;
  onGitMutated?: () => void;
  onRevealSidebar?: () => Promise<void>;
}

const MOVE_TO_NEW_WINDOW = 'workbench.action.moveEditorToNewWindow';

function diffTabTitle(target: CommitDiffTarget): string {
  const name = path.posix.basename(target.path);
  return target.from
    ? `${name} @ ${target.from.slice(0, 7)}..${target.hash.slice(0, 7)}`
    : `${name} @ ${target.hash.slice(0, 7)}`;
}

/** The move command acts on the active editor, which a new panel becomes a moment after it opens */
function waitUntilActive(panel: vscode.WebviewPanel, timeoutMs = 1500): Promise<void> {
  if (panel.active) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(done, timeoutMs);
    const sub = panel.onDidChangeViewState((e) => {
      if (e.webviewPanel.active) {
        done();
      }
    });
    function done() {
      clearTimeout(timer);
      sub.dispose();
      resolve();
    }
  });
}

export class GitDeskPanel {
  public static currentPanel: GitDeskPanel | undefined;
  /** Diffs opened in tabs of their own, apart from the main panel */
  private static readonly detachedPanels = new Set<GitDeskPanel>();
  private static readonly viewType = 'gitdesk.panel';

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private readonly callbacks: DiffPanelCallbacks;
  private readonly disposables: vscode.Disposable[] = [];
  private pendingFocus: FocusTarget | undefined;
  private pendingTab:
    | { tab: WorkspaceTab; repoRoot?: string; pathFilter?: string; target?: LogTarget }
    | undefined;
  private pendingCommitDiff: CommitDiffTarget | undefined;
  /** A separate diff tab, rather than the main panel */
  private readonly detached: boolean;
  /** A separate diff tab shows the file selected in the Git Log of the main panel */
  private following = true;
  private webviewReady = false;
  /** Something changed while the panel was behind another tab */
  private missedRefresh = false;

  private constructor(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    focusTarget?: FocusTarget,
    callbacks: DiffPanelCallbacks = {},
    commitDiff?: CommitDiffTarget,
  ) {
    this.panel = panel;
    this.pendingCommitDiff = commitDiff;
    this.detached = commitDiff !== undefined;
    this.extensionUri = extensionUri;
    this.pendingFocus = focusTarget;
    this.callbacks = callbacks;

    this.panel.webview.html = buildWebviewHtml(this.panel.webview, this.extensionUri, 'diff');

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    this.panel.onDidChangeViewState(
      (e) => {
        if (e.webviewPanel.visible && (e.webviewPanel.active || this.missedRefresh)) {
          this.notifyRefresh();
        }
      },
      null,
      this.disposables,
    );

    this.panel.webview.onDidReceiveMessage(
      async (message: unknown) => {
        if (
          typeof message === 'object' &&
          message !== null &&
          (message as { type?: string }).type === 'webviewReady'
        ) {
          this.webviewReady = true;
          if (this.pendingFocus) {
            this.postEvent({
              event: 'focusFile',
              repoRoot: this.pendingFocus.repoRoot,
              path: this.pendingFocus.path,
            });
            this.pendingFocus = undefined;
          }
          if (this.pendingTab) {
            this.postEvent({
              event: 'openTab',
              tab: this.pendingTab.tab,
              repoRoot: this.pendingTab.repoRoot,
              pathFilter: this.pendingTab.pathFilter,
              target: this.pendingTab.target,
            });
            this.pendingTab = undefined;
          }
          if (this.pendingCommitDiff) {
            this.postEvent({ event: 'openCommitDiff', target: this.pendingCommitDiff });
            this.pendingCommitDiff = undefined;
          }
          return;
        }

        if (!isRpcRequestEnvelope(message)) {
          return;
        }

        const adapters = createHostAdapters({
          onRepoDiscovered: this.callbacks.onRepoDiscovered,
          onOpenFileDiff: async (repoRoot, relPath) => {
            this.focusFile({ repoRoot, path: relPath });
          },
          onOpenGitLogPanel: async (repoRoot, pathFilter, target) => {
            this.openTab('log', repoRoot, pathFilter, target);
          },
          onOpenStashPanel: async (repoRoot) => {
            this.openTab('stash', repoRoot);
          },
          onOpenRecoveryPanel: async (repoRoot) => {
            this.openTab('recovery', repoRoot);
          },
          onOpenCommitDiffTab: (target, newWindow) =>
            GitDeskPanel.openCommitDiffTab(this.extensionUri, target, this.callbacks, newWindow),
          onFollowCommitDiff: (target) => {
            if (this.detached) {
              // It moved to another file by itself: its tab says which
              this.panel.title = diffTabTitle(target);
              return;
            }
            for (const follower of GitDeskPanel.detachedPanels) {
              if (follower.following) {
                follower.panel.title = diffTabTitle(target);
                follower.postEvent({ event: 'followCommitDiff', target });
              }
            }
          },
          onSetDiffFollowing: (following) => {
            this.following = following;
          },
          onRevealSidebar:
            this.callbacks.onRevealSidebar ??
            (async () => {
              await vscode.commands.executeCommand('workbench.view.extension.gitdesk');
            }),
        });

        const response = await dispatchRpcRequest(message, adapters);
        void this.panel.webview.postMessage(response);

        // Also after a failure: a pull can fail halfway, with files already changed
        if (isMutatingGitRequest(message.request.type)) {
          this.callbacks.onGitMutated?.();
        }
      },
      null,
      this.disposables,
    );
  }

  public static createOrShow(
    extensionUri: vscode.Uri,
    focusTarget?: FocusTarget,
    callbacks: DiffPanelCallbacks = {},
    preserveFocus = false,
  ): void {
    if (GitDeskPanel.currentPanel) {
      // Without a column it stays where the user put it, also in a window of its own
      GitDeskPanel.currentPanel.panel.reveal(undefined, preserveFocus);
      if (focusTarget) {
        GitDeskPanel.currentPanel.focusFile(focusTarget);
      }
      return;
    }

    const column = vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.One;
    const panel = GitDeskPanel.createWebviewPanel(extensionUri, 'GitDesk — Git Diff', column, preserveFocus);
    GitDeskPanel.currentPanel = new GitDeskPanel(panel, extensionUri, focusTarget, callbacks);
  }

  /**
   * Shows one file of one commit in an editor tab of its own, beside the panel. Like any editor
   * tab it can be dragged to another group or into a new window.
   */
  public static async openCommitDiffTab(
    extensionUri: vscode.Uri,
    target: CommitDiffTarget,
    callbacks: DiffPanelCallbacks = {},
    newWindow = false,
  ): Promise<{ newWindow: boolean }> {
    const panel = GitDeskPanel.createWebviewPanel(extensionUri, diffTabTitle(target), vscode.ViewColumn.Beside);
    GitDeskPanel.detachedPanels.add(new GitDeskPanel(panel, extensionUri, undefined, callbacks, target));
    if (!newWindow) {
      return { newWindow: false };
    }
    // Floating editor windows came with VS Code 1.85; editors built on older code leave the tab
    const commands = await vscode.commands.getCommands(true);
    if (!commands.includes(MOVE_TO_NEW_WINDOW)) {
      return { newWindow: false };
    }
    await waitUntilActive(panel);
    if (!panel.active) {
      return { newWindow: false };
    }
    await vscode.commands.executeCommand(MOVE_TO_NEW_WINDOW);
    return { newWindow: true };
  }

  /** Tells every open GitDesk tab that the repository may have changed */
  public static notifyAllRefresh(scope: RefreshScope = 'all'): void {
    GitDeskPanel.currentPanel?.notifyRefresh(scope);
    for (const detached of GitDeskPanel.detachedPanels) {
      detached.notifyRefresh(scope);
    }
  }

  public static notifyReposChanged(): void {
    const panel = GitDeskPanel.currentPanel;
    if (panel?.webviewReady) {
      panel.postEvent({ event: 'reposChanged' });
    }
  }

  public static disposeAll(): void {
    GitDeskPanel.currentPanel?.dispose();
    for (const detached of [...GitDeskPanel.detachedPanels]) {
      detached.dispose();
    }
  }

  private static createWebviewPanel(
    extensionUri: vscode.Uri,
    title: string,
    column: vscode.ViewColumn,
    preserveFocus = false,
  ): vscode.WebviewPanel {
    const panel = vscode.window.createWebviewPanel(GitDeskPanel.viewType, title, { viewColumn: column, preserveFocus }, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist', 'webview')],
    });
    panel.iconPath = {
      light: vscode.Uri.joinPath(extensionUri, 'media', 'tab-light.svg'),
      dark: vscode.Uri.joinPath(extensionUri, 'media', 'tab-dark.svg'),
    };
    return panel;
  }

  public focusFile(target: FocusTarget): void {
    if (!this.webviewReady) {
      this.pendingFocus = target;
      this.pendingTab = undefined;
      return;
    }
    this.postEvent({ event: 'focusFile', repoRoot: target.repoRoot, path: target.path });
  }

  public openTab(tab: WorkspaceTab, repoRoot?: string, pathFilter?: string, target?: LogTarget): void {
    if (!this.webviewReady) {
      this.pendingTab = { tab, repoRoot, pathFilter, target };
      return;
    }
    this.postEvent({ event: 'openTab', tab, repoRoot, pathFilter, target });
  }

  public notifyRefresh(scope: RefreshScope = 'all'): void {
    if (!this.webviewReady) {
      return;
    }
    if (!this.panel.visible) {
      this.missedRefresh = true;
      return;
    }
    this.missedRefresh = false;
    this.postEvent({ event: 'refreshRequested', filesOnly: scope === 'files' });
  }

  private postEvent(event: HostEventEnvelope): void {
    void this.panel.webview.postMessage(event);
  }

  public dispose(): void {
    if (GitDeskPanel.currentPanel === this) {
      GitDeskPanel.currentPanel = undefined;
    }
    GitDeskPanel.detachedPanels.delete(this);
    this.panel.dispose();
    while (this.disposables.length > 0) {
      this.disposables.pop()?.dispose();
    }
  }
}
