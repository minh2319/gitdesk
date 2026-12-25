import { AlertTriangle, ArrowRight, GitBranch, Loader2, Tag } from 'lucide-react';
import { useState } from 'react';
import type { CommitWarning, FixupTarget, PushPlan, TagRemotes } from '../../shared/protocol';
import { useActionStore, type FixupChange } from '../store/actionStore';
import { changelistMessage } from '../lib/changelists';
import { useChangelistStore } from '../store/changelistStore';
import { useRepoStore } from '../store/repoStore';
import { Modal } from './Modal';
import {
  AddWorktreeDialog,
  CleanUpDialog,
  ContributorsDialog,
  RemotesDialog,
  RemoveWorktreeDialog,
  RenameStashDialog,
  UpstreamDialog,
} from './RepoDialogs';

function Cancel({ label = 'Cancel' }: { label?: string }) {
  const closeDialog = useActionStore((s) => s.closeDialog);
  return (
    <button type="button" className="dl-icon-btn secondary" onClick={closeDialog}>
      {label}
    </button>
  );
}

function PullDialog({ reason }: { reason: 'diverged' | 'localChanges' }) {
  const pull = useActionStore((s) => s.pull);
  const closeDialog = useActionStore((s) => s.closeDialog);
  return (
    <Modal
      title={reason === 'diverged' ? 'You and the remote both have new commits' : 'Pull over local changes'}
      onClose={closeDialog}
      actions={
        <>
          <Cancel />
          <button type="button" className="dl-icon-btn secondary" onClick={() => void pull('rebase')}>
            Rebase
          </button>
          <button type="button" className="dl-icon-btn primary" autoFocus onClick={() => void pull('merge')}>
            Merge
          </button>
        </>
      }
    >
      <p>
        <strong>Merge</strong> joins both histories.
        <br />
        <strong>Rebase</strong> puts your commits on top of the remote ones.
      </p>
      <p>Uncommitted edits are set aside and put back afterwards.</p>
    </Modal>
  );
}

function NoRemoteDialog() {
  const closeDialog = useActionStore((s) => s.closeDialog);
  return (
    <Modal
      title="No remote yet"
      onClose={closeDialog}
      actions={
        <>
          <Cancel />
          <button
            type="button"
            className="dl-icon-btn primary"
            onClick={() => void useActionStore.getState().openRemotesDialog()}
          >
            Add Remote…
          </button>
        </>
      }
    >
      <p>Connect this repository to a server first, such as an empty repository on GitHub.</p>
    </Modal>
  );
}

