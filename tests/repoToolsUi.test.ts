import { afterEach, describe, expect, it } from 'vitest';
import { blameColumn, isAnonymousSymbol, summarizeAuthors } from '../src/extension/editor/blameText';
import type { BlameLineInfo } from '../src/shared/protocol';
import { splitIssues } from '../src/webview/lib/issueLinks';
import { suggestWorktreeFolder } from '../src/webview/lib/worktreeFolder';
import { useActionStore } from '../src/webview/store/actionStore';
import { useRepoStore } from '../src/webview/store/repoStore';
import { openRealStore, sentRequests, waitFor } from './helpers/realStore';
import { TestRepo } from './helpers/testRepo';

afterEach(() => TestRepo.cleanup());

const now = Date.parse('2026-06-15T12:00:00Z');
const line = (patch: Partial<BlameLineInfo>): BlameLineInfo => ({
  line: 1, hash: 'a', shortHash: 'a', author: 'An', dateIso: '2026-06-14T12:00:00.000Z', dateShort: '',
  summary: '', uncommitted: false, heat: 0, ...patch,
});

describe('issue numbers in commit messages', () => {
  const issues = (text: string) => splitIssues(text).flatMap((p) => (typeof p === 'string' ? [] : [p.issue]));
  it('are found, and nothing that only looks like them', () => {
    expect(splitIssues('fix: x (#12), closes #3.')).toEqual([
      'fix: x (', { issue: 12, text: '#12' }, '), closes ', { issue: 3, text: '#3' }, '.',
    ]);
    expect(issues('#7 at the start\n#8')).toEqual([7, 8]);
    expect(issues('page.html#12 a#1 #0 #12ab #123456ff C# &#39; ##4 owner/repo#5')).toEqual([]);
    expect(splitIssues('')).toEqual([]);
  });
});

describe('the folder of a worktree', () => {
  it('is next to the repository and has a name every system allows', () => {
    expect(suggestWorktreeFolder('C:\\work\\app\\', 'feature/a b:c.')).toBe('C:\\work\\app-feature-a-b-c');
    expect(suggestWorktreeFolder('/work/app', '')).toBe('/work/app-worktree');
  });
});

describe('blame of a whole file', () => {
  it('has columns of one width, with nothing said twice', () => {
    const widths = [
      line({}),
      line({ author: 'Nguyễn Văn Trần Thị Dài' }),
      line({ uncommitted: true }),
      undefined,
    ].map((info) => blameColumn(info, false, now).length);
    expect(new Set(widths).size).toBe(1);
    expect(blameColumn(line({}), true, now).trim()).toBe('');
    expect(blameColumn(line({}), false, now)).toMatch(/^An\u00a0+1\u00a0day\u00a0ago\u00a0*$/);
  });

  it('names the last author of a function and counts the rest', () => {
    const lines = new Map([
      [1, line({})],
      [2, line({ author: 'Binh', hash: 'b', dateIso: '2026-06-15T11:00:00.000Z' })],
      [3, line({ author: 'You', uncommitted: true, dateIso: '2026-06-15T12:00:00.000Z' })],
    ]);
    expect(summarizeAuthors(lines, 1, 3, now)).toEqual({ last: 'Binh, 1 hour ago', authors: '2 authors', hash: 'b' });
    expect(summarizeAuthors(lines, 1, 1, now)?.authors).toBe('1 author');
    expect(summarizeAuthors(lines, 3, 9, now)).toBeNull();
    expect(['items.map() callback', '<function>', 'callback', 'add'].map(isAnonymousSymbol)).toEqual([true, true, false, false]);
  });
});

describe('repository tools in the view', () => {
  async function open(): Promise<TestRepo> {
    const repo = await TestRepo.create();
    await repo.write('a.txt', 'a\n');
    repo.commitAll('base');
    return repo;
  }

  it('delete several branches, each with its own recovery point and no misleading Undo', async () => {
    const repo = await open();
    repo.git('branch', 'one');
    repo.git('branch', 'two');
    await openRealStore(repo.dir);
    await useActionStore.getState().openCleanUpDialog();
    const { dialog } = useActionStore.getState();
    expect(dialog?.kind === 'cleanUp' && dialog.branches.map((b) => b.name)).toEqual(['one', 'two']);
    await useActionStore.getState().deleteBranches(['one', 'two']);
    expect(repo.git('branch').trim()).toBe('* main');
    expect(useRepoStore.getState().toast).toMatchObject({ kind: 'success', undo: undefined });
    await useActionStore.getState().loadSnapshots();
    expect(useActionStore.getState().snapshots.map((s) => s.label)).toEqual(['Delete branch two', 'Delete branch one']);
  });

  it('ask before the changes in a worktree are deleted', async () => {
    const repo = await open();
    const other = `${repo.dir}-side`;
    repo.git('worktree', 'add', '-q', '-b', 'side', other);
    await openRealStore(repo.dir);
    await useActionStore.getState().loadWorktrees();
    const worktree = useActionStore.getState().worktrees[1];
    expect(worktree.branch).toBe('side');
    const { execFileSync } = await import('node:child_process');
    execFileSync('git', ['rm', '-q', '--cached', 'a.txt'], { cwd: other });
    await useActionStore.getState().removeWorktree(worktree, false);
    expect(useActionStore.getState().dialog).toMatchObject({ kind: 'removeWorktree', isDirty: true });
    await useActionStore.getState().removeWorktree(worktree, true);
    await waitFor(() => useActionStore.getState().worktrees.length === 1, 'the worktree to go');
    expect(repo.git('branch', '--list', 'side').trim()).toBe('side');
  });

  it('add a remote and fetch from it', async () => {
    const origin = await open();
    const repo = await open();
    await openRealStore(repo.dir);
    await useActionStore.getState().addRemote('team', origin.dir);
    expect(sentRequests.some((r) => r.type === 'fetch' && r.remote === 'team')).toBe(true);
    expect(repo.git('branch', '-r')).toContain('team/main');
    expect(useRepoStore.getState().toast?.kind).toBe('success');
    await useActionStore.getState().addRemote('broken', `${origin.dir}-none`);
    expect(useRepoStore.getState().toast?.text).toMatch(/^Added broken, but fetching from it failed/);
  });

  it('rename a stash', async () => {
    const repo = await open();
    await repo.write('a.txt', 'b\n');
    repo.git('stash', 'push', '-qm', 'before');
    await openRealStore(repo.dir);
    await useRepoStore.getState().loadStashes();
    await useActionStore.getState().renameStash(useRepoStore.getState().stashes[0], 'after');
    await useRepoStore.getState().loadStashes();
    expect(useRepoStore.getState().stashes.map((s) => s.message)).toEqual(['after']);
  });
});
