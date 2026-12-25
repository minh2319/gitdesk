import path from 'node:path';
import * as vscode from 'vscode';
import { getFileRevisions, readFileAt, type FileRevision } from '../git/gitRevisions';
import { assertSafeHash } from '../git/gitRunner';
import { timeAgo } from './blameText';
import { locateFile, type FileLocation } from './fileLocation';

export const VERSION_SCHEME = 'gitdesk-version';

interface VersionTarget {
  repoRoot: string;
  /** Null stands for no file at all, as before it was added */
  hash: string | null;
  path: string;
  /** The file in the folder, which can have another name by now */
  current: string;
}

export function versionUri(target: VersionTarget): vscode.Uri {
  return vscode.Uri.from({
    scheme: VERSION_SCHEME,
    path: `/${target.hash?.slice(0, 7) ?? 'none'}/${target.path}`,
    query: JSON.stringify(target),
  });
}

export function readVersionUri(uri: vscode.Uri): VersionTarget {
  const target = JSON.parse(uri.query) as VersionTarget;
  if (target.hash !== null) {
    assertSafeHash(target.hash);
  }
  return target;
}

/** Files as they were in a commit. As a file system, so that images and other encodings open as usual. */
class VersionFiles implements vscode.FileSystemProvider {
  readonly onDidChangeFile = new vscode.EventEmitter<vscode.FileChangeEvent[]>().event;
  watch = () => new vscode.Disposable(() => undefined);
  readDirectory = () => [];

  async stat(uri: vscode.Uri): Promise<vscode.FileStat> {
    const { byteLength } = await this.readFile(uri);
    return { type: vscode.FileType.File, ctime: 0, mtime: 0, size: byteLength };
  }

  async readFile(uri: vscode.Uri): Promise<Uint8Array> {
    const { repoRoot, hash, path: file } = readVersionUri(uri);
    const bytes = hash === null ? Buffer.alloc(0) : await readFileAt(repoRoot, hash, file);
    if (!bytes) {
      throw vscode.FileSystemError.FileNotFound(uri);
    }
    return bytes;
  }

  private refuse = (): never => {
    throw vscode.FileSystemError.NoPermissions('Older versions cannot be changed.');
  };
  writeFile = this.refuse;
  rename = this.refuse;
  delete = this.refuse;
  createDirectory = this.refuse;
}

export function registerFileVersions(): vscode.Disposable {
  return vscode.workspace.registerFileSystemProvider(VERSION_SCHEME, new VersionFiles(), { isReadonly: true });
}

/** What the editor shows now: the file, or a step between two versions of it */
function openVersion(): { target: VersionTarget; isDiff: boolean } | null {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  const uri =
    input instanceof vscode.TabInputTextDiff
      ? input.modified.scheme === VERSION_SCHEME
        ? input.modified
        : input.original
      : input instanceof vscode.TabInputText
        ? input.uri
        : undefined;
  return uri?.scheme === VERSION_SCHEME
    ? { target: readVersionUri(uri), isDiff: input instanceof vscode.TabInputTextDiff }
    : null;
}

const nameOf = (r: FileRevision) => `${path.basename(r.path)} (${r.shortHash})`;

async function showStep(
  { repoRoot, path: current }: FileLocation,
  older: FileRevision | undefined,
  newer: FileRevision | 'file',
): Promise<void> {
  const uriOf = (r: FileRevision | undefined) =>
    versionUri({
      repoRoot,
      hash: r && !r.isDeleted ? r.hash : null,
      path: r?.path ?? current,
      current,
    });
  const right = newer === 'file' ? vscode.Uri.file(path.join(repoRoot, current)) : uriOf(newer);
  const title =
    newer === 'file'
      ? `${path.basename(current)} (${older?.shortHash ?? 'nothing'} ↔ now)`
      : `${nameOf(newer)}: ${newer.subject}`;
  const line = vscode.window.activeTextEditor?.selection.active.line ?? 0;
  await vscode.commands.executeCommand('vscode.diff', uriOf(older), right, title, {
    preview: true,
    selection: new vscode.Range(line, 0, line, 0),
  });
}