function PushDialog({ plan, notice }: { plan: PushPlan; notice?: string }) {
  const { push, pull, openPushDialog, closeDialog } = useActionStore.getState();
  const busy = useActionStore((s) => s.busy);
  const [remoteBranch, setRemoteBranch] = useState(plan.remoteBranch);
  const [force, setForce] = useState(false);

  if (!plan.remote) {
    return <NoRemoteDialog />;
  }

  const remote = plan.remote;
  const isPlanned = remoteBranch.trim() === plan.remoteBranch;
  const isBehind = isPlanned && plan.behind > 0;
  const isNew = !isPlanned || plan.remoteHash === null;
  const nothingToPush = !isNew && plan.totalCommits === 0 && !isBehind;
  const submit = () =>
    void push({
      remote,
      remoteBranch: remoteBranch.trim(),
      ...(force && isBehind ? { forceFrom: plan.remoteHash ?? '' } : {}),
    });

  return (
    <Modal
      title="Push commits"
      wide
      onClose={closeDialog}
      actions={
        <>
          <Cancel />
          {isBehind && !force && (
            <button type="button" className="dl-icon-btn primary" disabled={busy} onClick={() => void pull()}>
              Pull first
            </button>
          )}
          {(!isBehind || force) && (
            <button
              type="button"
              className={`dl-icon-btn ${force && isBehind ? 'danger active' : 'primary'}`}
              disabled={busy || nothingToPush || !remoteBranch.trim()}
              onClick={submit}
            >
              {busy && <Loader2 size={13} className="dl-spin" />}
              <span>{force && isBehind ? 'Force Push' : 'Push'}</span>
            </button>
          )}
        </>
      }
    >
      {notice && (
        <div className="dl-notice">
          <AlertTriangle size={14} />
          <span>{notice}</span>
        </div>
      )}
      <div className="dl-push-target">
        <GitBranch size={13} />
        <code>{plan.branch}</code>
        <ArrowRight size={13} />
        {plan.remotes.length > 1 ? (
          <select
            className="dl-select"
            value={remote}
            aria-label="Remote"
            onChange={(e) => void openPushDialog(e.target.value)}
          >
            {plan.remotes.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        ) : (
          <code>{remote}</code>
        )}
        <span>/</span>
        <div className="dl-filter-wrap" style={{ flex: 1 }}>
          <input
            className="dl-filter-input"
            aria-label="Remote branch"
            value={remoteBranch}
            onChange={(e) => setRemoteBranch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy && !nothingToPush && !isBehind) {
                submit();
              }
            }}
          />
        </div>
        {isNew && <span className="dl-ab-badge">new</span>}
      </div>

      <div className="dl-push-commits">
        {plan.commits.map((c) => (
          <div key={c.hash} className="dl-push-commit" title={`${c.subject} — ${c.authorName}`}>
            <code>{c.shortHash}</code>
            <span>{c.subject}</span>
          </div>
        ))}
        {plan.totalCommits > plan.commits.length && (
          <div className="dl-push-commit">…and {plan.totalCommits - plan.commits.length} more</div>
        )}
        {plan.commits.length === 0 && (
          <div className="dl-push-commit">
            {isNew ? 'The branch is created without new commits.' : 'Nothing to push. The remote is up to date.'}
          </div>
        )}
      </div>

      {isBehind && (
        <label className="dl-amend-label" style={{ marginBottom: 14 }}>
          <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
          <span>
            Force push, removing {plan.behind} {plan.behind === 1 ? 'commit' : 'commits'} from the remote
          </span>
        </label>
      )}
    </Modal>
  );
}

function RenameDialog({ name }: { name: string }) {
  const renameBranch = useActionStore((s) => s.renameBranch);
  const closeDialog = useActionStore((s) => s.closeDialog);
  const [newName, setNewName] = useState(name);
  const canRename = newName.trim() !== '' && newName.trim() !== name;
  const submit = () => canRename && void renameBranch(name, newName.trim());
  return (
    <Modal
      title={`Rename ${name}`}
      onClose={closeDialog}
      actions={
        <>
          <Cancel />
          <button type="button" className="dl-icon-btn primary" disabled={!canRename} onClick={submit}>
            Rename
          </button>
        </>
      }
    >
      <div className="dl-filter-wrap" style={{ marginBottom: 14 }}>
        <input
          className="dl-filter-input"
          aria-label="New branch name"
          autoFocus
          value={newName}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
      </div>
    </Modal>
  );
}

function CreateTagDialog({ hash, shortHash, subject }: { hash: string; shortHash: string; subject: string }) {
  const createTag = useActionStore((s) => s.createTag);
  const busy = useActionStore((s) => s.busy);
  const closeDialog = useActionStore((s) => s.closeDialog);
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const canCreate = name.trim() !== '' && !busy;
  const submit = () => canCreate && void createTag(name.trim(), hash, message);
  return (
    <Modal
      title={`New tag on ${shortHash}`}
      onClose={closeDialog}
      actions={
        <>
          <Cancel />
          <button type="button" className="dl-icon-btn primary" disabled={!canCreate} onClick={submit}>
            Create Tag
          </button>
        </>
      }
    >
      <p style={{ marginBottom: 10 }}>{subject}</p>
      <div className="dl-filter-wrap" style={{ marginBottom: 8 }}>
        <Tag size={12} style={{ color: 'var(--jb-text-dim)', flexShrink: 0 }} />
        <input
          className="dl-filter-input"
          aria-label="Tag name"
          placeholder="v1.0.0"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
      </div>
      <textarea
        className="dl-commit-textarea"
        aria-label="Tag message"
        placeholder="Message (optional)"
        rows={3}
        style={{ marginBottom: 14 }}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
    </Modal>
  );
}

