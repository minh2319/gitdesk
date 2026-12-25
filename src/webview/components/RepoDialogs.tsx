import { AlertTriangle, Globe, Loader2, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Contributor, GitStashEntry, RemoteInfo, StaleBranch, WorktreeInfo } from '../../shared/protocol';
import { suggestWorktreeFolder } from '../lib/worktreeFolder';
import { useActionStore } from '../store/actionStore';
import { useRepoStore } from '../store/repoStore';
import { AuthorBadge } from './AuthorBadge';
import { Modal } from './Modal';

function Button({
  children,
  kind = 'primary',
  disabled = false,
  onClick,
}: {
  children: ReactNode;
  kind?: 'primary' | 'secondary' | 'danger active';
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={`dl-icon-btn ${kind}`} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

function Field({
  label,
  value,
  placeholder,
  autoFocus = false,
  onChange,
  onEnter,
}: {
  label: string;
  value: string;
  placeholder?: string;
  autoFocus?: boolean;
  onChange: (value: string) => void;
  onEnter: () => void;
}) {
  return (
    <label className="dl-field">
      <span>{label}</span>
      <div className="dl-filter-wrap">
        <input
          className="dl-filter-input"
          value={value}
          placeholder={placeholder}
          autoFocus={autoFocus}
          spellCheck={false}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onEnter()}
        />
      </div>
    </label>
  );
}

/** With a branch, puts that one in a folder; without, makes a new one */
export function AddWorktreeDialog({ branch, mainFolder }: { branch?: string; mainFolder: string }) {
  const { addWorktree, closeDialog } = useActionStore.getState();
  const busy = useActionStore((s) => s.busy);
  const currentName = useRepoStore((s) => s.status?.branch.name);
  const [name, setName] = useState(branch ?? '');
  const [folder, setFolder] = useState<string | null>(null);
  const shownFolder = folder ?? suggestWorktreeFolder(mainFolder, name);
  const canAdd = name.trim() !== '' && shownFolder.trim() !== '' && !busy;
  const submit = () => canAdd && void addWorktree(shownFolder.trim(), name.trim(), branch === undefined);
  return (
    <Modal
      title={branch ? `Open ${branch} in its own folder` : 'New worktree'}
      wide
      onClose={closeDialog}
      actions={
        <>
          <Button kind="secondary" onClick={closeDialog}>
            Cancel
          </Button>
          <Button disabled={!canAdd} onClick={submit}>
            {busy && <Loader2 size={13} className="dl-spin" />}
            <span>Create and Open</span>
          </Button>
        </>
      }
    >
      <p>
        A worktree is a second folder of this repository with another branch in it, so you can work on both
        without stashing.
      </p>
      {branch === undefined && (
        <Field
          label={`New branch, from ${currentName}`}
          placeholder="feature/name"
          autoFocus
          value={name}
          onChange={setName}
          onEnter={submit}
        />
      )}
      <Field
        label="Folder"
        autoFocus={branch !== undefined}
        value={shownFolder}
        onChange={setFolder}
        onEnter={submit}
      />
    </Modal>
  );
}

export function RemoveWorktreeDialog({ worktree, isDirty }: { worktree: WorktreeInfo; isDirty: boolean }) {
  const { removeWorktree, closeDialog } = useActionStore.getState();
  return (
    <Modal
      title={`Remove worktree ${worktree.name}?`}
      wide
      onClose={closeDialog}
      actions={
        <>
          <Button kind="secondary" onClick={closeDialog}>
            Cancel
          </Button>
          <Button kind="danger active" onClick={() => void removeWorktree(worktree, isDirty)}>
            {isDirty ? 'Delete Changes and Remove' : 'Remove'}
          </Button>
        </>
      }
    >
      {isDirty ? (
        <p className="dl-note-warning">
          <AlertTriangle size={13} /> It has changes that are not committed. They are deleted with the folder,
          and Undo cannot bring them back.
        </p>
      ) : (
        <p>
          Deletes the folder <code>{worktree.path}</code>, also the ignored files in it.
          {worktree.branch && <> The branch {worktree.branch} stays.</>}
        </p>
      )}
    </Modal>
  );
}

export function RemotesDialog({ remotes }: { remotes: RemoteInfo[] }) {
  const { addRemote, removeRemote, closeDialog } = useActionStore.getState();
  const busy = useActionStore((s) => s.busy);
  const [name, setName] = useState(remotes.length === 0 ? 'origin' : '');
  const [url, setUrl] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const canAdd = name.trim() !== '' && url.trim() !== '' && !busy;
  const submit = () => canAdd && void addRemote(name.trim(), url.trim());
  return (
    <Modal
      title="Remotes"
      wide
      onClose={closeDialog}
      actions={
        <>
          <Button kind="secondary" onClick={closeDialog}>
            Close
          </Button>
          <Button disabled={!canAdd} onClick={submit}>
            {busy && <Loader2 size={13} className="dl-spin" />}
            <span>Add Remote</span>
          </Button>
        </>
      }
    >
      {remotes.length > 0 && (
        <div className="dl-dialog-list">
          {remotes.map((r) => (
            <div key={r.name} className="dl-dialog-row">
              <Globe size={13} />
              <strong>{r.name}</strong>
              <span className="dl-dialog-grow" title={r.url}>
                {r.url}
              </span>
              {removing === r.name ? (
                <Button kind="danger active" disabled={busy} onClick={() => void removeRemote(r.name)}>
                  Remove {r.name}?
                </Button>
              ) : (
                <button
                  type="button"
                  className="dl-icon-btn"
                  title="Forget this remote and its branches. Nothing is deleted on the server."
                  onClick={() => setRemoving(r.name)}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <Field label="Name" value={name} placeholder="upstream" onChange={setName} onEnter={submit} />
      <Field
        label="Address"
        value={url}
        placeholder="https://github.com/owner/repository.git"
        autoFocus
        onChange={setUrl}
        onEnter={submit}
      />
    </Modal>
  );
}

export function UpstreamDialog({ branch, upstream }: { branch: string; upstream?: string }) {
  const { setUpstream, closeDialog } = useActionStore.getState();
  const busy = useActionStore((s) => s.busy);
  const branches = useRepoStore((s) => s.branches);
  const remotes = branches.filter((b) => b.remote).map((b) => b.name);
  const sameName = remotes.find((name) => name.slice(name.indexOf('/') + 1) === branch);
  const [chosen, setChosen] = useState(upstream && remotes.includes(upstream) ? upstream : (sameName ?? ''));
  return (
    <Modal
      title={`Upstream of ${branch}`}
      onClose={closeDialog}
      actions={
        <>
          <Button kind="secondary" onClick={closeDialog}>
            Cancel
          </Button>
          <Button
            disabled={busy || chosen === (upstream ?? '')}
            onClick={() => void setUpstream(branch, chosen || null)}
          >
            Save
          </Button>
        </>
      }
    >
      <p>The branch on a remote that this one pulls from and is compared with.</p>
      <select
        className="dl-select"
        style={{ width: '100%', marginBottom: 14 }}
        aria-label="Upstream"
        value={chosen}
        onChange={(e) => setChosen(e.target.value)}
      >
        <option value="">None</option>
        {remotes.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
    </Modal>
  );
}

export function CleanUpDialog({ branches }: { branches: StaleBranch[] }) {
  const { deleteBranches, closeDialog } = useActionStore.getState();
  const busy = useActionStore((s) => s.busy);
  // Only what is surely somewhere else is ticked from the start
  const [ticked, setTicked] = useState(() => new Set(branches.filter((b) => b.isMerged).map((b) => b.name)));
  const toggle = (name: string) =>
    setTicked((before) => {
      const next = new Set(before);
      if (!next.delete(name)) {
        next.add(name);
      }
      return next;
    });
  return (
    <Modal
      title="Clean up branches"
      wide
      onClose={closeDialog}
      actions={
        <>
          <Button kind="secondary" onClick={closeDialog}>
            {branches.length > 0 ? 'Cancel' : 'Close'}
          </Button>
          {branches.length > 0 && (
            <Button kind="danger active" disabled={busy || ticked.size === 0} onClick={() => void deleteBranches([...ticked])}>
              {`Delete ${ticked.size} ${ticked.size === 1 ? 'Branch' : 'Branches'}`}
            </Button>
          )}
        </>
      }
    >
      {branches.length === 0 ? (
        <p>Nothing to clean up: no branch is merged into the current one or gone from the remote.</p>
      ) : (
        <>
          <p>Local branches you are probably done with. Recovery can bring each of them back.</p>
          <div className="dl-dialog-list">
            {branches.map((b) => (
              <label key={b.name} className="dl-dialog-row">
                <input type="checkbox" checked={ticked.has(b.name)} onChange={() => toggle(b.name)} />
                <strong>{b.name}</strong>
                <span className="dl-dialog-grow" title={b.lastCommitSubject}>
                  {b.lastCommitSubject}
                </span>
                <span
                  className={`dl-ab-badge ${b.isMerged ? '' : 'warn'}`}
                  title={
                    b.isMerged
                      ? 'All of its commits are in the current branch'
                      : 'Its branch on the remote was deleted, but it has commits that are not in the current branch'
                  }
                >
                  {b.isMerged ? 'merged' : 'gone, not merged'}
                </span>
              </label>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

function Activity({ counts }: { counts: number[] }) {
  const most = Math.max(1, ...counts);
  return (
    <svg className="dl-activity" width={counts.length * 6} height={18} aria-hidden="true">
      {counts.map((n, i) => {
        const height = n === 0 ? 1 : Math.max(3, Math.round((n / most) * 18));
        return <rect key={i} x={i * 6} y={18 - height} width={4} height={height} rx={1} opacity={n === 0 ? 0.35 : 1} />;
      })}
    </svg>
  );
}

const MAX_CONTRIBUTORS = 300;

/** The day it was here, not in Greenwich */
function localDate(iso: string): string {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function ContributorsDialog({ people }: { people: Contributor[] }) {
  const { closeDialog } = useActionStore.getState();
  const [filter, setFilter] = useState('');
  const wanted = filter.trim().toLowerCase();
  const found = people.filter((p) => `${p.name} ${p.email}`.toLowerCase().includes(wanted));
  const total = people.reduce((sum, p) => sum + p.commits, 0);
  const show = async (person: Contributor) => {
    closeDialog();
    await useRepoStore.getState().openGitLogPanel();
    useRepoStore.getState().setLogQuery({ author: person.email || person.name, lines: undefined });
  };
  return (
    <Modal
      title={`${people.length.toLocaleString()} ${people.length === 1 ? 'contributor' : 'contributors'}`}
      wide
      onClose={closeDialog}
      actions={
        <Button kind="secondary" onClick={closeDialog}>
          Close
        </Button>
      }
    >
      <p>Who wrote the current branch, and how much in each of the last twelve months. Click one to see their commits.</p>
      <Field label="Search" value={filter} placeholder="Name or email" autoFocus onChange={setFilter} onEnter={() => undefined} />
      <div className="dl-dialog-list tall">
        {found.slice(0, MAX_CONTRIBUTORS).map((p) => (
          <button key={p.email || p.name} type="button" className="dl-dialog-row" title={p.email} onClick={() => void show(p)}>
            <AuthorBadge name={p.name} />
            <strong className="dl-dialog-grow">{p.name}</strong>
            <Activity counts={p.activity} />
            <span className="dl-dialog-number" title={`${((100 * p.commits) / total).toFixed(1)}% of all commits`}>
              {p.commits.toLocaleString()}
            </span>
            <span className="dl-dialog-date" title="Last commit">
              {localDate(p.lastCommitIso)}
            </span>
          </button>
        ))}
        {found.length > MAX_CONTRIBUTORS && <div className="dl-ref-more">Search to find the rest.</div>}
        {found.length === 0 && <div className="dl-ref-more">Nobody matches.</div>}
      </div>
    </Modal>
  );
}

export function RenameStashDialog({ stash }: { stash: GitStashEntry }) {
  const { renameStash, closeDialog } = useActionStore.getState();
  const busy = useActionStore((s) => s.busy);
  const [message, setMessage] = useState(stash.message);
  const canRename = message.trim() !== '' && message.trim() !== stash.message && !busy;
  const submit = () => canRename && void renameStash(stash, message.trim());
  return (
    <Modal
      title={`Rename ${stash.ref}`}
      onClose={closeDialog}
      actions={
        <>
          <Button kind="secondary" onClick={closeDialog}>
            Cancel
          </Button>
          <Button disabled={!canRename} onClick={submit}>
            Rename
          </Button>
        </>
      }
    >
      <Field label="Message" value={message} autoFocus onChange={setMessage} onEnter={submit} />
      {stash.index > 0 && <p>It moves to the top of the list.</p>}
    </Modal>
  );
}
