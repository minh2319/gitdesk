import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Columns2,
  Code,
  Copy,
  ExternalLink,
  FileCode2,
  History,
  FileDiff,
  FoldVertical,
  GitBranch,
  GitCommitHorizontal,
  GitCompare,
  GitPullRequestArrow,
  Link,
  Link2,
  Link2Off,
  ListOrdered,
  Loader2,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  AppWindow,
  PanelBottom,
  PanelLeft,
  PanelRight,
  RefreshCw,
  RotateCcw,
  Rows3,
  Save,
  Search,
  Tag,
  Trash2,
  UnfoldVertical,
  User,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import {
  computeCommitGraphLayout,
  GRAPH_LANE_COLORS,
  type GraphRowLayout,
} from '../../../shared/gitGraph';
import type {
  CommitFileChange,
  DisplayStatus,
  GitLogCommit,
  LogColumn,
  RebasePlanItem,
  WebLinkTarget,
} from '../../../shared/protocol';
import { copyText } from '../../lib/copyText';
import { describeShortcut } from '../../lib/platform';
import { useActionStore } from '../../store/actionStore';
import { useRepoStore } from '../../store/repoStore';
import { IssueText } from '../IssueText';
import { AuthorBadge } from '../AuthorBadge';
import { ContextMenu, type ContextMenuItem } from '../ContextMenu';
import { BinaryDiff } from '../diff/BinaryDiff';
import { SideBySideDiff } from '../diff/SideBySideDiff';
import { UnifiedDiff } from '../diff/UnifiedDiff';
import { FloatingFrame } from '../FloatingFrame';
import { paneStyle, Splitter, usePaneSize } from '../Splitter';
import { RefsPane } from './RefsPane';
import { InteractiveRebaseModal } from './InteractiveRebaseModal';

const ROW_HEIGHT = 28;
const LANE_STEP = 14;
const OVERSCAN = 14;

const LOG_COLUMNS: { id: LogColumn; label: string; width: number; min: number }[] = [
  { id: 'author', label: 'Author', width: 128, min: 50 },
  { id: 'date', label: 'Date', width: 96, min: 50 },
  { id: 'hash', label: 'Hash', width: 62, min: 44 },
];

/** A grip on the left edge of a column heading: the columns sit on the right, so they grow leftwards */
function ColumnGrip({ column }: { column: (typeof LOG_COLUMNS)[number] }) {
  const pane = usePaneSize(`log.col.${column.id}`);
  const drag = useRef<{ start: number; startWidth: number; last: number } | null>(null);
  return (
    <span
      className="dl-log-col-grip"
      role="separator"
      aria-orientation="vertical"
      aria-label={`${column.label} column width`}
      title="Drag to resize, double-click to reset"
      onPointerDown={(e) => {
        if (e.button !== 0) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        const startWidth = pane.size ?? column.width;
        drag.current = { start: e.clientX, startWidth, last: startWidth };
        document.body.classList.add('dl-resizing-x');
      }}
      onPointerMove={(e) => {
        const current = drag.current;
        if (current) {
          current.last = Math.round(Math.max(column.min, Math.min(480, current.startWidth - (e.clientX - current.start))));
          pane.setDragging(current.last);
        }
      }}
      onPointerUp={(e) => {
        const current = drag.current;
        drag.current = null;
        document.body.classList.remove('dl-resizing-x');
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        if (current) {
          pane.save(current.last === current.startWidth && pane.size === undefined ? undefined : current.last);
        }
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        pane.save(undefined);
      }}
    />
  );
}

const STATUS_LETTER: Record<DisplayStatus, string> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  untracked: '?',
  conflicted: '!',
};

function laneX(lane: number): number {
  return 10 + lane * LANE_STEP;
}