function PushTagDialog({ name, remotes }: { name: string; remotes: TagRemotes }) {
  const pushTag = useActionStore((s) => s.pushTag);
  const busy = useActionStore((s) => s.busy);
  const closeDialog = useActionStore((s) => s.closeDialog);
  const [remote, setRemote] = useState(remotes.suggested);
  if (!remote) {
    return <NoRemoteDialog />;
  }
  return (
    <Modal
      title={`Push tag ${name}`}
      onClose={closeDialog}
      actions={
        <>
          <Cancel />
          <button
            type="button"
            className="dl-icon-btn primary"
            autoFocus
            disabled={busy}
            onClick={() => void pushTag(name, remote)}
          >
            {busy && <Loader2 size={13} className="dl-spin" />}
            <span>Push Tag</span>
          </button>
        </>
      }
    >
      <div className="dl-push-target">
        <Tag size={13} />
        <code>{name}</code>
        <ArrowRight size={13} />
        {remotes.remotes.length > 1 ? (
          <select
            className="dl-select"
            value={remote}
            aria-label="Remote"
            onChange={(e) => setRemote(e.target.value)}
          >
            {remotes.remotes.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        ) : (
          <code>{remote}</code>
        )}
      </div>
      <p>
        The commits it needs go with it. If the project publishes a release when a tag arrives, this
        starts it.
      </p>
    </Modal>
  );
}

function ChangelistDialog({ name, paths }: { name: string | null; paths: string[] }) {
  const closeDialog = useActionStore((s) => s.closeDialog);
  const { create, rename, lists, messageOf } = useChangelistStore.getState();
  const [value, setValue] = useState(name ?? '');
  const [message, setMessage] = useState(() =>
    name === null
      ? ''
      : name === messageOf
        ? useRepoStore.getState().commitMessage
        : changelistMessage(lists, name),
  );
  const [active, setActive] = useState(false);
  const [isTaken, setIsTaken] = useState(false);
  const submit = async () => {
    if (!value.trim()) {
      return;
    }
    const done = await (name === null
      ? create(value, paths, { message, active })
      : rename(name, value, message));
    if (done) {
      closeDialog();
    } else {
      setIsTaken(true);
    }
  };
  return (
    <Modal
      title={name === null ? 'New changelist' : `Edit ${name}`}
      onClose={closeDialog}
      actions={
        <>
          <Cancel />
          <button
            type="button"
            className="dl-icon-btn primary"
            disabled={!value.trim()}
            onClick={() => void submit()}
          >
            {name === null ? 'Create' : 'Save'}
          </button>
        </>
      }
    >
      <p>
        {name !== null
          ? 'The files stay in this list. Its message appears in the commit box when you commit only this list.'
          : paths.length > 0
            ? `Moves ${paths.length === 1 ? paths[0] : `${paths.length} files`} into it. You can then commit the list on its own.`
            : 'Keep changes apart that belong in different commits. Drag files onto a list to move them.'}
      </p>
      <div className="dl-filter-wrap" style={{ marginBottom: 14 }}>
        <input
          className="dl-filter-input"
          aria-label="Changelist name"
          placeholder="For example: Local settings"
          autoFocus
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            setValue(e.target.value);
            setIsTaken(false);
          }}
          onKeyDown={(e) => e.key === 'Enter' && void submit()}
        />
      </div>
      {isTaken && <div className="dl-commit-error">There is already a changelist with this name.</div>}
      <textarea
        className="dl-commit-textarea"
        style={{ marginBottom: 14 }}
        aria-label="Commit message for this changelist"
        placeholder="Commit message for this changelist (optional)"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      {name === null && (
        <label className="dl-amend-label" style={{ marginBottom: 14 }}>
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <span>Put new changes in this list from now on</span>
        </label>
      )}
    </Modal>
  );
}

