import type { Contributor } from '../../shared/protocol';
import { runGit } from './gitRunner';

const MONTH_S = 30 * 24 * 3600;
export const ACTIVITY_MONTHS = 12;

/** Lines of `email NUL name NUL time`, newest commit first */
export function countContributors(raw: string, now = Date.now() / 1000): Contributor[] {
  const people = new Map<string, Contributor & { last: number }>();
  for (const line of raw.split('\n')) {
    const [email, name, at] = line.split('\0');
    const time = Number(at);
    if (!name || !Number.isFinite(time)) {
      continue;
    }
    // One person writes their address in more than one way, but not their account in it
    const key = email.toLowerCase() || name;
    let person = people.get(key);
    if (!person) {
      person = {
        name,
        email,
        commits: 0,
        last: time,
        lastCommitIso: new Date(time * 1000).toISOString(),
        activity: Array<number>(ACTIVITY_MONTHS).fill(0),
      };
      people.set(key, person);
    }
    person.commits += 1;
    if (time > person.last) {
      person.last = time;
      person.lastCommitIso = new Date(time * 1000).toISOString();
    }
    const monthsAgo = Math.floor(Math.max(0, now - time) / MONTH_S);
    if (monthsAgo < ACTIVITY_MONTHS) {
      person.activity[ACTIVITY_MONTHS - 1 - monthsAgo] += 1;
    }
  }
  return [...people.values()]
    .map(({ last: _last, ...person }) => person)
    .sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name));
}

/** Everyone who wrote commits of the current branch, busiest first. Follows the .mailmap file. */
export async function listContributors(repoRoot: string): Promise<Contributor[]> {
  const res = await runGit(repoRoot, ['log', '--format=%aE%x00%aN%x00%at', 'HEAD', '--'], {
    allowExitCodes: [0, 128],
    maxBuffer: 200 * 1024 * 1024,
  });
  return res.exitCode === 0 ? countContributors(String(res.stdout)) : [];
}
