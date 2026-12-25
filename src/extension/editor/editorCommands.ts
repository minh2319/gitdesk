import * as vscode from 'vscode';
import type { LogTarget, RpcRequestEnvelope, WebviewRequest } from '../../shared/protocol';
import { linesInCommit } from '../git/editorLines';
import { GitError, runGit } from '../git/gitRunner';
import { getRepoStatus } from '../git/gitStatus';
import { getPublishedCommit, getWebLink } from '../git/webLinks';
import { dispatchRpcRequest, type RpcHostAdapters } from '../panel/rpcDispatcher';
import { locateFile, type FileLocation } from './fileLocation';
import type { FileBlame } from './fileBlame';
import { pickVersion, showCommitDiff, stepVersion } from './fileVersions';
import { InlineBlame } from './inlineBlame';

export interface EditorCommandHost {
  openLog: (repoRoot: string, pathFilter?: string, target?: LogTarget) => void;
  /** The repository to use when no file says which */
  mainRepo: () => string | undefined;
  onGitMutated: () => void;
  fileBlame: FileBlame;
}

/** Lines of the editor, 1-based and inclusive. A selection that ends at the start of a line leaves it out. */
export function selectedLines(selection: vscode.Selection): { start: number; end: number } {
  const { start, end } = selection;
  const last = end.line > start.line && end.character === 0 ? end.line - 1 : end.line;
  return { start: start.line + 1, end: last + 1 };
}

