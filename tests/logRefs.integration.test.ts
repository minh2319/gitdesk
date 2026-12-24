import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BranchListItem, GitLogPage, TagListItem } from '../src/shared/protocol';
import { buildRefRows, MAX_REFS_PER_SECTION } from '../src/webview/lib/refsTree';
import { useActionStore } from '../src/webview/store/actionStore';
import { useRepoStore } from '../src/webview/store/repoStore';
import { openRealStore, usePreferences, waitFor } from './helpers/realStore';
import { TestRepo } from './helpers/testRepo';

const branch = (name: string, remote = false): BranchListItem => ({ name, remote, current: false });
const tag = (name: string): TagListItem => ({ name, hash: 'a'.repeat(40) });
const NONE = new Set<string>();

describe('rows of the branches pane', () => {
  const show = (...args: Parameters<typeof buildRefRows>) =>
    buildRefRows(...args).map((r) => `${'  '.repeat(r.depth)}${r.label}${'count' in r ? ` (${r.count})` : ''}`);
  const branches = [branch('main'), branch('feat/a'), branch('feat/ui/b'), branch('origin/main', true)];

  it('makes folders from slashes and starts with remotes and tags closed', () => {
    expect(show(branches, [tag('v1')], '', NONE)).toEqual([
      'Local (3)',
      '  feat (2)',
      '    ui (1)',
      '      b',
      '    a',
      '  main',
      'Remote (1)',
      'Tags (1)',
    ]);
  });

  it('opens and closes what was clicked', () => {
    expect(show(branches, [tag('v1')], '', new Set(['local/feat', 'tags']))).toEqual([
      'Local (3)',
      '  feat (2)',
      '  main',
      'Remote (1)',
      'Tags (1)',
      '  v1',
    ]);
    expect(show(branches, [], '', new Set(['local']))).toEqual(['Local (3)', 'Remote (1)']);
  });

  it('opens everything that a filter finds, and leaves out empty sections', () => {
    expect(show(branches, [tag('v1')], 'MAIN', NONE)).toEqual([
      'Local (1)',
      '  main',
      'Remote (1)',
      '  origin (1)',
      '    main',
    ]);
  });

  it('tells a tag from a branch of the same name', () => {
    const rows = buildRefRows([branch('v1')], [tag('v1')], 'v1', NONE);
    expect(rows.flatMap((r) => (r.type === 'ref' ? [r.rev] : []))).toEqual(['v1', 'refs/tags/v1']);
  });

  it('draws a part of very many tags and says so', () => {
    const tags = Array.from({ length: MAX_REFS_PER_SECTION + 7 }, (_, i) => tag(`v${i}`));
    const rows = buildRefRows([], tags, '', new Set(['tags']));
    expect(rows).toHaveLength(MAX_REFS_PER_SECTION + 2);
    expect(rows.at(-1)).toMatchObject({ type: 'more', label: '7 more, use the filter' });
  });
});

describe('branches and tags beside the log', () => {
  const store = () => useRepoStore.getState();
  const subjects = () => store().logCommits.map((c) => c.subject);
  let repo: TestRepo;
  let first: string;

  beforeEach(async () => {
    repo = await TestRepo.create();
    await repo.write('f', '1\n');
    first = repo.commitAll('first');
    repo.git('tag', 'old');
    repo.git('checkout', '-qb', 'topic');
    await repo.write('f', '2\n');
    repo.commitAll('on topic');
    repo.git('tag', '-am', 'Release notes', 'v1.0');
    repo.git('checkout', '-q', 'main');
    await repo.write('g', '1\n');
    repo.commitAll('on main');
  });
  afterEach(() => TestRepo.cleanup());

  it('lists tags with the commit they are on and leaves out tags on anything else', async () => {
    repo.git('tag', 'on-a-tree', 'HEAD^{tree}');
    const tags = await repo.call<TagListItem[]>({ type: 'listTags' });
    expect(tags.map((t) => [t.name, t.hash, t.subject])).toEqual(
      expect.arrayContaining([
        ['v1.0', repo.head('topic'), 'Release notes'],
        ['old', first, 'first'],
      ]),
    );
    expect(tags).toHaveLength(2);
  });

  it('shows the history of a tag, also when a branch has the same name', async () => {
    repo.git('branch', 'v1.0', first);
    const log = await repo.call<GitLogPage>({ type: 'getGitLog', query: { branch: 'refs/tags/v1.0' } });
    expect(log.commits.map((c) => c.subject)).toEqual(['on topic', 'first']);
  });

  it('goes back to all branches when the one it shows is gone', async () => {
    await openRealStore(repo.dir);
    store().setActiveTab('log');
    await store().loadTags();
    store().setLogQuery({ branch: 'refs/tags/v1.0' });
    await waitFor(() => subjects().join() === 'on topic,first', 'the history of the tag');
    await useActionStore.getState().deleteTag('v1.0');
    await store().loadTags();
    expect(store().logQuery.branch).toBe('--all');
    store().setLogQuery({ branch: 'topic' });
    await waitFor(() => subjects().join() === 'on topic,first', 'the history of the branch');
    await useActionStore.getState().deleteBranch('topic', true);
    await store().loadBranches();
    expect(store().logQuery.branch).toBe('--all');
    await waitFor(() => subjects().includes('on main'), 'all branches');
  });

  it('shows the last one chosen when several are clicked quickly', async () => {
    await openRealStore(repo.dir);
    for (const rev of ['topic', '--all', 'refs/tags/old', 'topic', 'refs/tags/old']) {
      store().setLogQuery({ branch: rev });
    }
    await waitFor(() => !store().logLoading && subjects().join() === 'first', 'the last choice');
  });

  it('remembers that the pane is hidden', async () => {
    const saved = usePreferences();
    await openRealStore(repo.dir);
    store().toggleLogRefs();
    await waitFor(() => saved.logRefsHidden === true, 'preference saved');
    await openRealStore(repo.dir);
    expect(store().logRefsHidden).toBe(true);
  });
});
