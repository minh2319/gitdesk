import type { WebLinkTarget, WebSite } from '../../shared/protocol';
import { assertSafeHash, GitError, runGit } from './gitRunner';
import { getTagRemotes } from './gitTag';

interface Site {
  name: WebSite['name'];
  commit: (hash: string) => string;
  file: (hash: string, path: string) => string;
  branch: (branch: string) => string;
  newRequest: (branch: string) => string;
}

const encodePath = (value: string) => value.split('/').map(encodeURIComponent).join('/');

const SITES: Record<WebSite['name'], Site> = {
  GitHub: {
    name: 'GitHub',
    commit: (hash) => `/commit/${hash}`,
    file: (hash, path) => `/blob/${hash}/${encodePath(path)}`,
    branch: (branch) => `/tree/${encodePath(branch)}`,
    newRequest: (branch) => `/compare/${encodePath(branch)}?expand=1`,
  },
  GitLab: {
    name: 'GitLab',
    commit: (hash) => `/-/commit/${hash}`,
    file: (hash, path) => `/-/blob/${hash}/${encodePath(path)}`,
    branch: (branch) => `/-/tree/${encodePath(branch)}`,
    newRequest: (branch) =>
      `/-/merge_requests/new?${encodeURIComponent('merge_request[source_branch]')}=${encodeURIComponent(branch)}`,
  },
  Bitbucket: {
    name: 'Bitbucket',
    commit: (hash) => `/commits/${hash}`,
    file: (hash, path) => `/src/${hash}/${encodePath(path)}`,
    branch: (branch) => `/branch/${encodePath(branch)}`,
    newRequest: (branch) => `/pull-requests/new?source=${encodeURIComponent(branch)}`,
  },
};

/** The page of a repository, from the address git fetches it from. Never holds a password from it. */
export function parseRemoteUrl(remoteUrl: string): { site: Site; base: string } | null {
  const url = remoteUrl.trim();
  let host: string;
  let path: string;
  if (/^[a-z][a-z+]*:\/\//i.test(url)) {
    if (!/^(https?|ssh|git|git\+ssh):/i.test(url) || !URL.canParse(url)) {
      return null;
    }
    const parsed = new URL(url);
    // The port of ssh is not that of the pages
    host = /^https?:$/.test(parsed.protocol) ? parsed.host : parsed.hostname;
    path = parsed.pathname;
  } else {
    const short = /^(?:[^@/\\:]+@)?([^/\\:]{2,}):(?!\\)(.+)$/.exec(url);
    if (!short) {
      return null;
    }
    [, host, path] = short;
  }
  host = host.toLowerCase().replace(/^(ssh|altssh)\.(?=github\.com$|gitlab\.com$|bitbucket\.org$)/, '');
  // Also an own server such as gitlab.example.com
  const labels = host.replace(/:\d+$/, '').split('.');
  const site = labels.includes('github')
    ? SITES.GitHub
    : labels.includes('gitlab')
      ? SITES.GitLab
      : host === 'bitbucket.org'
        ? SITES.Bitbucket
        : null;
  const repo = path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '');
  if (!site || !/^[a-z0-9.-]+(:\d+)?$/.test(host) || !/^[^/]+(\/[^/]+)+$/.test(repo) || /(^|\/)\.{1,2}(\/|$)/.test(repo)) {
    return null;
  }
  const names = repo.split('/').map((part) => (/%[0-9a-f]{2}/i.test(part) ? part : encodeURIComponent(part)));
  return { site, base: `https://${host}/${names.join('/')}` };
}

async function findSite(repoRoot: string) {
  const { remotes, suggested } = await getTagRemotes(repoRoot);
  for (const remote of new Set([...(suggested ? [suggested] : []), ...remotes])) {
    const res = await runGit(repoRoot, ['remote', 'get-url', remote], { allowExitCodes: [0, 2, 128] });
    const found = res.exitCode === 0 ? parseRemoteUrl(String(res.stdout)) : null;
    if (found) {
      return { ...found, remote };
    }
  }
  return null;
}

/** Where the repository can be seen in a browser, or null when no remote is on a site we know */
export async function getWebSite(repoRoot: string): Promise<WebSite | null> {
  const found = await findSite(repoRoot);
  return found && { name: found.site.name, remote: found.remote };
}

/** The branch as the remote names it, or null when it was never pushed there */
async function branchOnRemote(repoRoot: string, name: string, isRemote: boolean, remote: string) {
  const exists = async (ref: string) =>
    (await runGit(repoRoot, ['show-ref', '--verify', '--quiet', ref], { allowExitCodes: [0, 1, 128] }))
      .exitCode === 0;
  const prefix = `refs/remotes/${remote}/`;
  if (isRemote) {
    return name.startsWith(`${remote}/`) && (await exists(`refs/remotes/${name}`))
      ? name.slice(remote.length + 1)
      : null;
  }
  const res = await runGit(repoRoot, ['for-each-ref', '--format=%(refname)%00%(upstream)', `refs/heads/${name}`]);
  const [, upstream = ''] =
    String(res.stdout)
      .split('\n')
      .map((line) => line.split('\0'))
      .find(([ref]) => ref === `refs/heads/${name}`) ?? [];
  // A branch started from origin/main follows it without being it
  const ownUpstream = upstream.startsWith(prefix) ? upstream.slice(prefix.length) : '';
  for (const candidate of [name, ownUpstream]) {
    if (candidate && (await exists(prefix + candidate))) {
      return candidate;
    }
  }
  return null;
}

/** The address of a commit, a file in it, or a branch, once the remote has it */
export async function getWebLink(repoRoot: string, target: WebLinkTarget): Promise<string> {
  const found = await findSite(repoRoot);
  if (!found) {
    throw new GitError('NO_WEB_SITE', 'No remote of this repository is on GitHub, GitLab or Bitbucket.');
  }
  const { site, base, remote } = found;
  if (target.kind === 'commit' || target.kind === 'file') {
    const hash = assertSafeHash(target.hash);
    const holders = await runGit(repoRoot, [
      'for-each-ref',
      '--count=1',
      `--contains=${hash}`,
      '--format=%(refname)',
      `refs/remotes/${remote}`,
      // Fetched with a tag only, as after its branch was deleted
      'refs/tags',
    ]);
    if (!String(holders.stdout).trim()) {
      throw new GitError(
        'NOT_PUSHED',
        `${hash.slice(0, 7)} is not on ${remote} yet. Push it first, or fetch if someone else did.`,
      );
    }
    return base + (target.kind === 'commit' ? site.commit(hash) : site.file(hash, target.path));
  }
  const branch = await branchOnRemote(repoRoot, target.name, target.isRemote, remote);
  if (!branch) {
    throw new GitError('NOT_PUSHED', `${target.name} is not on ${remote} yet. Push it first.`);
  }
  return base + (target.kind === 'branch' ? site.branch(branch) : site.newRequest(branch));
}
