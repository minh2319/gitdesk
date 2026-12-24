import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GitLogPage, TagRemotes } from '../src/shared/protocol';
import { useActionStore } from '../src/webview/store/actionStore';
import { useRepoStore } from '../src/webview/store/repoStore';
import { openRealStore } from './helpers/realStore';
import { TestRepo } from './helpers/testRepo';

const store = () => useRepoStore.getState();
const actions = () => useActionStore.getState();

describe('tags', () => {
  let repo: TestRepo;
  let first: string;

  beforeEach(async () => {
    repo = await TestRepo.create();
    await repo.write('f', '1\n');
    first = repo.commitAll('first');
    await repo.write('f', '2\n');
    repo.commitAll('second');
  });
  afterEach(() => TestRepo.cleanup());

  const tagType = (name: string) => repo.git('cat-file', '-t', `refs/tags/${name}`).trim();

  it('puts a plain or an annotated tag on any commit and shows it in the log', async () => {
    await repo.call({ type: 'createTag', name: 'plain', hash: first });
    await repo.call({
      type: 'createTag',
      name: 'v1.0.0',
      hash: first,
      message: 'First release\n\n# Added\nEverything',
    });
    expect(tagType('plain')).toBe('commit');
    expect(tagType('v1.0.0')).toBe('tag');
    expect(repo.head('v1.0.0^{commit}')).toBe(first);
    // Lines that start with # are part of the message, not comments
    expect(repo.git('tag', '--list', '--format=%(contents)', 'v1.0.0').trim()).toBe(
      'First release\n\n# Added\nEverything',
    );
    const log = await repo.call<GitLogPage>({ type: 'getGitLog', query: {} });
    const refs = log.commits.find((c) => c.hash === first)!.refs;
    expect(refs.map((r) => [r.kind, r.name])).toEqual([
      ['tag', 'v1.0.0'],
      ['tag', 'plain'],
    ]);
  });

  it('makes a plain tag without asking for a message when all tags are to be signed', async () => {
    repo.git('config', 'tag.gpgSign', 'true');
    await repo.call({ type: 'createTag', name: 'plain', hash: first });
    expect(tagType('plain')).toBe('commit');
  });

  it('refuses names git cannot use and names that are taken', async () => {
    for (const name of ['', '-d', 'a b', 'a..b', 'x.lock']) {
      await expect(repo.call({ type: 'createTag', name, hash: first })).rejects.toMatchObject({
        code: 'INVALID_TAG_NAME',
      });
      await expect(repo.call({ type: 'deleteTag', name })).rejects.toThrow();
    }
    await repo.call({ type: 'createTag', name: 'v1', hash: first });
    await expect(
      repo.call({ type: 'createTag', name: 'v1', hash: repo.head() }),
    ).rejects.toMatchObject({ code: 'TAG_EXISTS' });
    expect(repo.head('v1')).toBe(first);
  });

  it.each([
    ['plain', undefined],
    ['annotated', 'Phát hành đầu tiên'],
  ])('brings back a deleted %s tag exactly as it was', async (_kind, message) => {
    await repo.call({ type: 'createTag', name: 'v1', hash: first, message });
    const tag = repo.head('refs/tags/v1');
    const id = await repo.snapshotIdOf({ type: 'deleteTag', name: 'v1' });
    expect(repo.git('tag', '--list')).toBe('');
    // Git throws away what nothing points to any more
    repo.git('reflog', 'expire', '--expire=now', '--all');
    repo.git('gc', '-q', '--prune=now');
    await repo.call({ type: 'restoreSnapshot', id });
    expect(repo.head('refs/tags/v1')).toBe(tag);
    expect(repo.git('fsck', '--no-dangling')).toBe('');
  });

  it('does not put a deleted tag over a new one of the same name', async () => {
    await repo.call({ type: 'createTag', name: 'v1', hash: first });
    const id = await repo.snapshotIdOf({ type: 'deleteTag', name: 'v1' });
    await repo.call({ type: 'createTag', name: 'v1', hash: repo.head() });
    await expect(repo.call({ type: 'restoreSnapshot', id })).rejects.toThrow();
    expect(repo.head('v1')).toBe(repo.head());
  });

  it('suggests the remote the branch pushes to, and pushes only the tag', async () => {
    expect(await repo.call({ type: 'getTagRemotes' })).toEqual({ remotes: [], suggested: null });
    const [origin, fork] = [await TestRepo.create('--bare'), await TestRepo.create('--bare')];
    repo.git('remote', 'add', 'origin', origin.dir);
    repo.git('remote', 'add', 'fork', fork.dir);
    expect((await repo.call<TagRemotes>({ type: 'getTagRemotes' })).suggested).toBe('origin');
    repo.git('config', 'branch.main.pushRemote', 'fork');
    expect((await repo.call<TagRemotes>({ type: 'getTagRemotes' })).suggested).toBe('fork');

    await repo.call({ type: 'createTag', name: 'v1', hash: first });
    await repo.call({ type: 'pushTag', name: 'v1', remote: 'fork' });
    expect(fork.git('for-each-ref', '--format=%(refname)').trim()).toBe('refs/tags/v1');
    expect(origin.git('for-each-ref')).toBe('');
    await expect(repo.call({ type: 'pushTag', name: 'v1', remote: '--mirror' })).rejects.toThrow();

    repo.git('tag', '-f', 'v1', 'HEAD');
    await expect(repo.call({ type: 'pushTag', name: 'v1', remote: 'fork' })).rejects.toMatchObject({
      code: 'TAG_ON_REMOTE',
    });
    expect(fork.head('v1')).toBe(first);
  });

  it('creates, pushes and deletes from the UI, and offers to undo the delete', async () => {
    const origin = await TestRepo.create('--bare');
    repo.git('remote', 'add', 'origin', origin.dir);
    await openRealStore(repo.dir);
    await actions().createTag('v1', first, '');
    expect(store().toast).toMatchObject({ kind: 'success', text: 'Created tag v1' });
    await actions().openPushTagDialog('v1');
    expect(actions().dialog).toMatchObject({ kind: 'pushTag', remotes: { suggested: 'origin' } });
    await actions().pushTag('v1', 'origin');
    expect(actions().dialog).toBeNull();
    expect(origin.head('v1')).toBe(first);
    await actions().deleteTag('v1');
    expect(repo.git('tag', '--list')).toBe('');
    await actions().undo(store().toast!.undo!);
    expect(repo.head('v1')).toBe(first);
  });
});
