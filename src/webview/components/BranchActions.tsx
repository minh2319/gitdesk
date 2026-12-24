import { GitBranch, GitCompareArrows, GitMerge, Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { BranchListItem } from '../../shared/protocol';
import { useActionStore } from '../store/actionStore';
import type { ContextMenuItem } from './ContextMenu';

/** What can be done with a branch, the same wherever it is listed */
export function branchMenuItems(
  b: BranchListItem,
  currentName: string | undefined,
  beforeRun: () => void = () => undefined,
): ContextMenuItem[] {
  const { switchBranch, mergeBranch, rebaseBranch, deleteBranch, openDialog } = useActionStore.getState();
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
  const items: ContextMenuItem[] = [];
  if (!b.current) {
    items.push(
      item('switch', b.remote ? 'Check Out' : 'Switch', <GitBranch size={13} />, () =>
        void switchBranch(b.name, b.remote),
      ),
      { type: 'separator', id: 'sep-1' },
      item('merge', `Merge into ${currentName}`, <GitMerge size={13} />, () => void mergeBranch(b.name)),
      item('rebase', `Rebase ${currentName} onto This`, <GitCompareArrows size={13} />, () =>
        void rebaseBranch(b.name),
      ),
    );
  }
  if (!b.remote) {
    items.push(
      ...(b.current ? [] : [{ type: 'separator' as const, id: 'sep-2' }]),
      item('rename', 'Rename…', <Pencil size={13} />, () => openDialog({ kind: 'renameBranch', name: b.name })),
    );
    if (!b.current) {
      items.push(item('delete', 'Delete', <Trash2 size={13} />, () => void deleteBranch(b.name, false), true));
    }
  }
  return items;
}