/** Steps through the versions of the open file: 1 to an older one, -1 to a newer one */
export async function stepVersion(direction: 1 | -1, uri?: vscode.Uri): Promise<void> {
  const open = openVersion();
  const active = uri?.scheme === 'file' ? uri : vscode.window.activeTextEditor?.document.uri;
  const location: FileLocation | null = open
    ? { repoRoot: open.target.repoRoot, path: open.target.current }
    : active
      ? await locateFile(active)
      : null;
  if (!location) {
    throw new Error('Open a file of a Git repository first.');
  }
  const versions = await getFileRevisions(location.repoRoot, location.path);
  if (versions.length === 0) {
    throw new Error('This file has no commits yet.');
  }
  // -1 is the file as it is now, compared with its last commit
  let at = -2;
  if (open) {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    const isNow = input instanceof vscode.TabInputTextDiff && input.modified.scheme === 'file';
    at = isNow ? -1 : versions.findIndex((v) => v.hash === open.target.hash);
  }
  if (at === -2) {
    const isChanged = direction === 1 && active !== undefined && (await differs(location, versions[0], active));
    at = isChanged ? -1 : 0;
  } else {
    at += direction;
  }
  if (at >= versions.length) {
    void vscode.window.showInformationMessage('This is the first version of the file.');
    return;
  }
  if (at < -1) {
    void vscode.window.showInformationMessage('This is the newest version of the file.');
    return;
  }
  await (at === -1 ? showStep(location, versions[0], 'file') : showStep(location, versions[at + 1], versions[at]));
}

async function differs({ repoRoot }: FileLocation, last: FileRevision, uri: vscode.Uri): Promise<boolean> {
  const document = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (!document) {
    return false;
  }
  const committed = await readFileAt(repoRoot, last.hash, last.path);
  const plain = (text: string) => text.replace(/\r\n/g, '\n').replace(/^\ufeff/, '');
  return committed === null || plain(committed.toString('utf8')) !== plain(document.getText());
}

/** What one commit changed in a file */
export async function showCommitDiff(repoRoot: string, hash: string, file: string): Promise<void> {
  const versions = await getFileRevisions(repoRoot, file);
  const at = versions.findIndex((v) => v.hash === hash);
  if (at < 0) {
    // Blame finds lines that came with a merge, which the history of the file leaves out
    await vscode.commands.executeCommand('gitdesk.showCommit', repoRoot, hash, file);
    return;
  }
  await showStep({ repoRoot, path: file }, versions[at + 1], versions[at]);
}

/** Lets the user pick a version to compare the file with, or to open as it was */
export async function pickVersion(uri?: vscode.Uri): Promise<void> {
  const active = uri ?? vscode.window.activeTextEditor?.document.uri;
  const location = active && (await locateFile(active));
  if (!location) {
    throw new Error('Open a file of a Git repository first.');
  }
  const open: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('go-to-file'), tooltip: 'Open the file as it was' };
  const pick = vscode.window.createQuickPick<vscode.QuickPickItem & { version: FileRevision }>();
  pick.title = `Compare ${path.basename(location.path)} with an older version`;
  pick.placeholder = 'Search by message, author or hash';
  pick.matchOnDescription = true;
  pick.matchOnDetail = true;
  pick.busy = true;
  pick.onDidHide(() => pick.dispose());
  pick.show();
  const report = (err: unknown) =>
    void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
  pick.onDidAccept(() => {
    const [item] = pick.selectedItems;
    pick.hide();
    if (item) {
      showStep(location, item.version, 'file').catch(report);
    }
  });
  pick.onDidTriggerItemButton(({ item: { version } }) => {
    pick.hide();
    const target = { repoRoot: location.repoRoot, hash: version.hash, path: version.path, current: location.path };
    Promise.resolve(vscode.commands.executeCommand('vscode.open', versionUri(target))).catch(report);
  });
  const versions = await getFileRevisions(location.repoRoot, location.path);
  pick.items = versions
    .filter((v) => !v.isDeleted)
    .map((version) => ({
      label: version.subject || '(no message)',
      description: version.shortHash,
      detail: `${version.author}, ${timeAgo(version.dateIso)}`,
      buttons: [open],
      version,
    }));
  pick.busy = false;
  if (pick.items.length === 0) {
    pick.placeholder = 'This file has no commits yet.';
  }
}
