/** A folder next to the repository, named after it and the branch */
export function suggestWorktreeFolder(mainFolder: string, branch: string): string {
  const name = branch
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    // Windows drops dots at the end of a name
    .replace(/^[-.]+|[-.]+$/g, '');
  return `${mainFolder.replace(/[\\/]+$/, '')}-${name || 'worktree'}`;
}
