import type { WebLinkTarget, WebSite } from '../../shared/protocol';
import { assertSafeHash, GitError, runGit } from './gitRunner';
import { getTagRemotes } from './gitTag';

interface Site {
  name: WebSite['name'];
  commit: (hash: string) => string;
  file: (hash: string, path: string) => string;
  lines: (start: number, end: number) => string;
  branch: (branch: string) => string;
  newRequest: (branch: string) => string;
  issue: (number: number) => string;
}

const encodePath = (value: string) => value.split('/').map(encodeURIComponent).join('/');

const SITES: Record<WebSite['name'], Site> = {
  GitHub: {
    name: 'GitHub',
    commit: (hash) => `/commit/${hash}`,
    file: (hash, path) => `/blob/${hash}/${encodePath(path)}`,
    lines: (start, end) => (start === end ? `#L${start}` : `#L${start}-L${end}`),
    branch: (branch) => `/tree/${encodePath(branch)}`,
    newRequest: (branch) => `/compare/${encodePath(branch)}?expand=1`,
    // Also leads to pull requests, which share their numbers with issues
    issue: (number) => `/issues/${number}`,
  },
  GitLab: {
    name: 'GitLab',
    commit: (hash) => `/-/commit/${hash}`,
    file: (hash, path) => `/-/blob/${hash}/${encodePath(path)}`,
    lines: (start, end) => (start === end ? `#L${start}` : `#L${start}-${end}`),
    branch: (branch) => `/-/tree/${encodePath(branch)}`,
    newRequest: (branch) =>
      `/-/merge_requests/new?${encodeURIComponent('merge_request[source_branch]')}=${encodeURIComponent(branch)}`,
    issue: (number) => `/-/issues/${number}`,
  },
  Bitbucket: {
    name: 'Bitbucket',
    commit: (hash) => `/commits/${hash}`,
    file: (hash, path) => `/src/${hash}/${encodePath(path)}`,
    lines: (start, end) => (start === end ? `#lines-${start}` : `#lines-${start}:${end}`),
    branch: (branch) => `/branch/${encodePath(branch)}`,
    newRequest: (branch) => `/pull-requests/new?source=${encodeURIComponent(branch)}`,
    // Its own commit messages mean pull requests by these numbers
    issue: (number) => `/pull-requests/${number}`,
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
    // Who has two accounts tells them apart by a name in the SSH settings, such as github.com-work
    host = host.replace(/^(github\.com|gitlab\.com|bitbucket\.org)[-_].*$/i, '$1');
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

/** The newest commit of the current branch that the remote has too, as far as we know */
export async function getPublishedCommit(repoRoot: string): Promise<string> {
  const found = await findSite(repoRoot);
  if (!found) {
    throw new GitError('NO_WEB_SITE', 'No remote of this repository is on GitHub, GitLab or Bitbucket.');
  }
  const line = async (args: string[]) =>
    String((await runGit(repoRoot, args, { allowExitCodes: [0, 1, 128] })).stdout).trim();
  // The oldest commit that only we have comes right after it; with none of those it is HEAD itself
  const own = await line(['rev-list', '--first-parent', 'HEAD', '--not', `--remotes=${found.remote}`]);
  const oldest = own.split('\n').pop();
  const hash = await line(['rev-parse', '--verify', '--quiet', oldest ? `${oldest}^1` : 'HEAD']);
  if (!hash) {
    throw new GitError('NOT_PUSHED', `Nothing of this branch is on ${found.remote} yet. Push it first.`);
  }
  return hash;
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
    if (target.kind === 'commit') {
      return base + site.commit(hash);
    }
    const { lines } = target;
    return base + site.file(hash, target.path) + (lines ? site.lines(lines.start, lines.end) : '');
  }
  if (target.kind === 'issue') {
    if (!Number.isSafeInteger(target.number) || target.number < 1) {
      throw new GitError('INVALID_ISSUE', 'This is not the number of an issue.');
    }
    return base + site.issue(target.number);
  }
  const branch = await branchOnRemote(repoRoot, target.name, target.isRemote, remote);
  if (!branch) {
    throw new GitError('NOT_PUSHED', `${target.name} is not on ${remote} yet. Push it first.`);
  }
  return base + (target.kind === 'branch' ? site.branch(branch) : site.newRequest(branch));
}
