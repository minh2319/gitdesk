import * as vscode from 'vscode';
import type { BlameCache } from './blameCache';
import { isAnonymousSymbol, summarizeAuthors } from './blameText';

const SETTING = 'codeLens';
const MAX_LINES = 10_000;
const SHOWN_KINDS = new Set([
  vscode.SymbolKind.Class,
  vscode.SymbolKind.Interface,
  vscode.SymbolKind.Struct,
  vscode.SymbolKind.Enum,
  vscode.SymbolKind.Function,
  vscode.SymbolKind.Method,
  vscode.SymbolKind.Constructor,
]);

/** Above each function and class: who changed it last, and how many people wrote it */
export class AuthorsLens implements vscode.CodeLensProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.changed.event;
  private readonly subscriptions: vscode.Disposable[];

  constructor(private readonly cache: BlameCache) {
    this.subscriptions = [
      this.changed,
      vscode.languages.registerCodeLensProvider({ scheme: 'file' }, this),
      cache.onDidClear(() => AuthorsLens.isEnabled() && this.changed.fire()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`gitdesk.${SETTING}`)) {
          this.changed.fire();
        }
      }),
    ];
  }

  static isEnabled(): boolean {
    return vscode.workspace.getConfiguration('gitdesk').get<boolean>(SETTING) === true;
  }

  dispose(): void {
    this.subscriptions.forEach((s) => s.dispose());
  }

  async provideCodeLenses(
    document: vscode.TextDocument,
    token: vscode.CancellationToken,
  ): Promise<vscode.CodeLens[]> {
    if (!AuthorsLens.isEnabled() || document.lineCount > MAX_LINES) {
      return [];
    }
    const blamed = await this.cache.read(document);
    if (!blamed || blamed.lines.size === 0 || token.isCancellationRequested) {
      return [];
    }
    const symbols =
      (await vscode.commands.executeCommand<Array<vscode.DocumentSymbol | vscode.SymbolInformation> | undefined>(
        'vscode.executeDocumentSymbolProvider',
        document.uri,
      )) ?? [];
    if (token.isCancellationRequested) {
      return [];
    }
    const lenses: vscode.CodeLens[] = [];
    const add = (at: vscode.Range, range: vscode.Range) => {
      const summary = summarizeAuthors(blamed.lines, range.start.line + 1, range.end.line + 1);
      if (!summary) {
        return;
      }
      const { repoRoot, path } = blamed.location;
      lenses.push(
        new vscode.CodeLens(at, {
          title: summary.last,
          tooltip: 'Show this commit in the Git Log',
          command: 'gitdesk.showCommit',
          arguments: [repoRoot, summary.hash, path],
        }),
        new vscode.CodeLens(at, {
          title: summary.authors,
          tooltip: 'Show the history of these lines',
          command: 'gitdesk.lineHistory',
          arguments: [document.uri, range.start.line, range.end.line],
        }),
      );
    };
    const visit = (items: Array<vscode.DocumentSymbol | vscode.SymbolInformation>) => {
      for (const item of items) {
        if ('children' in item) {
          if (SHOWN_KINDS.has(item.kind) && !isAnonymousSymbol(item.name)) {
            add(item.selectionRange, item.range);
          }
          visit(item.children);
        } else if (SHOWN_KINDS.has(item.kind) && !isAnonymousSymbol(item.name)) {
          add(item.location.range, item.location.range);
        }
      }
    };
    visit(symbols);
    return lenses;
  }
}