function edgePath(x1: number, y1: number, x2: number, y2: number): string {
  if (x1 === x2) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  const midY = (y1 + y2) / 2;
  return `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
}

function GraphCell({
  row,
  isHead,
  svgWidth,
}: {
  row: GraphRowLayout;
  isHead: boolean;
  svgWidth: number;
}) {
  const cy = ROW_HEIGHT / 2;
  const cx = laneX(row.lane);
  const nodeColor = GRAPH_LANE_COLORS[row.colorIndex % GRAPH_LANE_COLORS.length];

  return (
    <svg
      className="dl-log-graph-svg"
      width={svgWidth}
      height={ROW_HEIGHT}
      viewBox={`0 0 ${svgWidth} ${ROW_HEIGHT}`}
    >
      {row.passThrough.map((e, i) => (
        <path
          key={`pt-${i}`}
          d={edgePath(laneX(e.fromLane), 0, laneX(e.toLane), ROW_HEIGHT)}
          stroke={GRAPH_LANE_COLORS[e.colorIndex % GRAPH_LANE_COLORS.length]}
          strokeWidth={1.7}
          fill="none"
          strokeOpacity={0.82}
        />
      ))}
      {row.topEdges.map((e, i) => (
        <path
          key={`top-${i}`}
          d={edgePath(laneX(e.fromLane), 0, laneX(e.toLane), cy)}
          stroke={GRAPH_LANE_COLORS[e.colorIndex % GRAPH_LANE_COLORS.length]}
          strokeWidth={1.7}
          fill="none"
          strokeOpacity={0.9}
        />
      ))}
      {row.bottomEdges.map((e, i) => (
        <path
          key={`bot-${i}`}
          d={edgePath(laneX(e.fromLane), cy, laneX(e.toLane), ROW_HEIGHT)}
          stroke={GRAPH_LANE_COLORS[e.colorIndex % GRAPH_LANE_COLORS.length]}
          strokeWidth={1.7}
          fill="none"
          strokeOpacity={0.9}
        />
      ))}
      {isHead ? (
        <>
          <circle cx={cx} cy={cy} r={5.2} fill="var(--jb-canvas)" stroke={nodeColor} strokeWidth={2} />
          <circle cx={cx} cy={cy} r={2.2} fill={nodeColor} />
        </>
      ) : (
        <circle cx={cx} cy={cy} r={3.6} fill={nodeColor} stroke="var(--jb-canvas)" strokeWidth={1.2} />
      )}
    </svg>
  );
}

export function GitLogWorkspace() {
  const logCommits = useRepoStore((s) => s.logCommits);
  const logHasMore = useRepoStore((s) => s.logHasMore);
  const logLoading = useRepoStore((s) => s.logLoading);
  const logQuery = useRepoStore((s) => s.logQuery);
  const branches = useRepoStore((s) => s.branches);
  const webSite = useRepoStore((s) => s.webSite);
  const selectedCommitHash = useRepoStore((s) => s.selectedCommitHash);
  const commitDetail = useRepoStore((s) => s.commitDetail);
  const commitDetailLoading = useRepoStore((s) => s.commitDetailLoading);
  const selectedCommitFile = useRepoStore((s) => s.selectedCommitFile);
  const commitDiffMode = useRepoStore((s) => s.commitDiffMode);
  const commitDiffDoc = useRepoStore((s) => s.commitDiffDoc);
  const commitDiffLoading = useRepoStore((s) => s.commitDiffLoading);
  const logActionBusy = useRepoStore((s) => s.logActionBusy);
  const codeFontSize = useRepoStore((s) => s.codeFontSize);
  const logDiffMaximized = useRepoStore((s) => s.logDiffMaximized);
  const pinnedCommitDiff = useRepoStore((s) => s.pinnedCommitDiff);
  const setLogDiffMaximized = useRepoStore((s) => s.setLogDiffMaximized);
  const openCommitDiffTab = useRepoStore((s) => s.openCommitDiffTab);
  const logDiffPlacement = useRepoStore((s) => s.logDiffPlacement);
  const setLogDiffPlacement = useRepoStore((s) => s.setLogDiffPlacement);
  const logHiddenColumns = useRepoStore((s) => s.logHiddenColumns);
  const toggleLogColumn = useRepoStore((s) => s.toggleLogColumn);
  const logRefsHidden = useRepoStore((s) => s.logRefsHidden);
  const toggleLogRefs = useRepoStore((s) => s.toggleLogRefs);
  const compareFromHash = useRepoStore((s) => s.compareFromHash);
  const followingGitLog = useRepoStore((s) => s.followingGitLog);
  const setFollowingGitLog = useRepoStore((s) => s.setFollowingGitLog);
  const compareWithSelectedCommit = useRepoStore((s) => s.compareWithSelectedCommit);
  const stepCommitFile = useRepoStore((s) => s.stepCommitFile);
  const viewMode = useRepoStore((s) => s.viewMode);
  const setViewMode = useRepoStore((s) => s.setViewMode);
  const paneSizes = useRepoStore((s) => s.paneSizes);
  const diffRightPane = usePaneSize('log.diffRight');
  const diffOnRight = logDiffPlacement === 'right';
  // The diff floats over the Git Log in a window of its own, and the commit list fills the page
  const [floating, setFloating] = useState(false);
  const hasDiff = Boolean(selectedCommitFile && commitDetail);
  const dockedDiff = hasDiff && !floating;
  const isLocalDiff = commitDiffMode === 'compareLocal';
  const leftDiffLabel = isLocalDiff
    ? `Commit ${commitDetail?.shortHash}`
    : commitDetail?.parents[0]
      ? `Parent ${commitDetail.parents[0].slice(0, 7)}`
      : 'Empty (Initial Commit)';
  const rightDiffLabel = isLocalDiff ? 'Working Tree (Local)' : `Commit ${commitDetail?.shortHash}`;
  const shownColumns = LOG_COLUMNS.filter((c) => !logHiddenColumns.includes(c.id));
  const columnWidths = Object.fromEntries(
    LOG_COLUMNS.map((c) => [`--dl-log-col-${c.id}`, `${paneSizes[`log.col.${c.id}`] ?? c.width}px`]),
  );
  const refsPane = usePaneSize('log.refs');
  const inspectorPane = usePaneSize('log.inspector');
  const diffPane = usePaneSize('log.diff');
  const commitMessagePane = usePaneSize('log.commitMessage');

  const loadGitLog = useRepoStore((s) => s.loadGitLog);
  const setLogQuery = useRepoStore((s) => s.setLogQuery);
  const selectCommit = useRepoStore((s) => s.selectCommit);
  const selectCommitFile = useRepoStore((s) => s.selectCommitFile);
  const closeCommitDiff = useRepoStore((s) => s.closeCommitDiff);
  const runCommitAction = useRepoStore((s) => s.runCommitAction);
  const createBranchAtCommit = useRepoStore((s) => s.createBranchAtCommit);
  const { openDialog, openPushTagDialog, deleteTag, openWebLink, copyWebLink, copyPatch, savePatch } =
    useActionStore.getState();
  const saveCompareLocalContent = useRepoStore((s) => s.saveCompareLocalContent);
  const getRebasePlan = useRepoStore((s) => s.getRebasePlan);
  const runInteractiveRebase = useRepoStore((s) => s.runInteractiveRebase);
  const showToast = useRepoStore((s) => s.showToast);

  // Debounced local filter inputs
  const [searchInput, setSearchInput] = useState(logQuery.search ?? '');
  const [authorInput, setAuthorInput] = useState(logQuery.author ?? '');
  const [pathInput, setPathInput] = useState(logQuery.path ?? '');
  const [contentInput, setContentInput] = useState(logQuery.content ?? '');

  // Filters also change from elsewhere, such as the history of a file or the commits of one person.
  // Without this, the old text of a field would be put back a moment later.
  useEffect(() => setSearchInput(logQuery.search ?? ''), [logQuery.search]);
  useEffect(() => setAuthorInput(logQuery.author ?? ''), [logQuery.author]);
  useEffect(() => setContentInput(logQuery.content ?? ''), [logQuery.content]);
  useEffect(() => {
    setPathInput(logQuery.path ?? '');
  }, [logQuery.path]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (
        searchInput !== (logQuery.search ?? '') ||
        authorInput !== (logQuery.author ?? '') ||
        pathInput !== (logQuery.path ?? '') ||
        contentInput !== (logQuery.content ?? '')
      ) {
        setLogQuery({
          search: searchInput,
          author: authorInput,
          path: pathInput,
          content: contentInput,
        });
      }
    }, 240);
    return () => window.clearTimeout(t);
  }, [searchInput, authorInput, pathInput, contentInput, logQuery, setLogQuery]);

  // Virtual scrolling state
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(500);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) {
      return;
    }
    setViewportHeight(el.clientHeight || 500);
    const ro = new ResizeObserver(() => {
      setViewportHeight(el.clientHeight || 500);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isListFiltered = Boolean(
    logQuery.lines ||
      logQuery.search?.trim() ||
      logQuery.author?.trim() ||
      logQuery.path?.trim() ||
      logQuery.content ||
      logQuery.sinceDays,
  );
  const graphRows = useMemo(
    () => computeCommitGraphLayout(logCommits, isListFiltered),
    [logCommits, isListFiltered],
  );
  const maxVisibleLanes = useMemo(
    () => Math.min(12, graphRows.reduce((most, r) => Math.max(most, r.laneCount), 2)),
    [graphRows],
  );
  const graphColWidth = Math.max(40, 14 + maxVisibleLanes * LANE_STEP);

  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endIndex = Math.min(logCommits.length, startIndex + visibleCount);
  const totalHeight = logCommits.length * ROW_HEIGHT;

  // Embedded diff local controls
  const [diffHunkIdx, setDiffHunkIdx] = useState(0);
  const [diffHunkSeq, setDiffHunkSeq] = useState(0);
  const [diffCollapse, setDiffCollapse] = useState(false);
  const [diffExpandedFolds, setDiffExpandedFolds] = useState<string[]>([]);
  const compareDirty = useRepoStore((s) => s.compareDirty);
  const setCompareDraft = useRepoStore((s) => s.setCompareDraft);
  const markCompareDirty = useRepoStore((s) => s.markCompareDirty);

  useEffect(() => {
    setDiffHunkIdx(0);
    setDiffHunkSeq((n) => n + 1);
    setDiffExpandedFolds([]);
  }, [commitDiffDoc?.path, commitDiffMode, commitDetail?.hash]);

  // Context menu & action modals
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);
  const [confirmHardReset, setConfirmHardReset] = useState<GitLogCommit | null>(null);
  const [branchModalCommit, setBranchModalCommit] = useState<GitLogCommit | null>(null);
  const [newBranchName, setNewBranchName] = useState('');
  const [rebaseModal, setRebaseModal] = useState<{
    ontoHash: string;
    ontoShortHash: string;
    items: RebasePlanItem[];
  } | null>(null);

  const openInteractiveRebase = async (commit: GitLogCommit) => {
    try {
      const plan = await getRebasePlan(commit.hash);
      if (plan.length === 0) {
        showToast(
          'info',
          `No commits between ${commit.shortHash} and HEAD to rebase (pick an older ancestor commit).`,
        );
        return;
      }
      setRebaseModal({ ontoHash: commit.hash, ontoShortHash: commit.shortHash, items: plan });
    } catch (err) {
      showToast('error', `Could not load rebase plan: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const webMenuItems = (target: WebLinkTarget): ContextMenuItem[] =>
    webSite
      ? [
          { type: 'separator', id: 'sep-web' },
          {
            type: 'item',
            id: 'open-web',
            label: `Open on ${webSite.name}`,
            icon: <ExternalLink size={13} />,
            onSelect: () => void openWebLink(target),
          },
          {
            type: 'item',
            id: 'copy-web',
            label: `Copy ${webSite.name} Link`,
            icon: <Link size={13} />,
            onSelect: () => void copyWebLink(target),
          },
        ]
      : [];

  const openCommitContextMenu = (commit: GitLogCommit, x: number, y: number) => {
    const items: ContextMenuItem[] = [
      {
        type: 'item',
        id: 'compare-commits',
        label: selectedCommitHash && selectedCommitHash !== commit.hash
          ? `Compare with ${selectedCommitHash.slice(0, 7)}`
          : 'Compare with Selected Commit',
        hint: describeShortcut('Mod+Click'),
        icon: <GitCompare size={13} style={{ color: 'var(--jb-accent)' }} />,
        disabled: !selectedCommitHash || selectedCommitHash === commit.hash,
        onSelect: () => void compareWithSelectedCommit(commit.hash),
      },
      { type: 'separator', id: 'sep-compare' },
      {
        type: 'item',
        id: 'interactive-rebase',
        label: 'Interactive Rebase from Here…',
        icon: <ListOrdered size={13} style={{ color: 'var(--jb-amber)' }} />,
        disabled: logActionBusy,
        onSelect: () => void openInteractiveRebase(commit),
      },
      {
        type: 'item',
        id: 'cherry-pick',
        label: 'Cherry-Pick Commit',
        icon: <GitPullRequestArrow size={13} style={{ color: 'var(--jb-status-added)' }} />,
        disabled: logActionBusy,
        onSelect: () => void runCommitAction('cherryPick', commit.hash),
      },
      {
        type: 'item',
        id: 'revert-commit',
        label: 'Revert Commit',
        icon: <RotateCcw size={13} />,
        disabled: logActionBusy,
        onSelect: () => void runCommitAction('revert', commit.hash),
      },
      {
        type: 'item',
        id: 'new-branch',
        label: 'New Branch from Here…',
        icon: <GitBranch size={13} style={{ color: 'var(--jb-status-modified)' }} />,
        disabled: logActionBusy,
        onSelect: () => {
          setNewBranchName('');
          setBranchModalCommit(commit);
        },
      },
      {
        type: 'item',
        id: 'new-tag',
        label: 'New Tag Here…',
        icon: <Tag size={13} style={{ color: 'var(--jb-amber)' }} />,
        disabled: logActionBusy,
        onSelect: () =>
          openDialog({
            kind: 'createTag',
            hash: commit.hash,
            shortHash: commit.shortHash,
            subject: commit.subject,
          }),
      },
      {
        type: 'item',
        id: 'checkout-commit',
        label: 'Checkout Commit (Detached)',
        icon: <GitCommitHorizontal size={13} />,
        disabled: logActionBusy,
        onSelect: () => void runCommitAction('checkout', commit.hash),
      },
      ...commit.refs
        .filter((ref) => ref.kind === 'tag')
        .flatMap((tag): ContextMenuItem[] => [
          { type: 'separator', id: `sep-tag-${tag.name}` },
          {
            type: 'item',
            id: `push-tag-${tag.name}`,
            label: `Push Tag ${tag.name}…`,
            icon: <ArrowUp size={13} />,
            disabled: logActionBusy,
            onSelect: () => void openPushTagDialog(tag.name),
          },
          {
            type: 'item',
            id: `delete-tag-${tag.name}`,
            label: `Delete Tag ${tag.name}`,
            icon: <Trash2 size={13} />,
            danger: true,
            disabled: logActionBusy,
            onSelect: () => void deleteTag(tag.name),
          },
        ]),
      { type: 'separator', id: 'sep-reset' },
      {
        type: 'item',
        id: 'reset-soft',
        label: 'Reset Branch Here (Soft)',
        icon: <RotateCcw size={13} />,
        disabled: logActionBusy,
        onSelect: () => void runCommitAction('resetSoft', commit.hash),
      },
      {
        type: 'item',
        id: 'reset-mixed',
        label: 'Reset Branch Here (Mixed)',
        icon: <RotateCcw size={13} />,
        disabled: logActionBusy,
        onSelect: () => void runCommitAction('resetMixed', commit.hash),
      },
      {
        type: 'item',
        id: 'reset-hard',
        label: 'Reset Branch Here (Hard)…',
        icon: <RotateCcw size={13} />,
        danger: true,
        disabled: logActionBusy,
        onSelect: () => setConfirmHardReset(commit),
      },
      { type: 'separator', id: 'sep-copy' },
      {
        type: 'item',
        id: 'copy-hash',
        label: `Copy Hash (${commit.shortHash})`,
        icon: <Copy size={13} />,
        onSelect: () => {
          void copyText(commit.hash).then(() => showToast('info', `Copied ${commit.shortHash}`));
        },
      },
      {
        type: 'item',
        id: 'copy-subject',
        label: 'Copy Commit Subject',
        icon: <Copy size={13} />,
        onSelect: () => {
          void copyText(commit.subject).then(() => showToast('info', 'Copied commit subject'));
        },
      },
      {
        type: 'item',
        id: 'copy-patch',
        label: 'Copy as Patch',
        icon: <ClipboardCopy size={13} />,
        onSelect: () => void copyPatch({ kind: 'commit', hash: commit.hash }),
      },
      {
        type: 'item',
        id: 'save-patch',
        label: 'Save as Patch…',
        icon: <Save size={13} />,
        onSelect: () => void savePatch({ kind: 'commit', hash: commit.hash }, `${commit.shortHash}.patch`),
      },
      ...webMenuItems({ kind: 'commit', hash: commit.hash }),
    ];
    setContextMenu({ x, y, items });
  };

  const openFileContextMenu = (file: CommitFileChange, x: number, y: number) => {
    const items: ContextMenuItem[] = [
      {
        type: 'item',
        id: 'show-commit-diff',
        label: 'Show Commit Diff',
        icon: <FileDiff size={13} />,
        onSelect: () => void selectCommitFile(file, 'commit'),
      },
      {
        type: 'item',
        id: 'compare-local',
        label: 'Compare with Local Working Tree',
        icon: <GitCommitHorizontal size={13} style={{ color: 'var(--jb-status-modified)' }} />,
        onSelect: () => void selectCommitFile(file, 'compareLocal'),
      },
      { type: 'separator', id: 'sep-fcopy' },
      {
        type: 'item',
        id: 'copy-path',
        label: 'Copy Relative Path',
        icon: <Copy size={13} />,
        onSelect: () => {
          void copyText(file.path).then(() => showToast('info', 'Copied relative path'));
        },
      },
      // The commit no longer holds a file that it deletes
      ...(commitDetail && file.status !== 'deleted'
        ? webMenuItems({ kind: 'file', hash: commitDetail.hash, path: file.path })
        : []),
    ];
    setContextMenu({ x, y, items });
  };

  const { lines } = logQuery;
  const hasActiveFilters = Boolean(
    lines ||
    searchInput.trim() ||
      authorInput.trim() ||
      pathInput.trim() ||
      contentInput ||
      logQuery.sinceDays ||
      (logQuery.branch && logQuery.branch !== '--all'),
  );

  const localBranches = useMemo(() => branches.filter((b) => !b.remote), [branches]);
  const remoteBranches = useMemo(() => branches.filter((b) => b.remote), [branches]);

  const onListKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (logCommits.length === 0 || e.altKey || e.metaKey || e.ctrlKey) {
      return;
    }
    const pageRows = Math.max(1, Math.floor(viewportHeight / ROW_HEIGHT) - 1);
    const current = logCommits.findIndex((c) => c.hash === selectedCommitHash);
    const moves: Record<string, number> = {
      ArrowDown: current + 1,
      ArrowUp: current - 1,
      PageDown: current + pageRows,
      PageUp: current - pageRows,
      Home: 0,
      End: logCommits.length - 1,
    };
    if (e.key === 'Enter') {
      const first = commitDetail?.files[0];
      if (first) {
        e.preventDefault();
        void selectCommitFile(first, 'commit');
      }
      return;
    }
    if (!(e.key in moves)) {
      return;
    }
    e.preventDefault();
    const target = Math.max(0, Math.min(logCommits.length - 1, current < 0 ? 0 : moves[e.key]));
    const commit = logCommits[target];
    if (!commit || commit.hash === selectedCommitHash) {
      return;
    }
    void selectCommit(commit.hash);
    // Keep the selected row in view
    const el = scrollRef.current;
    if (el) {
      const top = target * ROW_HEIGHT;
      if (top < el.scrollTop) {
        el.scrollTop = top;
      } else if (top + ROW_HEIGHT > el.scrollTop + el.clientHeight) {
        el.scrollTop = top + ROW_HEIGHT - el.clientHeight;
      }
    }
  };

  const openElsewhereItems = (): ContextMenuItem[] => [
    {
      type: 'item',
      id: 'float',
      label: floating ? 'Put Back in the Git Log' : 'Float Over the Git Log',
      hint: floating ? 'Esc' : undefined,
      icon: <PictureInPicture2 size={13} />,
      disabled: pinnedCommitDiff,
      onSelect: () => {
        if (!floating && logDiffMaximized) {
          setLogDiffMaximized(false);
        }
        setFloating(!floating);
      },
    },
    {
      type: 'item',
      id: 'new-tab',
      label: 'Open in New Editor Tab',
      icon: <ExternalLink size={13} />,
      onSelect: () => void openCommitDiffTab(),
    },
    {
      type: 'item',
      id: 'new-window',
      label: 'Open in New Window',
      icon: <AppWindow size={13} />,
      onSelect: () => void openCommitDiffTab(true),
    },
  ];

  const commitFiles = commitDetail?.files ?? [];
  const fileIndex = commitFiles.findIndex((f) => f.path === selectedCommitFile?.path);

  const totalDiffHunks = commitDiffDoc?.hunks.length ?? 0;
  const stepDiffHunk = (delta: 1 | -1) => {
    if (totalDiffHunks === 0) {
      return;
    }
    setDiffHunkIdx((cur) => (cur + delta + totalDiffHunks) % totalDiffHunks);
    setDiffHunkSeq((n) => n + 1);
  };

  return (
    <section
      className="dl-log-workspace"
      style={{ '--jb-code-font-size': `${codeFontSize}px`, ...columnWidths } as CSSProperties}
      onKeyDown={(e) => {
        // Alt+Up/Down moves lines while editing, so it only switches files elsewhere
        const editing = (e.target as HTMLElement).isContentEditable;
        if (e.altKey && !editing && selectedCommitFile && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault();
          void stepCommitFile(e.key === 'ArrowUp' ? -1 : 1);
        }
      }}
    >
      {/* IntelliJ-style Git Log Filter Bar */}
      <div className="dl-log-filters">
        <button
          type="button"
          className={`dl-icon-btn dl-refs-toggle ${logRefsHidden ? '' : 'active'}`}
          style={{ padding: '0 6px' }}
          title={logRefsHidden ? 'Show branches and tags' : 'Hide branches and tags'}
          aria-pressed={!logRefsHidden}
          onClick={toggleLogRefs}
        >
          <PanelLeft size={14} />
        </button>
        <div className="dl-filter-wrap" style={{ flex: 1.4, minWidth: 160 }}>
          <Search size={12} style={{ color: 'var(--jb-text-dim)', flexShrink: 0 }} />
          <input
            className="dl-filter-input"
            placeholder="Text or commit hash…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>

        {lines ? (
          <div
            className="dl-filter-wrap dl-lines-chip"
            title={`Only commits that changed these lines of ${lines.path}`}
          >
            <History size={12} />
            <span>
              {lines.start === lines.end ? `Line ${lines.start}` : `Lines ${lines.start}–${lines.end}`} of{' '}
              {lines.path.split('/').pop()}
            </span>
            <button type="button" aria-label="Show all commits" onClick={() => setLogQuery({ lines: undefined })}>
              <X size={12} />
            </button>
          </div>
        ) : (
          <select
            className="dl-select"
            value={logQuery.branch ?? '--all'}
            onChange={(e) => setLogQuery({ branch: e.target.value })}
            aria-label="Filter by branch"
            style={{ maxWidth: 190 }}
          >
            <option value="--all">All Branches</option>
            {logQuery.branch?.startsWith('refs/tags/') && (
              <option value={logQuery.branch}>{logQuery.branch.slice('refs/tags/'.length)}</option>
            )}
            {localBranches.length > 0 && (
              <optgroup label="Local">
                {localBranches.map((b) => (
                  <option key={`l-${b.name}`} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </optgroup>
            )}
            {remoteBranches.length > 0 && (
              <optgroup label="Remote">
                {remoteBranches.map((b) => (
                  <option key={`r-${b.name}`} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        )}

        <div className="dl-filter-wrap" style={{ width: 140, flex: '0 1 150px' }}>
          <User size={12} style={{ color: 'var(--jb-text-dim)', flexShrink: 0 }} />
          <input
            className="dl-filter-input"
            placeholder="Author…"
            value={authorInput}
            onChange={(e) => setAuthorInput(e.target.value)}
          />
        </div>

        {!lines && (
          <>
            <div className="dl-filter-wrap" style={{ width: 160, flex: '0 1 180px' }}>
              <FileCode2 size={12} style={{ color: 'var(--jb-text-dim)', flexShrink: 0 }} />
              <input
                className="dl-filter-input"
                placeholder="Path…"
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
              />
            </div>

            <div className="dl-filter-wrap" style={{ width: 170, flex: '0 1 190px' }}>
              <Code size={12} style={{ color: 'var(--jb-text-dim)', flexShrink: 0 }} />
              <input
                className="dl-filter-input"
                placeholder="Added or removed code…"
                title="Find the commits that added or removed this exact text"
                value={contentInput}
                onChange={(e) => setContentInput(e.target.value)}
              />
            </div>
          </>
        )}

        <select
          className="dl-select"
          value={logQuery.sinceDays ?? 0}
          onChange={(e) => setLogQuery({ sinceDays: Number(e.target.value) })}
          aria-label="Filter by date"
        >
          <option value={0}>Any Time</option>
          <option value={1}>Last 24 Hours</option>
          <option value={7}>Last 7 Days</option>
          <option value={30}>Last 30 Days</option>
          <option value={365}>Last Year</option>
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            className="dl-icon-btn"
            title="Clear all filters"
            onClick={() => {
              setSearchInput('');
              setAuthorInput('');
              setPathInput('');
              setContentInput('');
              setLogQuery({
                lines: undefined,
                search: '',
                branch: '--all',
                author: '',
                path: '',
                content: '',
                sinceDays: 0,
              });
            }}
          >
            <X size={13} />
            <span>Clear</span>
          </button>
        )}

        <button
          type="button"
          className="dl-icon-btn"
          disabled={logLoading}
          onClick={() => void loadGitLog(true)}
          title="Refresh Git Log"
        >
          {logLoading ? <Loader2 size={13} className="dl-spin" /> : <RefreshCw size={13} />}
        </button>
      </div>

      {/* Main Split: Top (Graph + Commit Inspector) and Optional Bottom (Commit Side-by-Side Diff) */}
      <div className={`dl-log-body ${diffOnRight ? 'diff-right' : ''}`}>
        {!(logDiffMaximized && dockedDiff) && (
        <div
          className={`dl-log-upper ${dockedDiff ? 'with-diff' : ''}`}
          style={
            dockedDiff && (diffOnRight ? diffRightPane : diffPane).size !== undefined
              ? { flex: '1 1 0' }
              : undefined
          }
        >
          {!logRefsHidden && (
            <>
              <div className="dl-refs-col" style={paneStyle(refsPane.size, 'width', 420)}>
                <RefsPane />
              </div>
              <Splitter
                pane={refsPane}
                orientation="vertical"
                min={130}
                reserve={420}
                label="Branches and tags"
              />
            </>
          )}

          {/* Virtualized Swim-Lane Graph Table */}
          <div className="dl-log-table-col">
            <div
              className="dl-log-table-head"
              title="Right-click to show or hide columns"
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  items: LOG_COLUMNS.map((c) => ({
                    type: 'item' as const,
                    id: `col-${c.id}`,
                    label: `Show ${c.label}`,
                    icon: logHiddenColumns.includes(c.id) ? <span style={{ width: 13 }} /> : <Check size={13} />,
                    onSelect: () => toggleLogColumn(c.id),
                  })),
                });
              }}
            >
              <span style={{ width: graphColWidth, flexShrink: 0 }}>Graph</span>
              <span style={{ flex: 1, minWidth: 0 }}>Commit</span>
              {shownColumns.map((c) => (
                <span key={c.id} className={`dl-log-col-${c.id} dl-log-col-head`}>
                  <ColumnGrip column={c} />
                  {c.label}
                </span>
              ))}
            </div>

            <div
              ref={scrollRef}
              className="dl-log-scroll"
              tabIndex={0}
              aria-label="Commits: arrow keys move, Enter opens the first file"
              onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
              onKeyDown={onListKeyDown}
            >
              {logCommits.length === 0 && !logLoading ? (
                <div className="dl-center-state">
                  <p>No commits match the current filters.</p>
                </div>
              ) : (
                <div style={{ height: totalHeight + (logHasMore ? 40 : 8), position: 'relative' }}>
                  {logCommits.slice(startIndex, endIndex).map((commit, offset) => {
                    const idx = startIndex + offset;
                    const rowLayout = graphRows[idx];
                    const isSelected = commit.hash === selectedCommitHash;
                    const isCompareFrom = commit.hash === compareFromHash;
                    const isHead = commit.refs.some((r) => r.isHead);

                    return (
                      <div
                        key={commit.hash}
                        className={`dl-log-row ${isSelected ? 'selected' : ''} ${isCompareFrom ? 'compare-from' : ''}`}
                        style={{ top: idx * ROW_HEIGHT, height: ROW_HEIGHT }}
                        onClick={(e) => {
                          if ((e.metaKey || e.ctrlKey) && selectedCommitHash) {
                            void compareWithSelectedCommit(commit.hash);
                          } else {
                            void selectCommit(commit.hash);
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          // The selection stays, so the menu can compare this commit with it
                          openCommitContextMenu(commit, e.clientX, e.clientY);
                        }}
                      >
                        <div className="dl-log-graph-cell" style={{ width: graphColWidth }}>
                          {rowLayout && (
                            <GraphCell
                              row={rowLayout}
                              isHead={isHead}
                              svgWidth={graphColWidth}
                            />
                          )}
                        </div>

                        <div className="dl-log-subject-cell">
                          {commit.refs.map((ref) => (
                            <span
                              key={`${ref.kind}-${ref.name}`}
                              className={`dl-ref-chip ${ref.kind} ${ref.isHead ? 'is-head' : ''}`}
                              title={ref.name}
                            >
                              {ref.kind === 'tag' && <Tag size={10} />}
                              <span>{ref.name}</span>
                            </span>
                          ))}
                          <span className="dl-log-subject" title={commit.subject}>
                            {commit.subject}
                          </span>
                        </div>

                        {shownColumns.map((c) =>
                          c.id === 'author' ? (
                            <span key={c.id} className="dl-log-col-author" title={commit.authorName}>
                              <AuthorBadge name={commit.authorName} />
                              <span className="dl-author-name">{commit.authorName}</span>
                            </span>
                          ) : c.id === 'date' ? (
                            <span key={c.id} className="dl-log-col-date" title={commit.dateIso}>
                              {commit.relativeDate}
                            </span>
                          ) : (
                            <span key={c.id} className="dl-log-col-hash">
                              {commit.shortHash}
                            </span>
                          ),
                        )}
                      </div>
                    );
                  })}

                  {logHasMore && (
                    <div
                      className="dl-log-load-more"
                      style={{ top: totalHeight + 4 }}
                    >
                      <button
                        type="button"
                        className="dl-icon-btn secondary"
                        disabled={logLoading}
                        onClick={() => void loadGitLog(false)}
                      >
                        {logLoading ? (
                          <>
                            <Loader2 size={12} className="dl-spin" />
                            <span>Loading…</span>
                          </>
                        ) : (
                          <span>Load More Commits</span>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <Splitter
            pane={inspectorPane}
            orientation="vertical"
            sizedAfter
            min={220}
            reserve={300}
            label="Commit details width"
          />

          {/* Right Inspector: Commit Details + Changed Files */}
          <aside className="dl-log-inspector" style={paneStyle(inspectorPane.size, 'width', 300)}>
            {commitDetailLoading && !commitDetail ? (
              <div className="dl-center-state">
                <Loader2 size={16} className="dl-spin" />
              </div>
            ) : !commitDetail ? (
              <div className="dl-center-state">
                <p>Select a commit to inspect its message and changed files.</p>
              </div>
            ) : (
              <>
                {commitDetail.rangeFrom && (
                  <div className="dl-compare-banner">
                    <GitCompare size={13} />
                    <span>
                      Changes from <code>{commitDetail.rangeFrom.slice(0, 7)}</code> to{' '}
                      <code>{commitDetail.shortHash}</code>
                    </span>
                    <button
                      type="button"
                      className="dl-icon-btn"
                      title="Copy these changes as a patch"
                      onClick={() =>
                        void copyPatch({ kind: 'range', from: commitDetail.rangeFrom!, to: commitDetail.hash })
                      }
                    >
                      <ClipboardCopy size={12} />
                    </button>
                    <button
                      type="button"
                      className="dl-icon-btn"
                      title="Stop comparing and show this commit alone"
                      onClick={() => void selectCommit(commitDetail.hash)}
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}
                <div
                  className={`dl-commit-meta-card ${commitMessagePane.size !== undefined ? 'sized' : ''}`}
                  style={paneStyle(commitMessagePane.size, 'height', 90)}
                >
                  <div className="dl-commit-meta-subject">
                    <IssueText text={commitDetail.subject} />
                  </div>
                  {commitDetail.body && (
                    <pre className="dl-commit-meta-body">
                      <IssueText text={commitDetail.body} />
                    </pre>
                  )}
                  <div className="dl-commit-meta-row">
                    <span>
                      <AuthorBadge name={commitDetail.authorName} large />
                      <strong>{commitDetail.authorName}</strong>{' '}
                      <span style={{ color: 'var(--jb-text-dim)' }}>
                        &lt;{commitDetail.authorEmail}&gt;
                      </span>
                    </span>
                    <span style={{ color: 'var(--jb-text-dim)' }}>
                      {commitDetail.dateIso.replace('T', ' ').slice(0, 19)}
                    </span>
                  </div>
                  <div className="dl-commit-meta-row" style={{ marginTop: 4 }}>
                    <span className="dl-hash-group">
                      <button
                        type="button"
                        className="dl-hash-pill"
                        title="Copy full commit SHA"
                        onClick={() =>
                          void copyText(commitDetail.hash).then(() =>
                            showToast('info', `Copied ${commitDetail.shortHash}`),
                          )
                        }
                      >
                        <Copy size={11} />
                        <span>{commitDetail.shortHash}</span>
                      </button>
                      {webSite && !commitDetail.rangeFrom && (
                        <button
                          type="button"
                          className="dl-icon-btn"
                          title={`Open this commit on ${webSite.name}`}
                          onClick={() => void openWebLink({ kind: 'commit', hash: commitDetail.hash })}
                        >
                          <ExternalLink size={12} />
                        </button>
                      )}
                    </span>
                    {commitDetail.parents.length > 0 && (
                      <span className="dl-parents-row">
                        Parents:{' '}
                        {commitDetail.parents.map((p) => (
                          <button
                            key={p}
                            type="button"
                            className="dl-parent-link"
                            onClick={() => void selectCommit(p)}
                          >
                            {p.slice(0, 7)}
                          </button>
                        ))}
                      </span>
                    )}
                  </div>
                </div>

                <Splitter
                  pane={commitMessagePane}
                  orientation="horizontal"
                  min={56}
                  reserve={90}
                  label="Commit message height"
                />

                <div className="dl-inspector-files-head">
                  <span>
                    {commitDetail.rangeFrom ? 'Files Changed Between' : 'Changed Files'} ({commitDetail.files.length})
                  </span>
                  <span className="dl-hint" style={{ color: 'var(--jb-text-dim)', fontWeight: 400 }}>
                    Click for diff · Right-click for actions
                  </span>
                </div>

                <div
                  className="dl-inspector-files-list"
                  tabIndex={0}
                  aria-label="Changed files: arrow keys show the previous or next file"
                  onKeyDown={(e) => {
                    if (e.altKey || e.metaKey || e.ctrlKey || commitFiles.length === 0) {
                      return;
                    }
                    const target =
                      e.key === 'ArrowDown'
                        ? fileIndex + 1
                        : e.key === 'ArrowUp'
                          ? fileIndex - 1
                          : e.key === 'Home'
                            ? 0
                            : e.key === 'End'
                              ? commitFiles.length - 1
                              : e.key === 'Enter' && fileIndex < 0
                                ? 0
                                : null;
                    if (target === null) {
                      return;
                    }
                    e.preventDefault();
                    const file = commitFiles[Math.max(0, Math.min(commitFiles.length - 1, target))];
                    if (file && file.path !== selectedCommitFile?.path) {
                      void selectCommitFile(file, selectedCommitFile ? commitDiffMode : 'commit');
                    }
                    e.currentTarget
                      .querySelectorAll<HTMLElement>('.dl-commit-file-row')
                      [commitFiles.indexOf(file)]?.scrollIntoView({ block: 'nearest' });
                  }}
                >
                  {commitDetail.files.length === 0 ? (
                    <div style={{ padding: 14, color: 'var(--jb-text-dim)', fontSize: 12 }}>
                      No file changes recorded.
                    </div>
                  ) : (
                    commitDetail.files.map((file) => {
                      const isFileSelected = selectedCommitFile?.path === file.path;
                      return (
                        <div
                          key={`${file.status}-${file.path}`}
                          className={`dl-commit-file-row ${isFileSelected ? 'selected' : ''}`}
                          title={file.origPath ? `${file.origPath} → ${file.path}` : file.path}
                          onClick={() => void selectCommitFile(file, 'commit')}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            openFileContextMenu(file, e.clientX, e.clientY);
                          }}
                        >
                          <span className={`dl-status-letter status-${file.status}`}>
                            {STATUS_LETTER[file.status]}
                          </span>
                          <span className={`dl-commit-file-path status-${file.status}`}>
                            {file.path}
                          </span>
                          <span className="dl-commit-file-stats">
                            {file.additions > 0 && (
                              <span className="dl-stat-add">+{file.additions}</span>
                            )}
                            {file.deletions > 0 && (
                              <span className="dl-stat-del">-{file.deletions}</span>
                            )}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </aside>
        </div>
        )}

        {dockedDiff && !logDiffMaximized && (
          <Splitter
            key={logDiffPlacement}
            pane={diffOnRight ? diffRightPane : diffPane}
            orientation={diffOnRight ? 'vertical' : 'horizontal'}
            sizedAfter
            min={diffOnRight ? 320 : 140}
            reserve={diffOnRight ? 420 : 170}
            label={diffOnRight ? 'Diff width' : 'Diff height'}
          />
        )}

        {/* Embedded Side-by-Side Diff Drawer for Selected Commit File */}
        {selectedCommitFile && commitDetail && (
          <FloatingFrame
            open={floating}
            handleSelector=".dl-log-diff-bar"
            label={`Diff of ${selectedCommitFile.path}`}
            onDock={() => setFloating(false)}
          >
          <div
            className="dl-log-diff-drawer"
            style={
              logDiffMaximized || floating
                ? { flex: '1 1 0' }
                : diffOnRight
                  ? paneStyle(diffRightPane.size, 'width', 420)
                  : paneStyle(diffPane.size, 'height', 170)
            }
          >
            <div
              className="dl-log-diff-bar"
              title={floating ? 'Drag to move the window' : 'Double-click to maximize or restore'}
              onDoubleClick={(e) => {
                if (!floating && !(e.target as HTMLElement).closest('button')) {
                  setLogDiffMaximized(!logDiffMaximized);
                }
              }}
            >
              <div className="dl-diff-path-group">
                <FileDiff size={13} style={{ color: 'var(--jb-status-modified)', flexShrink: 0 }} />
                <span className="dl-diff-path" title={selectedCommitFile.path}>
                  {selectedCommitFile.path}
                </span>
                {commitFiles.length > 1 && (
                  <span className="dl-file-stepper">
                    <button
                      type="button"
                      className="dl-icon-btn"
                      disabled={fileIndex <= 0}
                      onClick={() => void stepCommitFile(-1)}
                      title="Previous file (Alt+↑)"
                      style={{ padding: '0 4px' }}
                    >
                      <ChevronUp size={13} />
                    </button>
                    <span className="dl-hunk-counter" title="File of this commit">
                      {fileIndex + 1}/{commitFiles.length}
                    </span>
                    <button
                      type="button"
                      className="dl-icon-btn"
                      disabled={fileIndex >= commitFiles.length - 1}
                      onClick={() => void stepCommitFile(1)}
                      title="Next file (Alt+↓)"
                      style={{ padding: '0 4px' }}
                    >
                      <ChevronDown size={13} />
                    </button>
                  </span>
                )}
                <div className="dl-tab-switch" style={{ marginLeft: 6 }}>
                  <button
                    type="button"
                    className={`dl-tab-btn ${commitDiffMode === 'commit' ? 'active' : ''}`}
                    onClick={() => void selectCommitFile(selectedCommitFile, 'commit')}
                  >
                    Commit Diff
                  </button>
                  <button
                    type="button"
                    className={`dl-tab-btn ${commitDiffMode === 'compareLocal' ? 'active' : ''}`}
                    onClick={() => void selectCommitFile(selectedCommitFile, 'compareLocal')}
                  >
                    Compare with Local
                  </button>
                </div>
              </div>

              <div className="dl-diff-controls">
                {commitDiffDoc?.kind === 'text' && (
                  <>
                    <button
                      type="button"
                      className="dl-icon-btn"
                      disabled={totalDiffHunks === 0}
                      onClick={() => stepDiffHunk(-1)}
                      title="Previous change"
                      style={{ padding: '0 5px' }}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <span className="dl-hunk-counter">
                      {totalDiffHunks > 0 ? `${diffHunkIdx + 1}/${totalDiffHunks}` : '0'}
                    </span>
                    <button
                      type="button"
                      className="dl-icon-btn"
                      disabled={totalDiffHunks === 0}
                      onClick={() => stepDiffHunk(1)}
                      title="Next change"
                      style={{ padding: '0 5px' }}
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      className={`dl-icon-btn ${viewMode === 'sideBySide' ? 'active' : ''}`}
                      onClick={() => setViewMode('sideBySide')}
                      title="Side-by-Side Diff"
                      aria-pressed={viewMode === 'sideBySide'}
                      style={{ padding: '0 6px' }}
                    >
                      <Columns2 size={13} />
                    </button>
                    <button
                      type="button"
                      className={`dl-icon-btn ${viewMode === 'unified' ? 'active' : ''}`}
                      onClick={() => setViewMode('unified')}
                      title="Unified Diff"
                      aria-pressed={viewMode === 'unified'}
                      style={{ padding: '0 6px' }}
                    >
                      <Rows3 size={13} />
                    </button>
                    <button
                      type="button"
                      className={`dl-icon-btn ${diffCollapse ? 'active' : ''}`}
                      onClick={() => setDiffCollapse((v) => !v)}
                      title={diffCollapse ? 'Expand unchanged lines' : 'Collapse unchanged lines'}
                      style={{ padding: '0 6px' }}
                    >
                      {diffCollapse ? <UnfoldVertical size={13} /> : <FoldVertical size={13} />}
                    </button>
                    {commitDiffMode === 'compareLocal' && commitDiffDoc.editable && (
                      <button
                        type="button"
                        className={`dl-icon-btn ${compareDirty ? 'primary' : 'secondary'}`}
                        disabled={!compareDirty}
                        onClick={() => void saveCompareLocalContent()}
                      >
                        <Save size={12} />
                        <span>{compareDirty ? 'Save' : 'Saved'}</span>
                      </button>
                    )}
                  </>
                )}

                {pinnedCommitDiff && (
                  <button
                    type="button"
                    className={`dl-icon-btn ${followingGitLog ? 'active' : ''}`}
                    onClick={() => setFollowingGitLog(!followingGitLog)}
                    title={
                      followingGitLog
                        ? 'Follows the Git Log: shows the file you select there. Click to keep this file.'
                        : 'Keeps this file. Click to follow the file you select in the Git Log.'
                    }
                    aria-pressed={followingGitLog}
                    style={{ padding: '0 5px' }}
                  >
                    {followingGitLog ? <Link2 size={13} /> : <Link2Off size={13} />}
                  </button>
                )}
                {!logDiffMaximized && !floating && (
                  <button
                    type="button"
                    className="dl-icon-btn"
                    onClick={() => setLogDiffPlacement(diffOnRight ? 'bottom' : 'right')}
                    title={diffOnRight ? 'Show the diff below' : 'Show the diff on the right'}
                    style={{ padding: '0 5px' }}
                  >
                    {diffOnRight ? <PanelBottom size={13} /> : <PanelRight size={13} />}
                  </button>
                )}
                {floating ? (
                  <button
                    type="button"
                    className="dl-icon-btn active"
                    onClick={() => setFloating(false)}
                    title="Put the diff back in the Git Log (Esc)"
                    aria-pressed
                    style={{ padding: '0 5px' }}
                  >
                    <PictureInPicture2 size={13} />
                  </button>
                ) : (
                <button
                  type="button"
                  className={`dl-icon-btn ${logDiffMaximized ? 'active' : ''}`}
                  onClick={() => setLogDiffMaximized(!logDiffMaximized)}
                  title={
                    pinnedCommitDiff
                      ? 'Show the commit list'
                      : logDiffMaximized
                        ? 'Restore the commit list'
                        : 'Maximize the diff'
                  }
                  aria-pressed={logDiffMaximized}
                  style={{ padding: '0 5px' }}
                >
                  {logDiffMaximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                </button>
                )}
                <button
                  type="button"
                  className="dl-icon-btn"
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setContextMenu({ x: r.left, y: r.bottom + 4, items: openElsewhereItems() });
                  }}
                  title="Open the diff elsewhere: floating, in a new tab or in a new window"
                  aria-haspopup="menu"
                  style={{ padding: '0 5px' }}
                >
                  <ExternalLink size={13} />
                </button>
                <button
                  type="button"
                  className="dl-icon-btn"
                  onClick={closeCommitDiff}
                  title="Close diff preview"
                  style={{ padding: '0 5px' }}
                >
                  <X size={13} />
                </button>
              </div>
            </div>

            {commitDiffLoading ? (
              <div className="dl-center-state">
                <Loader2 size={16} className="dl-spin" />
              </div>
            ) : !commitDiffDoc ? null : commitDiffDoc.kind === 'binary' ? (
              <BinaryDiff diffDoc={commitDiffDoc} leftLabel={leftDiffLabel} rightLabel={rightDiffLabel} />
            ) : viewMode === 'unified' ? (
              <UnifiedDiff
                diffDoc={commitDiffDoc}
                activeHunkIndex={diffHunkIdx}
                hunkNavSeq={diffHunkSeq}
                openFolds={diffCollapse ? diffExpandedFolds : null}
                codeFontSize={codeFontSize}
                canStage={false}
                blameLines={null}
                onOpenCommit={(hash) => void selectCommit(hash)}
                onSelectHunk={(idx) => {
                  setDiffHunkIdx(idx);
                  setDiffHunkSeq((n) => n + 1);
                }}
                onToggleHunkStage={() => {}}
                onChangeRightContent={setCompareDraft}
                onSave={() => void saveCompareLocalContent()}
                onOpenFold={(id) =>
                  setDiffExpandedFolds((prev) => (prev.includes(id) ? prev : [...prev, id]))
                }
              />
            ) : (
              <SideBySideDiff
                diffDoc={commitDiffDoc}
                activeHunkIndex={diffHunkIdx}
                hunkNavSeq={diffHunkSeq}
                hasUnsavedChanges={compareDirty}
                collapseUnchanged={diffCollapse}
                expandedFoldIds={diffExpandedFolds}
                codeFontSize={codeFontSize}
                leftHeaderLabel={leftDiffLabel}
                rightHeaderLabel={rightDiffLabel}
                onEditStart={markCompareDirty}
                onChangeRightContent={setCompareDraft}
                onSave={() => void saveCompareLocalContent()}
                onSelectHunk={(idx) => {
                  setDiffHunkIdx(idx);
                  setDiffHunkSeq((n) => n + 1);
                }}
                onStepHunk={stepDiffHunk}
                onToggleHunkStage={() => {}}
                onExpandFoldRegion={(id) =>
                  setDiffExpandedFolds((prev) => (prev.includes(id) ? prev : [...prev, id]))
                }
              />
            )}
          </div>
          </FloatingFrame>
        )}
      </div>

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}

      {confirmHardReset && (
        <div className="dl-modal-backdrop" onClick={() => setConfirmHardReset(null)}>
          <div
            className="dl-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Hard reset confirmation"
            onClick={(e) => e.stopPropagation()}
          >
            <h4>Hard Reset to {confirmHardReset.shortHash}?</h4>
            <p>
              This discards all uncommitted changes and moves the current branch to{' '}
              <code>{confirmHardReset.shortHash}</code> ({confirmHardReset.subject}). You can undo it.
            </p>
            <div className="dl-modal-actions">
              <button
                type="button"
                className="dl-icon-btn secondary"
                onClick={() => setConfirmHardReset(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="dl-icon-btn danger active"
                onClick={() => {
                  const target = confirmHardReset;
                  setConfirmHardReset(null);
                  void runCommitAction('resetHard', target.hash);
                }}
              >
                Hard Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {branchModalCommit && (
        <div className="dl-modal-backdrop" onClick={() => setBranchModalCommit(null)}>
          <div
            className="dl-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Create branch from commit"
            onClick={(e) => e.stopPropagation()}
          >
            <h4>New Branch from {branchModalCommit.shortHash}</h4>
            <p style={{ marginBottom: 10 }}>{branchModalCommit.subject}</p>
            <div className="dl-filter-wrap" style={{ marginBottom: 14 }}>
              <GitBranch size={12} style={{ color: 'var(--jb-text-dim)', flexShrink: 0 }} />
              <input
                className="dl-filter-input"
                placeholder="feat/my-branch"
                value={newBranchName}
                autoFocus
                onChange={(e) => setNewBranchName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newBranchName.trim()) {
                    e.preventDefault();
                    const target = branchModalCommit;
                    const name = newBranchName.trim();
                    void createBranchAtCommit(name, target.hash).then((ok) => {
                      if (ok) {
                        setBranchModalCommit(null);
                      }
                    });
                  }
                }}
              />
            </div>
            <div className="dl-modal-actions">
              <button
                type="button"
                className="dl-icon-btn secondary"
                onClick={() => setBranchModalCommit(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="dl-icon-btn primary"
                disabled={!newBranchName.trim()}
                onClick={() => {
                  const target = branchModalCommit;
                  const name = newBranchName.trim();
                  void createBranchAtCommit(name, target.hash).then((ok) => {
                    if (ok) {
                      setBranchModalCommit(null);
                    }
                  });
                }}
              >
                Create &amp; Checkout
              </button>
            </div>
          </div>
        </div>
      )}

      {rebaseModal && (
        <InteractiveRebaseModal
          ontoShortHash={rebaseModal.ontoShortHash}
          initialItems={rebaseModal.items}
          busy={logActionBusy}
          onClose={() => setRebaseModal(null)}
          onStart={(items) => {
            const onto = rebaseModal.ontoHash;
            setRebaseModal(null);
            void runInteractiveRebase(onto, items);
          }}
        />
      )}
    </section>
  );
}
