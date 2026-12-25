import {
  ArrowUp,
  Check,
  ChevronRight,
  Eraser,
  Folder,
  FolderGit2,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  Globe,
  MoreHorizontal,
  Plus,
  Search,
  Tag,
  Trash2,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { buildRefRows, type RefRow } from '../../lib/refsTree';
import type { WorktreeInfo } from '../../../shared/protocol';
import { useActionStore } from '../../store/actionStore';
import { useRepoStore } from '../../store/repoStore';
import { branchMenuItems } from '../BranchActions';
import { ContextMenu, type ContextMenuItem } from '../ContextMenu';

const ALL = '--all';
const INDENT = 14;

function describe(row: Extract<RefRow, { type: 'ref' }>): string {
  if (row.item.kind === 'tag') {
    const { name, date, subject } = row.item.tag;
    return [name, date, subject].filter(Boolean).join('\n');
  }
  const { name, upstream, lastCommitDate, lastCommitSubject } = row.item.branch;
  return [name, upstream && `Tracks ${upstream}`, lastCommitDate, lastCommitSubject]
    .filter(Boolean)
    .join('\n');
}

/** Branches and tags beside the commit list: a click shows the history of one of them */
export function RefsPane() {
  const branches = useRepoStore((s) => s.branches);
  const tags = useRepoStore((s) => s.tags);
  const shown = useRepoStore((s) => (s.logQuery.lines ? null : (s.logQuery.branch ?? ALL)));
  const currentName = useRepoStore((s) => s.status?.branch.name);
  const repoRoot = useRepoStore((s) => s.activeRepoRoot);
  const logCommits = useRepoStore((s) => s.logCommits);
  const { loadBranches, loadTags, setLogQuery, runCommitAction } = useRepoStore.getState();
  const {
    switchBranch,
    openPushTagDialog,
    deleteTag,
    openDialog,
    loadWorktrees,
    openWorktree,
    openWorktreeDialog,
    openRemotesDialog,
    openCleanUpDialog,
    openContributorsDialog,
  } = useActionStore.getState();
  const worktrees = useActionStore((s) => s.worktrees);

  const [filter, setFilter] = useState('');
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  // The log is read again after everything that can move a branch or a tag
  useEffect(() => {
    void loadBranches();
    void loadTags();
    void loadWorktrees();
  }, [repoRoot, logCommits, loadBranches, loadTags, loadWorktrees]);

  const rows = useMemo(() => buildRefRows(branches, tags, filter, toggled), [branches, tags, filter, toggled]);

  const show = (rev: string) => setLogQuery({ branch: rev, lines: undefined });
  const toggle = (id: string) =>
    setToggled((before) => {
      const next = new Set(before);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });

  const openMenu = (row: Extract<RefRow, { type: 'ref' }>, x: number, y: number) => {
    if (row.item.kind === 'branch') {
      setMenu({ x, y, items: branchMenuItems(row.item.branch, currentName) });
      return;
    }
    const { name, hash } = row.item.tag;
    setMenu({
      x,
      y,
      items: [
        {
          type: 'item',
          id: 'checkout',
          label: 'Checkout Tag (Detached)',
          icon: <GitCommitHorizontal size={13} />,
          onSelect: () => void runCommitAction('checkout', hash),
        },
        {
          type: 'item',
          id: 'push',
          label: 'Push Tag…',
          icon: <ArrowUp size={13} />,
          onSelect: () => void openPushTagDialog(name),
        },
        { type: 'separator', id: 'sep' },
        {
          type: 'item',
          id: 'delete',
          label: 'Delete Tag',
          icon: <Trash2 size={13} />,
          danger: true,
          onSelect: () => void deleteTag(name),
        },
      ],
    });
  };

  const openMore = (x: number, y: number) =>
    setMenu({
      x,
      y,
      items: [
        {
          type: 'item',
          id: 'worktree',
          label: 'New Worktree…',
          icon: <Plus size={13} />,
          onSelect: () => void openWorktreeDialog(),
        },
        {
          type: 'item',
          id: 'remotes',
          label: 'Remotes…',
          icon: <Globe size={13} />,
          onSelect: () => void openRemotesDialog(),
        },
        {
          type: 'item',
          id: 'clean-up',
          label: 'Clean Up Branches…',
          icon: <Eraser size={13} />,
          onSelect: () => void openCleanUpDialog(),
        },
        {
          type: 'item',
          id: 'contributors',
          label: 'Contributors…',
          icon: <Users size={13} />,
          onSelect: () => void openContributorsDialog(),
        },
      ],
    });

  const openWorktreeMenu = (worktree: WorktreeInfo, x: number, y: number) =>
    setMenu({
      x,
      y,
      items: [
        {
          type: 'item',
          id: 'open',
          label: 'Open in New Window',
          icon: <FolderOpen size={13} />,
          disabled: worktree.isMissing || worktree.isCurrent || worktree.isBare,
          onSelect: () => void openWorktree(worktree.path),
        },
        { type: 'separator', id: 'sep' },
        {
          type: 'item',
          id: 'remove',
          label: 'Remove Worktree…',
          icon: <Trash2 size={13} />,
          danger: true,
          disabled: worktree.isMain || worktree.isCurrent || worktree.isLocked,
          onSelect: () => openDialog({ kind: 'removeWorktree', worktree, isDirty: false }),
        },
      ],
    });

  const wanted = filter.trim().toLowerCase();
  // A single one is just the repository itself
  const shownWorktrees =
    worktrees.length > 1
      ? worktrees.filter((w) => `${w.name} ${w.branch ?? ''}`.toLowerCase().includes(wanted))
      : [];
  const isWorktreesOpen = wanted !== '' || !toggled.has('worktrees');

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step !== undefined && !e.altKey) {
      e.preventDefault();
      items[Math.max(0, Math.min(items.length - 1, at + step))]?.focus();
      return;
    }
    const target = items[at];
    if (!target) {
      return;
    }
    const isOpen = target.getAttribute('aria-expanded');
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      target.click();
    } else if ((e.key === 'ArrowRight' && isOpen === 'false') || (e.key === 'ArrowLeft' && isOpen === 'true')) {
      e.preventDefault();
      target.click();
    }
  };

  return (
    <>
      <nav className="dl-refs-pane" aria-label="Branches and tags">
        <div className="dl-refs-head">
          <div className="dl-filter-wrap">
            <Search size={12} style={{ color: 'var(--jb-text-dim)', flexShrink: 0 }} />
            <input
              className="dl-filter-input"
              placeholder="Branch or tag…"
              aria-label="Filter branches and tags"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => {
                const first = rows.find((r) => r.type === 'ref');
                if (e.key === 'Enter' && filter.trim() && first) {
                  show(first.rev);
                }
              }}
            />
          </div>
          <button
            type="button"
            className="dl-icon-btn"
            title="Worktrees, remotes, contributors and more"
            aria-label="More"
            aria-haspopup="menu"
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              openMore(box.left, box.bottom + 2);
            }}
          >
            <MoreHorizontal size={14} />
          </button>
        </div>
        <div ref={listRef} className="dl-refs-list" role="tree" aria-label="Branches and tags" onKeyDown={onKeyDown}>
          <div
            className={`dl-ref-row ${shown === ALL ? 'selected' : ''}`}
            role="treeitem"
            aria-selected={shown === ALL}
            tabIndex={0}
            onClick={() => show(ALL)}
          >
            <GitBranch size={13} className="dl-ref-icon" />
            <span className="dl-ref-label">All branches</span>
          </div>
          {rows.map((row) => {
            const indent = { paddingLeft: 8 + row.depth * INDENT };
            if (row.type === 'more') {
              return (
                <div key={row.id} className="dl-ref-more" style={indent}>
                  {row.label}
                </div>
              );
            }
            if (row.type !== 'ref') {
              return (
                <div
                  key={row.id}
                  className={`dl-ref-row ${row.type}`}
                  style={indent}
                  role="treeitem"
                  aria-expanded={row.isOpen}
                  tabIndex={-1}
                  onClick={() => toggle(row.id)}
                >
                  <span className={`dl-chevron ${row.isOpen ? 'open' : ''}`}>
                    <ChevronRight size={12} />
                  </span>
                  {row.type === 'folder' && <Folder size={13} className="dl-ref-icon" />}
                  <span className="dl-ref-label">{row.label}</span>
                  <span className="dl-ref-count">{row.count}</span>
                </div>
              );
            }
            const branch = row.item.kind === 'branch' ? row.item.branch : null;
            const isShown = shown === row.rev;
            return (
              <div
                key={row.id}
                className={`dl-ref-row ${isShown ? 'selected' : ''} ${branch?.current ? 'current' : ''}`}
                style={indent}
                role="treeitem"
                aria-selected={isShown}
                tabIndex={-1}
                title={describe(row)}
                onClick={() => show(row.rev)}
                onDoubleClick={() => branch && !branch.current && void switchBranch(branch.name, branch.remote)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openMenu(row, e.clientX, e.clientY);
                }}
              >
                {branch?.current ? (
                  <Check size={13} className="dl-ref-icon" />
                ) : branch ? (
                  <GitBranch size={13} className="dl-ref-icon" />
                ) : (
                  <Tag size={12} className="dl-ref-icon tag" />
                )}
                <span className="dl-ref-label">{row.label}</span>
                {branch && (Boolean(branch.ahead) || Boolean(branch.behind)) && (
                  <span className="dl-ab-badge">
                    {[branch.ahead && `↑${branch.ahead}`, branch.behind && `↓${branch.behind}`]
                      .filter(Boolean)
                      .join(' ')}
                  </span>
                )}
                {branch?.upstreamGone && (
                  <span className="dl-ab-badge" title="Its branch on the remote was deleted">
                    gone
                  </span>
                )}
              </div>
            );
          })}
          {shownWorktrees.length > 0 && (
            <div
              className="dl-ref-row section"
              style={{ paddingLeft: 8 }}
              role="treeitem"
              aria-expanded={isWorktreesOpen}
              tabIndex={-1}
              onClick={() => toggle('worktrees')}
            >
              <span className={`dl-chevron ${isWorktreesOpen ? 'open' : ''}`}>
                <ChevronRight size={12} />
              </span>
              <span className="dl-ref-label">Worktrees</span>
              <span className="dl-ref-count">{shownWorktrees.length}</span>
            </div>
          )}
          {isWorktreesOpen &&
            shownWorktrees.map((w) => (
              <div
                key={w.path}
                className={`dl-ref-row ${w.isCurrent ? 'current' : ''}`}
                style={{ paddingLeft: 8 + INDENT }}
                role="treeitem"
                aria-selected={false}
                tabIndex={-1}
                title={[w.path, w.branch ?? `On ${w.hash.slice(0, 7)}`, w.isMissing && 'Its folder is gone']
                  .filter(Boolean)
                  .join('\n')}
                onClick={() => w.hash && show(w.branch ?? w.hash)}
                onDoubleClick={() => !w.isCurrent && !w.isMissing && void openWorktree(w.path)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openWorktreeMenu(w, e.clientX, e.clientY);
                }}
              >
                <FolderGit2 size={13} className="dl-ref-icon" />
                <span className="dl-ref-label">{w.name}</span>
                {w.isMissing && <span className="dl-ab-badge">gone</span>}
              </div>
            ))}
          {rows.length === 0 && shownWorktrees.length === 0 && filter.trim() && <div className="dl-ref-more">Nothing matches.</div>}
        </div>
      </nav>
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
    </>
  );
}