function CommitWarningsDialog({ warnings, push }: { warnings: CommitWarning[]; push: boolean }) {
  const commit = useActionStore((s) => s.commit);
  const closeDialog = useActionStore((s) => s.closeDialog);
  const openFileInEditor = useRepoStore((s) => s.openFileInEditor);
  return (
    <Modal
      title={`Check ${warnings.length === 1 ? 'this' : `these ${warnings.length} things`} before committing`}
      wide
      onClose={closeDialog}
      actions={
        <>
          <button type="button" className="dl-icon-btn secondary" onClick={() => void commit(push, true)}>
            Commit Anyway
          </button>
          <button type="button" className="dl-icon-btn primary" autoFocus onClick={closeDialog}>
            Go Back
          </button>
        </>
      }
    >
      <div className="dl-warning-list">
        {warnings.map((w, i) => (
          <button
            key={i}
            type="button"
            className={`dl-warning ${w.kind}`}
            title="Open in editor"
            onClick={() => void openFileInEditor(w.path, w.line ? w.line - 1 : 0)}
          >
            <AlertTriangle size={13} />
            <span className="dl-warning-message">{w.message}</span>
            <code>
              {w.path}
              {w.line ? `:${w.line}` : ''}
            </code>
          </button>
        ))}
      </div>
    </Modal>
  );
}

const FIXUP_BLOCKED = {
  merge: 'There is a merge after this commit, so it cannot be changed here.',
  renamed: 'The file had another name in this commit, so it cannot be changed here.',
};

function FixupDialog({ change, targets }: { change: FixupChange; targets: FixupTarget[] }) {
  const fixup = useActionStore((s) => s.fixup);
  const closeDialog = useActionStore((s) => s.closeDialog);
  const [hash, setHash] = useState((targets.find((t) => !t.blocked) ?? targets[0]).hash);
  const target = targets.find((t) => t.hash === hash) ?? targets[0];
  const later = target.rewrites - 1;
  return (
    <Modal
      title="Add to an older commit"
      wide
      onClose={closeDialog}
      actions={
        <>
          <Cancel />
          <button
            type="button"
            className="dl-icon-btn primary"
            autoFocus
            disabled={Boolean(target.blocked)}
            onClick={() => void fixup(change, target)}
          >
            Add to {target.shortHash}
          </button>
        </>
      }
    >
      <p>
        {targets.length === 1
          ? 'This commit wrote the code you changed:'
          : 'These commits wrote the code you changed. Pick the one to add your lines to:'}
      </p>
      <div className="dl-push-commits" role="radiogroup" aria-label="Commit">
        {targets.map((t) => (
          <label key={t.hash} className={`dl-push-commit dl-fixup-target ${t.blocked ? 'blocked' : ''}`}>
            <input
              type="radio"
              name="fixup-target"
              checked={t.hash === target.hash}
              onChange={() => setHash(t.hash)}
            />
            <code>{t.shortHash}</code>
            <span title={t.subject}>{t.subject}</span>
            <small>
              {t.author}, {t.dateShort}
            </small>
          </label>
        ))}
      </div>
      {target.blocked ? (
        <p>{FIXUP_BLOCKED[target.blocked]}</p>
      ) : (
        <p>
          {later > 0
            ? `It and the ${later === 1 ? 'commit' : `${later} commits`} after it are written again with new hashes.`
            : 'It is written again with a new hash.'}{' '}
          Messages, authors and your other changes stay the same. You can undo this.
        </p>
      )}
      {!target.blocked && target.isPushed && (
        <p className="dl-note-warning">
          <AlertTriangle size={13} /> This commit is already on the remote. You will have to force push,
          and others who have it must update their copy.
        </p>
      )}
      {!target.blocked && target.signed > 0 && (
        <p className="dl-note-warning">
          <AlertTriangle size={13} /> {target.signed === 1 ? 'One signature' : `${target.signed} signatures`}{' '}
          will be removed, because the signed content changes.
        </p>
      )}
    </Modal>
  );
}

