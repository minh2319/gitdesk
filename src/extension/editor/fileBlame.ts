import * as vscode from 'vscode';
import type { BlameLineInfo } from '../../shared/protocol';
import { describeCommit, type BlameCache } from './blameCache';
import { blameColumn } from './blameText';

const MAX_LINES = 20_000;
const DELAY_MS = 400;
/** From the oldest lines of the file to the newest ones */
const HEAT = ['#5b6b8c66', '#5f7fb899', '#5b9bd5cc', '#e0a458cc', '#f0883e'];

/** Shows who wrote every line in front of the text, for the files it is switched on in */
export class FileBlame implements vscode.Disposable {
  private readonly style = vscode.window.createTextEditorDecorationType({
    before: {
      color: new vscode.ThemeColor('editorCodeLens.foreground'),
      margin: '0 1.5em 0 0',
    },
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedOpen,
  });
  private readonly shown = new Set<string>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly subscriptions: vscode.Disposable[];

  constructor(private readonly cache: BlameCache) {
    this.subscriptions = [
      this.style,
      vscode.window.onDidChangeVisibleTextEditors((editors) => editors.forEach((e) => this.updateSoon(e.document, 0))),
      vscode.workspace.onDidChangeTextDocument((e) => this.updateSoon(e.document, DELAY_MS)),
      vscode.workspace.onDidCloseTextDocument((doc) => this.shown.delete(doc.uri.toString())),
      cache.onDidClear(() => vscode.window.visibleTextEditors.forEach((e) => this.updateSoon(e.document, 0))),
    ];
  }

  async toggle(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme !== 'file') {
      throw new Error('Open a file first.');
    }
    const key = editor.document.uri.toString();
    if (this.shown.delete(key)) {
      this.editorsOf(key).forEach((e) => e.setDecorations(this.style, []));
      return;
    }
    if (editor.document.lineCount > MAX_LINES) {
      throw new Error(`Blame is only shown for files of up to ${MAX_LINES.toLocaleString('en')} lines.`);
    }
    this.shown.add(key);
    if (!(await this.show(editor.document))) {
      this.shown.delete(key);
      throw new Error('This file has no commits yet.');
    }
  }

  dispose(): void {
    this.timers.forEach((timer) => clearTimeout(timer));
    this.subscriptions.forEach((s) => s.dispose());
  }

  private editorsOf(key: string): vscode.TextEditor[] {
    return vscode.window.visibleTextEditors.filter((e) => e.document.uri.toString() === key);
  }

  private updateSoon(document: vscode.TextDocument, delay: number): void {
    const key = document.uri.toString();
    if (!this.shown.has(key)) {
      return;
    }
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        void this.show(document).catch(() => undefined);
      }, delay),
    );
  }

  private async show(document: vscode.TextDocument): Promise<boolean> {
    const { version } = document;
    const key = document.uri.toString();
    const blamed = await this.cache.read(document);
    if (!blamed || blamed.lines.size === 0) {
      return false;
    }
    // Lines of one commit share its text
    const hovers = new Map<string, vscode.MarkdownString>();
    for (const info of blamed.lines.values()) {
      if (!info.uncommitted && !hovers.has(info.hash)) {
        hovers.set(info.hash, await describeCommit(blamed.location, info));
      }
    }
    if (!this.shown.has(key) || document.version !== version) {
      return true; // Switched off, or typed on: then another update is on its way
    }
    const options: vscode.DecorationOptions[] = [];
    let above: BlameLineInfo | undefined;
    for (let line = 0; line < document.lineCount; line += 1) {
      const info = blamed.lines.get(line + 1);
      const start = new vscode.Position(line, 0);
      options.push({
        range: new vscode.Range(start, start),
        hoverMessage: info && hovers.get(info.hash),
        renderOptions: {
          before: {
            contentText: blameColumn(info, info !== undefined && info.hash === above?.hash),
            border: 'solid',
            borderColor: info ? HEAT[info.heat] : 'transparent',
            // The only way to say on which side: the value ends up in a style as it is
            textDecoration: 'none; border-width: 0 3px 0 0; padding-right: 0.6em; white-space: pre',
          },
        },
      });
      above = info;
    }
    this.editorsOf(key).forEach((e) => e.setDecorations(this.style, options));
    return true;
  }
}
