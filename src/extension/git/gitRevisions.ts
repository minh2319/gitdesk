import { runGit } from './gitRunner';

export interface FileRevision {
  hash: string;
  shortHash: string;
  author: string;
  dateIso: string;
  subject: string;
  /** What the file was called in this commit */
  path: string;
  isDeleted: boolean;
}

const MAX_REVISIONS = 1000;

/** The commits that changed a file, newest first, also from before it was renamed */
export async function getFileRevisions(repoRoot: string, path: string): Promise<FileRevision[]> {
  const res = await runGit(
    repoRoot,
    ['log', '--follow', '-M', '-z', '--name-status', `--max-count=${MAX_REVISIONS}`,
      '--format=%x01%H%x00%h%x00%an%x00%aI%x00%s', 'HEAD', '--', path],
    { allowExitCodes: [0, 128], maxBuffer: 50 * 1024 * 1024 },
  );
  if (res.exitCode !== 0) {
    return [];
  }
  return String(res.stdout)
    .split('\x01')
    .filter(Boolean)
    .map((block) => {
      const [hash, shortHash, author, dateIso, subject, ...rest] = block.split('\0');
      const [status = '', ...names] = rest.map((field) => field.replace(/^\n/, '')).filter(Boolean);
      return {
        hash,
        shortHash,
        author,
        dateIso,
        subject: subject ?? '',
        // A rename names the old file first
        path: names.at(-1) ?? path,
        isDeleted: status === 'D',
      };
    });
}

/** The bytes of a file in a commit, or null when it is not in there */
export async function readFileAt(repoRoot: string, hash: string, path: string): Promise<Buffer | null> {
  const res = await runGit(repoRoot, ['cat-file', 'blob', `${hash}:${path}`], {
    encoding: 'buffer',
    allowExitCodes: [0, 128],
    maxBuffer: 200 * 1024 * 1024,
  });
  return res.exitCode === 0 ? (res.stdout as Buffer) : null;
}