export function ActionDialogs() {
  const dialog = useActionStore((s) => s.dialog);
  const { closeDialog, switchBranch, deleteBranch, deleteRemoteBranch } = useActionStore.getState();
  switch (dialog?.kind) {
    case undefined:
      return null;
    case 'pull':
      return <PullDialog reason={dialog.reason} />;
    case 'push':
      // A new plan starts the form afresh, so a force choice never carries over to other commits
      return (
        <PushDialog
          key={`${dialog.plan.remote}/${dialog.plan.remoteBranch}/${dialog.plan.remoteHash}`}
          plan={dialog.plan}
          notice={dialog.notice}
        />
      );
    case 'fixup':
      return <FixupDialog change={dialog.change} targets={dialog.targets} />;
    case 'renameBranch':
      return <RenameDialog name={dialog.name} />;
    case 'createTag':
      return <CreateTagDialog hash={dialog.hash} shortHash={dialog.shortHash} subject={dialog.subject} />;
    case 'pushTag':
      return <PushTagDialog name={dialog.name} remotes={dialog.remotes} />;
    case 'changelist':
      return <ChangelistDialog name={dialog.name} paths={dialog.paths} />;
    case 'commitWarnings':
      return <CommitWarningsDialog warnings={dialog.warnings} push={dialog.push} />;
    case 'switchBlocked':
      return (
        <Modal
          title="Your uncommitted changes are in the way"
          onClose={closeDialog}
          actions={
            <>
              <Cancel />
              <button
                type="button"
                className="dl-icon-btn primary"
                autoFocus
                onClick={() => void switchBranch(dialog.branch, dialog.isRemote, true)}
              >
                Switch &amp; Bring Changes
              </button>
            </>
          }
        >
          <p>
            GitDesk can set them aside, switch to <code>{dialog.branch}</code> and put them back. If they
            do not fit, you get a conflict to resolve and nothing is lost.
          </p>
        </Modal>
      );
    case 'addWorktree':
      return <AddWorktreeDialog branch={dialog.branch} mainFolder={dialog.mainFolder} />;
    case 'removeWorktree':
      return <RemoveWorktreeDialog worktree={dialog.worktree} isDirty={dialog.isDirty} />;
    case 'remotes':
      return <RemotesDialog remotes={dialog.remotes} />;
    case 'upstream':
      return <UpstreamDialog branch={dialog.branch} upstream={dialog.upstream} />;
    case 'cleanUp':
      return <CleanUpDialog branches={dialog.branches} />;
    case 'contributors':
      return <ContributorsDialog people={dialog.people} />;
    case 'renameStash':
      return <RenameStashDialog stash={dialog.stash} />;
    case 'deleteRemoteBranch':
      return (
        <Modal
          title={`Delete ${dialog.name} on the remote?`}
          onClose={closeDialog}
          actions={
            <>
              <Cancel />
              <button
                type="button"
                className="dl-icon-btn danger active"
                onClick={() => void deleteRemoteBranch(dialog.name)}
              >
                Delete for Everyone
              </button>
            </>
          }
        >
          <p>
            Everyone who uses this remote loses the branch, and Undo cannot bring it back. A local branch of
            the same name stays.
          </p>
        </Modal>
      );
    case 'deleteUnmerged':
      return (
        <Modal
          title={`Delete ${dialog.name}?`}
          onClose={closeDialog}
          actions={
            <>
              <Cancel />
              <button
                type="button"
                className="dl-icon-btn danger active"
                onClick={() => void deleteBranch(dialog.name, true)}
              >
                Delete Branch
              </button>
            </>
          }
        >
          <p>It has commits that are not merged anywhere else. You can undo this from Recovery.</p>
        </Modal>
      );
  }
}
