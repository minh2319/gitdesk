import * as vscode from 'vscode';
import type { BlameLineInfo } from '../../shared/protocol';
import { getFileBlame } from '../git/gitBlame';
import { getWebSite } from '../git/webLinks';
import { timeAgo } from './blameText';
import { locateFile, type FileLocation } from './fileLocation';

interface CachedFile {
  version: number;
  isDirty: boolean;
  location: Promise<FileLocation | null>;
  parts: Map<string, Promise<Map<number, BlameLineInfo>>>;
}

export interface Blamed {
  location: FileLocation;
  /** By 1-based line */
  lines: Map<number, BlameLineInfo>;
}

/** Who wrote the lines of open files, kept until the text or the commits change */
export class BlameCache implements vscode.Disposable {
  private readonly files = new Map<string, CachedFile>();
  private readonly changed = new vscode.EventEmitter<void>();
  /** Commits were made or moved, so who wrote a line can be different */
  readonly onDidClear = this.changed.event;
  private readonly subscription = vscode.workspace.onDidCloseTextDocument((doc) =>
    this.files.delete(doc.uri.toString()),
  );

  clear(): void {
    this.files.clear();
    this.changed.fire();
  }

  dispose(): void {
    this.subscription.dispose();
    this.changed.dispose();
  }

  /** Blames the whole file, or with a range only those lines. Null outside of a repository. */
  async read(document: vscode.TextDocument, range?: { start: number; end: number }): Promise<Blamed | null> {
    const key = document.uri.toString();
    let file = this.files.get(key);
    if (!file || file.version !== document.version || file.isDirty !== document.isDirty) {
      file = {
        version: document.version,
        isDirty: document.isDirty,
        location: file?.location ?? locateFile(document.uri),
        parts: new Map(),
      };
      this.files.set(key, file);
    }
    const location = await file.location;
    if (!location) {
      return null;
    }
    const part = range ? `${range.start}-${range.end}` : '';
    let lines = file.parts.get(part);
    if (!lines) {
      lines = getFileBlame(location.repoRoot, location.path, {
        range,
        contents: document.isDirty ? document.getText() : undefined,
      }).then((infos) => new Map(infos.map((info) => [info.line, info])));
      file.parts.set(part, lines);
    }
    return { location, lines: await lines };
  }
}

/** The commit behind a line, with links to do something with it */
export async function describeCommit(location: FileLocation, info: BlameLineInfo): Promise<vscode.MarkdownString> {
  const text = new vscode.MarkdownString('', true);
  text.isTrusted = {
    enabledCommands: ['gitdesk.showCommit', 'gitdesk.copyCommitHash', 'gitdesk.openCommitOnWeb', 'gitdesk.showCommitDiff'],
  };
  const link = (label: string, command: string, ...args: string[]) =>
    `[${label}](command:${command}?${encodeURIComponent(JSON.stringify(args))})`;
  // Names and messages come from whoever made the commit, so they are never read as Markdown
  text.appendMarkdown('**');
  text.appendText(info.author);
  text.appendMarkdown('**, ');
  text.appendText(`${timeAgo(info.dateIso)} (${info.dateShort})`);
  text.appendMarkdown('\n\n');
  text.appendText(info.summary);
  text.appendMarkdown('\n\n---\n\n');
  const { repoRoot, path } = location;
  const site = await getWebSite(repoRoot).catch(() => null);
  text.appendMarkdown(
    [
      link(`$(git-commit) ${info.shortHash}`, 'gitdesk.showCommit', repoRoot, info.hash, path),
      link('$(diff) Changes', 'gitdesk.showCommitDiff', repoRoot, info.hash, path),
      link('$(copy) Copy hash', 'gitdesk.copyCommitHash', info.hash),
      ...(site ? [link(`$(link-external) ${site.name}`, 'gitdesk.openCommitOnWeb', repoRoot, info.hash)] : []),
    ].join(' &nbsp;|&nbsp; '),
  );
  return text;
}