export function registerEditorCommands(host: EditorCommandHost): vscode.Disposable[] {
  const register = (id: string, run: (...args: never[]) => Promise<unknown>) =>
    vscode.commands.registerCommand(id, async (...args: never[]) => {
      try {
        await run(...args);
      } catch (err) {
        void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
      }
    });

  const locate = async (uri: vscode.Uri | undefined): Promise<FileLocation> => {
    const target = uri ?? vscode.window.activeTextEditor?.document.uri;
    const found = target && (await locateFile(target));
    if (!found) {
      throw new GitError('NO_REPOSITORY', target ? 'This file is not in a Git repository.' : 'Open a file first.');
    }
    return found;
  };

  /** The editor of a file, if the command came from there and not from the file list */
  const editorOf = (uri: vscode.Uri | undefined): vscode.TextEditor | undefined => {
    const editor = vscode.window.activeTextEditor;
    return editor && (!uri || editor.document.uri.toString() === uri.toString()) ? editor : undefined;
  };

  /** The name of the file in the last commit, which differs after a rename that is not committed */
  const committedPath = async ({ repoRoot, path }: FileLocation): Promise<string> => {
    const { files } = await getRepoStatus(repoRoot);
    return files.find((f) => f.path === path)?.origPath ?? path;
  };

  const webLink = async (uri: vscode.Uri | undefined, withLines: boolean): Promise<string> => {
    const location = await locate(uri);
    const { repoRoot } = location;
    const hash = await getPublishedCommit(repoRoot);
    const path = await committedPath(location);
    const editor = withLines ? editorOf(uri) : undefined;
    if (!editor) {
      const known = await runGit(repoRoot, ['cat-file', '-e', `${hash}:${path}`], { allowExitCodes: 'any' });
      if (known.exitCode !== 0) {
        throw new GitError('NOT_PUSHED', 'This file is not on the remote yet. Commit and push it first.');
      }
      return getWebLink(repoRoot, { kind: 'file', hash, path });
    }
    const { start, end } = selectedLines(editor.selection);
    const lines = await linesInCommit(repoRoot, path, editor.document.getText(), start, end, hash);
    if (!lines) {
      throw new GitError('NOT_PUSHED', 'These lines are not on the remote yet. Commit and push them first.');
    }
    return getWebLink(repoRoot, { kind: 'file', hash, path, lines });
  };

  const applyPatchText = async (patch: string): Promise<void> => {
    const uri = vscode.window.activeTextEditor?.document.uri;
    const repoRoot = (uri && (await locateFile(uri))?.repoRoot) ?? host.mainRepo();
    if (!repoRoot) {
      throw new GitError('NO_REPOSITORY', 'Open a folder with a Git repository first.');
    }
    const send = async (request: WebviewRequest) => {
      const envelope: RpcRequestEnvelope = { id: 'command', request };
      // Neither applying a patch nor undoing it asks anything of the view
      const response = await dispatchRpcRequest(envelope, {} as RpcHostAdapters);
      host.onGitMutated();
      if (!response.ok) {
        const { message, stderr } = response.error;
        throw new Error(stderr ? `${message} ${stderr}` : message);
      }
      return response;
    };
    const done = await send({ type: 'applyPatch', repoRoot, patch });
    const { status, message } = done.data as { status: string; message: string };
    if (status === 'conflict') {
      void vscode.window.showWarningMessage(message);
      return;
    }
    const answer = await vscode.window.showInformationMessage(message, ...(done.snapshotId ? ['Undo'] : []));
    if (answer === 'Undo' && done.snapshotId) {
      await send({ type: 'restoreSnapshot', repoRoot, id: done.snapshotId });
    }
  };

  return [
    register('gitdesk.fileHistory', async (uri?: vscode.Uri) => {
      const location = await locate(uri);
      host.openLog(location.repoRoot, await committedPath(location));
    }),
    /** With 0-based lines when it comes from the text above a function */
    register('gitdesk.lineHistory', async (uri?: vscode.Uri, first?: number, last?: number) => {
      const editor =
        first === undefined ? vscode.window.activeTextEditor : vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === uri?.toString());
      const location = await locate(editor?.document.uri);
      const { start, end } =
        first === undefined || last === undefined
          ? selectedLines(editor!.selection)
          : { start: first + 1, end: last + 1 };
      const path = await committedPath(location);
      const lines = await linesInCommit(location.repoRoot, path, editor!.document.getText(), start, end, 'HEAD');
      if (!lines) {
        throw new GitError('NOT_COMMITTED', 'These lines are not in a commit yet, so they have no history.');
      }
      host.openLog(location.repoRoot, undefined, { kind: 'lines', lines });
    }),
    register('gitdesk.openOnWeb', async (uri?: vscode.Uri) => {
      // As text: a Uri would be written out again with parts of it encoded
      await vscode.commands.executeCommand('vscode.open', await webLink(uri, true));
    }),
    register('gitdesk.copyWebLink', async (uri?: vscode.Uri) => {
      await vscode.env.clipboard.writeText(await webLink(uri, true));
      vscode.window.setStatusBarMessage('$(check) Copied link', 3000);
    }),
    register('gitdesk.applyPatchFromClipboard', async () => {
      await applyPatchText(await vscode.env.clipboard.readText());
    }),
    register('gitdesk.applyPatchFromFile', async () => {
      const [file] =
        (await vscode.window.showOpenDialog({ title: 'Apply Patch', filters: { Patch: ['patch', 'diff'], All: ['*'] } })) ??
        [];
      if (file) {
        await applyPatchText(Buffer.from(await vscode.workspace.fs.readFile(file)).toString('utf8'));
      }
    }),
    register('gitdesk.toggleInlineBlame', () => InlineBlame.toggle()),
    register('gitdesk.toggleFileBlame', () => host.fileBlame.toggle()),
    register('gitdesk.toggleCodeLens', async () => {
      const settings = vscode.workspace.getConfiguration('gitdesk');
      const scope =
        settings.inspect('codeLens')?.workspaceValue === undefined
          ? vscode.ConfigurationTarget.Global
          : vscode.ConfigurationTarget.Workspace;
      await settings.update('codeLens', !settings.get<boolean>('codeLens'), scope);
    }),
    register('gitdesk.olderVersion', (uri?: vscode.Uri) => stepVersion(1, uri)),
    register('gitdesk.newerVersion', (uri?: vscode.Uri) => stepVersion(-1, uri)),
    register('gitdesk.compareWithVersion', (uri?: vscode.Uri) => pickVersion(uri)),
    register('gitdesk.showCommitDiff', (repoRoot: string, hash: string, path: string) =>
      showCommitDiff(repoRoot, hash, path),
    ),
    // Only for the links in the hover of a blamed line
    register('gitdesk.showCommit', async (repoRoot: string, hash: string, path?: string) => {
      host.openLog(repoRoot, undefined, { kind: 'commit', hash, path });
    }),
    register('gitdesk.copyCommitHash', async (hash: string) => {
      await vscode.env.clipboard.writeText(hash);
      vscode.window.setStatusBarMessage(`$(check) Copied ${hash.slice(0, 7)}`, 3000);
    }),
    register('gitdesk.openCommitOnWeb', async (repoRoot: string, hash: string) => {
      await vscode.commands.executeCommand('vscode.open', await getWebLink(repoRoot, { kind: 'commit', hash }));
    }),
  ];
}
