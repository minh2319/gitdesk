import type { BranchListItem, TagListItem } from '../../shared/protocol';

export type RefItem = { kind: 'branch'; branch: BranchListItem } | { kind: 'tag'; tag: TagListItem };

export type RefRow =
  | { type: 'section'; id: string; label: string; count: number; depth: 0; isOpen: boolean }
  | { type: 'folder'; id: string; label: string; count: number; depth: number; isOpen: boolean }
  | { type: 'ref'; id: string; label: string; depth: number; rev: string; item: RefItem }
  | { type: 'more'; id: string; label: string; depth: number };

interface Folder {
  folders: Map<string, Folder>;
  refs: Array<{ name: string; label: string; item: RefItem }>;
  count: number;
}

/** A repository can have thousands of tags; past this many in one section, the filter finds the rest */
export const MAX_REFS_PER_SECTION = 500;

/** What to pass to git: the short name of a tag could also be a branch */
export function revOf(item: RefItem): string {
  return item.kind === 'tag' ? `refs/tags/${item.tag.name}` : item.branch.name;
}

const nameOf = (item: RefItem) => (item.kind === 'tag' ? item.tag.name : item.branch.name);

function toFolders(items: RefItem[]): Folder {
  const root: Folder = { folders: new Map(), refs: [], count: 0 };
  for (const item of items) {
    const parts = nameOf(item).split('/');
    const label = parts.pop()!;
    let folder = root;
    folder.count += 1;
    for (const part of parts) {
      let next = folder.folders.get(part);
      if (!next) {
        next = { folders: new Map(), refs: [], count: 0 };
        folder.folders.set(part, next);
      }
      next.count += 1;
      folder = next;
    }
    folder.refs.push({ name: nameOf(item), label, item });
  }
  return root;
}

/**
 * The rows of the branches pane, folders from the slashes in the names. `toggled` holds the ids that
 * are not as they start out: tags and remotes start closed, all else open. A filter opens everything.
 */
export function buildRefRows(
  branches: BranchListItem[],
  tags: TagListItem[],
  filter: string,
  toggled: ReadonlySet<string>,
): RefRow[] {
  const q = filter.trim().toLowerCase();
  const matches = (item: RefItem) => !q || nameOf(item).toLowerCase().includes(q);
  const branchItems = (remote: boolean) =>
    branches
      .filter((b) => b.remote === remote)
      .map((branch): RefItem => ({ kind: 'branch', branch }))
      .filter(matches);
  const sections = [
    { id: 'local', label: 'Local', items: branchItems(false), startsOpen: true },
    { id: 'remote', label: 'Remote', items: branchItems(true), startsOpen: false },
    {
      id: 'tags',
      label: 'Tags',
      items: tags.map((tag): RefItem => ({ kind: 'tag', tag })).filter(matches),
      startsOpen: false,
    },
  ];
  const rows: RefRow[] = [];
  const addFolder = (folder: Folder, path: string, depth: number) => {
    for (const [name, inner] of folder.folders) {
      const id = `${path}/${name}`;
      const isOpen = Boolean(q) || !toggled.has(id);
      rows.push({ type: 'folder', id, label: name, count: inner.count, depth, isOpen });
      if (isOpen) {
        addFolder(inner, id, depth + 1);
      }
    }
    for (const ref of folder.refs) {
      rows.push({
        type: 'ref',
        id: `${path}:${ref.name}`,
        label: ref.label,
        depth,
        rev: revOf(ref.item),
        item: ref.item,
      });
    }
  };
  for (const { id, label, items, startsOpen } of sections) {
    if (items.length === 0) {
      continue;
    }
    const isOpen = Boolean(q) || toggled.has(id) !== startsOpen;
    rows.push({ type: 'section', id, label, count: items.length, depth: 0, isOpen });
    if (!isOpen) {
      continue;
    }
    addFolder(toFolders(items.slice(0, MAX_REFS_PER_SECTION)), id, 1);
    if (items.length > MAX_REFS_PER_SECTION) {
      const rest = items.length - MAX_REFS_PER_SECTION;
      rows.push({ type: 'more', id: `${id}-more`, label: `${rest} more, use the filter`, depth: 1 });
    }
  }
  return rows;
}
