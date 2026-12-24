import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseRemoteUrl } from '../src/extension/git/webLinks';
import { dispatchRpcRequest, type RpcHostAdapters } from '../src/extension/panel/rpcDispatcher';
import type { WebLinkTarget } from '../src/shared/protocol';
import { TestRepo } from './helpers/testRepo';

describe('the page of a remote', () => {
  it.each([
    ['https://github.com/ada/shop.git', 'GitHub', 'https://github.com/ada/shop'],
    ['https://ada:secret@github.com/ada/shop', 'GitHub', 'https://github.com/ada/shop'],
    ['git@github.com:ada/shop.git', 'GitHub', 'https://github.com/ada/shop'],
    ['ssh://git@ssh.github.com:443/ada/shop.git', 'GitHub', 'https://github.com/ada/shop'],
    ['git@gitlab.example.com:team/web/shop.git', 'GitLab', 'https://gitlab.example.com/team/web/shop'],
    ['ssh://git@gitlab.example.com:2222/team/shop.git/', 'GitLab', 'https://gitlab.example.com/team/shop'],
    ['https://gitlab.example.com:8443/team/shop.git', 'GitLab', 'https://gitlab.example.com:8443/team/shop'],
    ['git@bitbucket.org:team/shop.git', 'Bitbucket', 'https://bitbucket.org/team/shop'],
  ])('%s', (url, name, base) => {
    const found = parseRemoteUrl(url);
    expect(found?.site.name).toBe(name);
    expect(found?.base).toBe(base);
  });

  it.each([
    '/srv/git/github/shop.git',
    '../github.com/shop',
    'C:\\github\\shop',
    'C:/github/shop',
    'file:///srv/github.com/ada/shop',
    'https://example.com/ada/shop.git',
    'https://notgithub.com/ada/shop.git',
    'ext::sh -c "github.com:a/b"',
    'git@github.com:shop.git',
    'git@github.com:../../x',
    '',
  ])('has none for %s', (url) => {
    expect(parseRemoteUrl(url)).toBeNull();
  });
});

describe('links to pages of the repository', () => {
  let repo: TestRepo;
  let pushed: string;
  let local: string;
  const link = (target: WebLinkTarget) => repo.call<string>({ type: 'getWebLink', target });

  beforeEach(async () => {
    repo = await TestRepo.create();
    await repo.write('src/a #1.ts', 'one\n');
    pushed = repo.commitAll('pushed');
    repo.git('remote', 'add', 'origin', 'git@github.com:ada/shop.git');
    repo.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    repo.git('update-ref', 'refs/remotes/origin/feat/x', 'HEAD');
    await repo.write('src/a #1.ts', 'two\n');
    local = repo.commitAll('local');
  });
  afterEach(() => TestRepo.cleanup());

  it('opens a commit, a file in it, a branch and a new pull request', async () => {
    expect(await repo.call({ type: 'getWebSite' })).toEqual({ name: 'GitHub', remote: 'origin' });
    const base = 'https://github.com/ada/shop';
    expect(await link({ kind: 'commit', hash: pushed })).toBe(`${base}/commit/${pushed}`);
    expect(await link({ kind: 'file', hash: pushed, path: 'src/a #1.ts' })).toBe(
      `${base}/blob/${pushed}/src/a%20%231.ts`,
    );
    expect(await link({ kind: 'branch', name: 'main', isRemote: false })).toBe(`${base}/tree/main`);
    expect(await link({ kind: 'newRequest', name: 'origin/feat/x', isRemote: true })).toBe(
      `${base}/compare/feat/x?expand=1`,
    );
  });

  it('says so when the remote does not have it, instead of opening a page that is not there', async () => {
    await expect(link({ kind: 'commit', hash: local })).rejects.toMatchObject({ code: 'NOT_PUSHED' });
    repo.git('branch', 'feat/new');
    await expect(link({ kind: 'newRequest', name: 'feat/new', isRemote: false })).rejects.toThrow(
      'feat/new is not on origin yet. Push it first.',
    );
    await expect(link({ kind: 'commit', hash: '--all' })).rejects.toMatchObject({ code: 'INVALID_HASH' });
  });

  it('uses the name that a branch has on the remote', async () => {
    repo.git('branch', 'mine', 'HEAD~1');
    repo.git('config', 'branch.mine.remote', 'origin');
    repo.git('config', 'branch.mine.merge', 'refs/heads/feat/x');
    expect(await link({ kind: 'branch', name: 'mine', isRemote: false })).toBe(
      'https://github.com/ada/shop/tree/feat/x',
    );
  });

  it('opens the page through the host, and has no site for other remotes', async () => {
    repo.git('remote', 'set-url', 'origin', 'https://gitlab.com/team/shop.git');
    const openExternal = vi.fn();
    const target = { kind: 'newRequest', name: 'feat/x', isRemote: false } as const;
    const res = await dispatchRpcRequest(
      { id: '1', request: { type: 'openWebLink', repoRoot: repo.dir, target } },
      { openExternal } as unknown as RpcHostAdapters,
    );
    expect(res.ok).toBe(true);
    expect(openExternal).toHaveBeenCalledWith(
      'https://gitlab.com/team/shop/-/merge_requests/new?merge_request%5Bsource_branch%5D=feat%2Fx',
    );
    repo.git('remote', 'set-url', 'origin', '/srv/git/shop.git');
    expect(await repo.call({ type: 'getWebSite' })).toBeNull();
    await expect(link({ kind: 'commit', hash: pushed })).rejects.toMatchObject({ code: 'NO_WEB_SITE' });
  });
});
