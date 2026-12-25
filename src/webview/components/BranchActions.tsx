import { ArrowUpDown, ExternalLink, FileDiff, FolderGit2, GitBranch, GitCompareArrows, GitMerge, GitPullRequestArrow, Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { BranchListItem } from '../../shared/protocol';
import { useActionStore } from '../store/actionStore';
import { useRepoStore } from '../store/repoStore';
import type { ContextMenuItem } from './ContextMenu';

/** What can be done with a branch, the same wherever it is listed */
export function branchMenuItems(
  b: BranchListItem,
  currentName: string | undefined,
  beforeRun: () => void = () => undefined,
): ContextMenuItem[] {
  const { switchBranch, mergeBranch, rebaseBranch, deleteBranch, openDialog, openWebLink, compareWithCurrent, openWorktreeDialog, openWorktree, worktrees } =
    useActionStore.getState();
  const { webSite } = useRepoStore.getState();
  const item = (
    id: string,
    label: string,
    icon: ReactNode,
    run: () => void,
    danger = false,
  ): ContextMenuItem => ({
    type: 'item',
    id,
    label,
    icon,
    danger,
    onSelect: () => {
      beforeRun();
      run();
    },
  });
  const worktreeItem = (): ContextMenuItem[] => {
    if (b.remote) {
      return [];
    }
    const own = worktrees.find((w) => w.branch === b.name && !w.isMissing);
    return [
      own
        ? item('worktree', 'Open Its Folder', <FolderGit2 size={13} />, () => void openWorktree(own.path))
        : item('worktree', 'Open in Its Own Folder…', <FolderGit2 size={13} />, () => void openWorktreeDialog(b.name)),
    ];
  };
  const items: ContextMenuItem[] = [];
  if (!b.current) {
    items.push(
      item('switch', b.remote ? 'Check Out' : 'Switch', <GitBranch size={13} />, () =>
        void switchBranch(b.name, b.remote),
      ),
      ...worktreeItem(),
      { type: 'separator', id: 'sep-1' },
      item('merge', `Merge into ${currentName}`, <GitMerge size={13} />, () => void mergeBranch(b.name)),
      item('rebase', `Rebase ${currentName} onto This`, <GitCompareArrows size={13} />, () =>
        void rebaseBranch(b.name),
      ),
    );
    const { hash } = b;
    if (hash) {
      items.push(
        item('compare', `Show Changes Since ${currentName}`, <FileDiff size={13} />, () =>
          void compareWithCurrent(hash),
        ),
      );
    }
  }
  if (!b.remote) {
    items.push(
      ...(b.current ? [] : [{ type: 'separator' as const, id: 'sep-2' }]),
      item('rename', 'Rename…', <Pencil size={13} />, () => openDialog({ kind: 'renameBranch', name: b.name })),
      item('upstream', 'Set Upstream…', <ArrowUpDown size={13} />, () =>
        openDialog({ kind: 'upstream', branch: b.name, upstream: b.upstream }),
      ),
    );
    if (!b.current) {
      items.push(item('delete', 'Delete', <Trash2 size={13} />, () => void deleteBranch(b.name, false), true));
    }
  }
  if (b.remote) {
    items.push(
      ...(b.current ? [] : [{ type: 'separator' as const, id: 'sep-2' }]),
      item('delete-remote', 'Delete on Remote…', <Trash2 size={13} />, () =>
        openDialog({ kind: 'deleteRemoteBranch', name: b.name }), true),
    );
  }
  if (webSite && (!b.remote || b.name.startsWith(`${webSite.remote}/`))) {
    const target = { name: b.name, isRemote: b.remote };
    const request = webSite.name === 'GitLab' ? 'Merge Request' : 'Pull Request';
    items.push(
      { type: 'separator', id: 'sep-web' },
      item('new-request', `New ${request} on ${webSite.name}…`, <GitPullRequestArrow size={13} />, () =>
        void openWebLink({ kind: 'newRequest', ...target }),
      ),
      item('open-web', `Open on ${webSite.name}`, <ExternalLink size={13} />, () =>
        void openWebLink({ kind: 'branch', ...target }),
      ),
    );
  }
  return items;
}
