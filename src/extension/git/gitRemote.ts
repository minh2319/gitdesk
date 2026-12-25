import type { RemoteInfo, StaleBranch } from '../../shared/protocol';
import { assertBranchName, listBranches } from './gitBranch';
import { GitError, runGit } from './gitRunner';
import { listWorktrees } from './gitWorktree';

/** An address can hold a password or token, which has no place on the screen */
export function hidePassword(url: string): string {
  return url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*:[^/@]*@/i, '$1');
}

export async function listRemotes(repoRoot: string): Promise<RemoteInfo[]> {
  const res = await runGit(repoRoot, ['remote', '-v']);
  return String(res.stdout)
    .split('\n')
    .map((line) => /^([^\t]+)\t(.*) \(fetch\)/.exec(line))
    .filter((m) => m !== null)
    .map(([, name, url]) => ({ name, url: hidePassword(url) }));
}

export async function addRemote(repoRoot: string, rawName: string, rawUrl: string): Promise<void> {
  const [name, url] = [rawName.trim(), rawUrl.trim()];
  const res = await runGit(repoRoot, ['check-ref-format', `refs/remotes/${name}/x`], { allowExitCodes: [0, 1] });
  if (!name || name.startsWith('-') || res.exitCode !== 0) {
    throw new GitError('INVALID_REMOTE', `Invalid name for a remote: ${rawName}`);
  }
  // "ext::" and the like would run a program
  if (!url || url.startsWith('-') || /^[a-z0-9]+::/i.test(url)) {
    throw new GitError('INVALID_REMOTE', 'Enter the address of the repository, such as https://… or git@….');
  }
  if ((await listRemotes(repoRoot)).some((r) => r.name === name)) {
    throw new GitError('INVALID_REMOTE', `There already is a remote called ${name}.`);
  }
  await runGit(repoRoot, ['remote', 'add', '--', name, url]);
}

export async function removeRemote(repoRoot: string, name: string): Promise<void> {
  if (!(await listRemotes(repoRoot)).some((r) => r.name === name)) {
    throw new GitError('INVALID_REMOTE', `There is no remote called ${name}.`);
  }
  await runGit(repoRoot, ['remote', 'remove', name]);
}

/** Which branch on a remote a local one pulls from and pushes to; null for none */
export async function setUpstream(repoRoot: string, rawBranch: string, upstream: string | null): Promise<void> {
  const branch = await assertBranchName(repoRoot, rawBranch);
  await runGit(
    repoRoot,
    upstream === null
      ? ['branch', '--unset-upstream', branch]
      : ['branch', `--set-upstream-to=${await assertBranchName(repoRoot, upstream)}`, branch],
  );
}

const MAIN_NAMES = new Set(['main', 'master', 'trunk', 'develop', 'dev']);

/** Local branches that are probably done with: merged into the current one, or deleted on the remote */
export async function listStaleBranches(repoRoot: string): Promise<StaleBranch[]> {
  const [branches, worktrees, mergedRes, headsRes] = await Promise.all([
    listBranches(repoRoot),
    listWorktrees(repoRoot),
    runGit(repoRoot, ['for-each-ref', '--merged=HEAD', '--format=%(refname:lstrip=2)', 'refs/heads'], {
      allowExitCodes: [0, 128, 129],
    }),
    runGit(repoRoot, ['for-each-ref', '--format=%(symref:lstrip=3)', 'refs/remotes/*/HEAD']),
  ]);
  const lines = (out: string | Buffer) => new Set(String(out).split('\n').filter(Boolean));
  const merged = lines(mergedRes.stdout);
  const kept = new Set([
    ...MAIN_NAMES,
    ...worktrees.map((w) => w.branch),
    // The main branch of a remote, whatever it is called there
    ...[...lines(headsRes.stdout)].map((name) => name.slice(name.indexOf('/') + 1)),
  ]);
  return branches
    .filter((b) => !b.remote && !b.current && !kept.has(b.name) && (merged.has(b.name) || b.upstreamGone))
    .map((b) => ({
      name: b.name,
      isMerged: merged.has(b.name),
      isGone: b.upstreamGone === true,
      lastCommitDate: b.lastCommitDate ?? '',
      lastCommitSubject: b.lastCommitSubject ?? '',
    }));
}
