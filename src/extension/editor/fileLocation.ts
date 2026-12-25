import fs from 'node:fs/promises';
import path from 'node:path';
import type * as vscode from 'vscode';
import { findRepoRoot } from '../git/gitRunner';

export interface FileLocation {
  repoRoot: string;
  /** Relative to the repository, with forward slashes; empty for the repository itself */
  path: string;
}

/** The repository a file or folder is in, or null when it is in none */
export async function locateFile(uri: vscode.Uri): Promise<FileLocation | null> {
  if (uri.scheme !== 'file') {
    return null;
  }
  // Git names the real folder, also when the editor opened it through a link
  const file = await fs.realpath(uri.fsPath).catch(() => uri.fsPath);
  const isFolder = await fs.stat(file).then(
    (s) => s.isDirectory(),
    () => false,
  );
  const repoRoot = await findRepoRoot(isFolder ? file : path.dirname(file)).catch(() => null);
  return repoRoot ? { repoRoot, path: path.relative(repoRoot, file).split(path.sep).join('/') } : null;
}
