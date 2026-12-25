import * as vscode from 'vscode';
import type { BlameLineInfo } from '../../shared/protocol';
import { describeCommit, type BlameCache } from './blameCache';
import { blameBlock, describeBlame } from './blameText';
import type { FileLocation } from './fileLocation';

const SETTING = 'inlineBlame';
/** Moving through a file with the arrow keys must not start Git for every line on the way */
const DELAY_MS = 200;
const MAX_LINE_LENGTH = 2000;

/** Writes who last changed the line the cursor is on after that line, with the commit on hover */
export class InlineBlame implements vscode.Disposable {
  private readonly style = vscode.window.createTextEditorDecorationType({
    after: {
      margin: '0 0 0 3em',
      color: new vscode.ThemeColor('editorCodeLens.foreground'),
      fontStyle: 'italic',
    },
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedOpen,
  });
  private readonly subscriptions: vscode.Disposable[];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private shownIn: vscode.TextEditor | undefined;
  /** Goes up with every change, so that an answer that comes too late is not shown */
  private turn = 0;

  constructor(private readonly cache: BlameCache) {
    this.subscriptions = [
      this.style,
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (e.textEditor === vscode.window.activeTextEditor) {
          this.update();
        }
      }),
      vscode.window.onDidChangeActiveTextEditor(() => this.update()),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document === vscode.window.activeTextEditor?.document && e.contentChanges.length > 0) {
          this.update();
        }
      }),
      cache.onDidClear(() => this.update(true)),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`gitdesk.${SETTING}`) || e.affectsConfiguration('git.blame')) {
          this.update();
        }
      }),
    ];
    this.update();
  }

  /** On unless switched off, or unless the same text would show twice */
  static isEnabled(): boolean {
    const own = vscode.workspace.getConfiguration('gitdesk').inspect<boolean>(SETTING);
    const chosen = own?.workspaceFolderValue ?? own?.workspaceValue ?? own?.globalValue;
    if (chosen !== undefined) {
      return chosen;
    }
    return (
      !vscode.extensions.getExtension('eamodio.gitlens') &&
      !vscode.workspace.getConfiguration('git').get<boolean>('blame.editorDecoration.enabled')
    );
  }

  static async toggle(): Promise<void> {
    const isOn = InlineBlame.isEnabled();
    const settings = vscode.workspace.getConfiguration('gitdesk');
    const scope =
      settings.inspect(SETTING)?.workspaceValue === undefined
        ? vscode.ConfigurationTarget.Global
        : vscode.ConfigurationTarget.Workspace;
    await settings.update(SETTING, !isOn, scope);
  }

  dispose(): void {
    this.turn += 1;
    clearTimeout(this.timer);
    this.subscriptions.forEach((s) => s.dispose());
  }

  private hide(): void {
    this.shownIn?.setDecorations(this.style, []);
    this.shownIn = undefined;
  }

  private update(keepUntilRead = false): void {
    this.turn += 1;
    clearTimeout(this.timer);
    if (!keepUntilRead) {
      this.hide();
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme !== 'file' || !InlineBlame.isEnabled()) {
      this.hide();
      return;
    }
    const { turn } = this;
    this.timer = setTimeout(() => {
      void this.show(editor, turn).catch(() => this.hide());
    }, DELAY_MS);
  }

  private async show(editor: vscode.TextEditor, turn: number): Promise<void> {
    const { document } = editor;
    const line = editor.selection.active.line;
    const found = await this.lookUp(document, line);
    if (turn !== this.turn) {
      return;
    }
    if (!found || document.lineAt(line).text.length > MAX_LINE_LENGTH) {
      this.hide();
      return;
    }
    const hoverMessage = found.info.uncommitted ? undefined : await describeCommit(found.location, found.info);
    if (turn !== this.turn) {
      return;
    }
    const end = document.lineAt(line).range.end;
    this.hide();
    this.shownIn = editor;
    editor.setDecorations(this.style, [
      {
        range: new vscode.Range(end, end),
        hoverMessage,
        renderOptions: { after: { contentText: describeBlame(found.info) } },
      },
    ]);
  }

  private async lookUp(
    document: vscode.TextDocument,
    line: number,
  ): Promise<{ location: FileLocation; info: BlameLineInfo } | null> {
    const block = blameBlock(line, document.lineCount, document.lineAt(document.lineCount - 1).text === '');
    if (!block) {
      return null;
    }
    const blamed = await this.cache.read(document, block);
    const info = blamed?.lines.get(line + 1);
    return blamed && info ? { location: blamed.location, info } : null;
  }
}
