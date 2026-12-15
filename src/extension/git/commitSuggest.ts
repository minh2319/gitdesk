import fs from 'node:fs/promises';
import path from 'node:path';
import type { CommitSuggestionResult, DisplayStatus, FileChange } from '../../shared/protocol';
import { getRecentCommitMessages } from './gitOps';
import { GitError, resolveSafeRepoPath, runGit } from './gitRunner';
import { getRepoStatus, isBinaryBuffer } from './gitStatus';

export interface DiffFileStat {
  path: string;
  status: DisplayStatus;
  additions: number;
  deletions: number;
}

export interface CommitDiffSnapshot {
  scope: 'staged' | 'workingTree';
  branchName: string;
  files: DiffFileStat[];
  patch: string;
  recentMessages: string[];
}

const MAX_PATCH_CHARS = 8000;
const MAX_AI_PROMPT_PATCH_CHARS = 6000;
const GENERIC_DIR_SEGMENTS = new Set(['src', 'app', 'lib', 'libs', 'packages', 'pkg', 'components']);

export function sanitizeCommitSuggestion(raw: string): string {
  let cleaned = raw.replace(/\r\n/g, '\n').trim();
  const fenceMatch = /^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n```$/.exec(cleaned);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  cleaned = cleaned.replace(/^(commit message|suggested commit message)\s*:\s*/i, '').trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'")) ||
    (cleaned.startsWith('`') && cleaned.endsWith('`'))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

function isDocFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  const base = path.posix.basename(lower);
  return (
    lower.endsWith('.md') ||
    lower.endsWith('.mdx') ||
    lower.endsWith('.txt') ||
    lower.endsWith('.rst') ||
    lower.includes('/docs/') ||
    lower.startsWith('docs/') ||
    base.startsWith('readme') ||
    base.startsWith('changelog') ||
    base.startsWith('license')
  );
}

function isTestFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return (
    lower.includes('.test.') ||
    lower.includes('.spec.') ||
    lower.startsWith('test/') ||
    lower.startsWith('tests/') ||
    lower.includes('/test/') ||
    lower.includes('/tests/') ||
    lower.includes('/__tests__/')
  );
}

function isStyleFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return (
    lower.endsWith('.css') ||
    lower.endsWith('.scss') ||
    lower.endsWith('.sass') ||
    lower.endsWith('.less') ||
    lower.endsWith('.woff2') ||
    lower.endsWith('.woff') ||
    lower.includes('/styles/') ||
    lower.startsWith('styles/')
  );
}

function isChoreFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  const base = path.posix.basename(lower);
  return (
    base === 'package.json' ||
    base === 'package-lock.json' ||
    base === 'yarn.lock' ||
    base === 'pnpm-lock.yaml' ||
    base.startsWith('tsconfig') ||
    base.startsWith('vite.config') ||
    base.startsWith('esbuild') ||
    base.startsWith('.eslintrc') ||
    base.startsWith('.prettierrc') ||
    base === '.gitignore' ||
    base === 'makefile' ||
    base === 'dockerfile' ||
    lower.endsWith('.yml') ||
    lower.endsWith('.yaml') ||
    lower.endsWith('.toml') ||
    lower.endsWith('.ini') ||
    lower.endsWith('.lock') ||
    lower.startsWith('.github/')
  );
}

function isRedundantScope(seg: string, commitType: string): boolean {
  return (
    seg === commitType ||
    (commitType === 'test' && (seg === 'tests' || seg === '__tests__')) ||
    (commitType === 'docs' && (seg === 'doc' || seg === 'docs')) ||
    (commitType === 'style' && seg === 'styles')
  );
}

function inferScope(files: DiffFileStat[], commitType: string): string | null {
  const candidateSegments: string[] = [];
  for (const f of files) {
    const parts = f.path.split('/').filter(Boolean);
    if (parts.length <= 1) {
      return null;
    }
    const meaningful = parts
      .slice(0, -1)
      .find(
        (seg) =>
          !GENERIC_DIR_SEGMENTS.has(seg.toLowerCase()) &&
          !isRedundantScope(seg.toLowerCase(), commitType),
      );
    if (!meaningful) {
      return null;
    }
    candidateSegments.push(meaningful.toLowerCase());
  }

  if (candidateSegments.length === 0) {
    return null;
  }
  const first = candidateSegments[0];
  if (!candidateSegments.every((seg) => seg === first)) {
    return null;
  }
  const clean = first.replace(/[^a-z0-9_-]/g, '');
  return clean && clean.length <= 18 ? clean : null;
}

function extractAddedLines(patch: string): string[] {
  const lines: string[] = [];
  for (const line of patch.split('\n')) {
    if (line.startsWith('+++') || !line.startsWith('+')) {
      continue;
    }
    const content = line.slice(1).trim();
    if (content) {
      lines.push(content);
    }
  }
  return lines;
}

/** Added lines that belong to code files: words in docs or data say nothing about a bug fix */
function extractAddedCodeLines(patch: string): string[] {
  const lines: string[] = [];
  let inCode = true;
  for (const line of patch.split('\n')) {
    if (line.startsWith('+++')) {
      const target = line.replace(/^\+\+\+ (b\/)?/, '');
      inCode = !isDocFile(target) && !isDataFile(target);
      continue;
    }
    if (!inCode || !line.startsWith('+')) {
      continue;
    }
    const content = line.slice(1).trim();
    if (content) {
      lines.push(content);
    }
  }
  return lines;
}

function isDataFile(filePath: string): boolean {
  return /\.(csv|tsv|xlsx?|json|xml|sql|txt)$/i.test(filePath);
}

function extractMarkdownHeading(addedLines: string[]): string | null {
  for (const line of addedLines) {
    const m = /^#{1,4}\s+(.+)$/.exec(line);
    if (m) {
      const heading = m[1].replace(/[`*_#]/g, '').trim();
      if (heading.length >= 2) {
        return heading;
      }
    }
  }
  return null;
}

function extractAddedSymbol(addedLines: string[]): string | null {
  for (const line of addedLines) {
    const jsMatch =
      /^(?:export\s+)?(?:async\s+)?(?:function|class|interface|type)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(
        line,
      );
    if (jsMatch) {
      return jsMatch[1];
    }
    const constMatch = /^(?:export\s+)?const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (constMatch) {
      return constMatch[1];
    }
    const pyMatch = /^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(line);
    if (pyMatch) {
      return pyMatch[1];
    }
  }
  return null;
}

function hasFixSignal(files: DiffFileStat[], addedCodeLines: string[]): boolean {
  const codePaths = files
    .filter((f) => !isDocFile(f.path) && !isDataFile(f.path))
    .map((f) => f.path);
  const joined = `${codePaths.join(' ')}\n${addedCodeLines.slice(0, 60).join('\n')}`;
  return /\b(fix|bug|error|catch|fallback|guard|null|undefined|retry|timeout|prevent|clamp|handle|sanitize)\b/i.test(
    joined,
  );
}

function classifyCommitType(
  files: DiffFileStat[],
  addedLines: string[],
  totalAdd: number,
  totalDel: number,
  addedCodeLines: string[] = addedLines,
): string {
  if (files.every((f) => isDocFile(f.path))) {
    return 'docs';
  }
  if (files.every((f) => isTestFile(f.path))) {
    return 'test';
  }
  if (files.every((f) => isStyleFile(f.path))) {
    return 'style';
  }
  if (files.every((f) => f.status === 'deleted') || files.every((f) => isChoreFile(f.path))) {
    return 'chore';
  }
  // Only docs, data and config files: no code changed
  if (files.every((f) => isDocFile(f.path) || isDataFile(f.path) || isChoreFile(f.path))) {
    const docCount = files.filter((f) => isDocFile(f.path)).length;
    return docCount * 2 >= files.length ? 'docs' : 'chore';
  }
  if (files.every((f) => f.status === 'added' || f.status === 'untracked')) {
    return 'feat';
  }
  if (hasFixSignal(files, addedCodeLines)) {
    return 'fix';
  }
  if (totalAdd > totalDel * 2 + 5 && extractAddedSymbol(addedLines)) {
    return 'feat';
  }
  return 'refactor';
}

function truncateSubject(subject: string, maxLen = 72): string {
  const clean = subject.replace(/[\r\n]+/g, ' ').replace(/\.+$/, '').trim();
  if (clean.length <= maxLen) {
    return clean;
  }
  return `${clean.slice(0, maxLen - 3).trimEnd()}...`;
}

function statusVerb(status: DisplayStatus): string {
  switch (status) {
    case 'added':
    case 'untracked':
      return 'add';
    case 'deleted':
      return 'remove';
    case 'renamed':
      return 'rename';
    default:
      return 'update';
  }
}

/** The part of a path a summary names: the file itself at the root, else its first two folders */
function areaOf(filePath: string): string {
  const parts = filePath.split('/').filter(Boolean);
  if (parts.length <= 1) {
    return filePath;
  }
  return parts.slice(0, Math.min(2, parts.length - 1)).join('/');
}

interface AreaSummary {
  area: string;
  files: DiffFileStat[];
}

function summarizeAreas(files: DiffFileStat[]): AreaSummary[] {
  const byArea = new Map<string, DiffFileStat[]>();
  for (const f of files) {
    const area = areaOf(f.path);
    byArea.set(area, [...(byArea.get(area) ?? []), f]);
  }
  return [...byArea.entries()]
    .map(([area, list]) => ({ area, files: list }))
    .sort((a, b) => b.files.length - a.files.length || a.area.localeCompare(b.area));
}

function listWithMore(names: string[], max: number): string {
  if (names.length <= max) {
    return names.join(', ');
  }
  return `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
}

function leadVerbOf(files: DiffFileStat[]): string {
  const first = statusVerb(files[0].status);
  return files.every((f) => statusVerb(f.status) === first) ? first : 'update';
}

function lineStats(files: DiffFileStat[]): string {
  const add = files.reduce((sum, f) => sum + f.additions, 0);
  const del = files.reduce((sum, f) => sum + f.deletions, 0);
  return add + del > 0 ? ` (+${add} -${del})` : '';
}

function fileBullets(files: DiffFileStat[], withStats: boolean): string[] {
  const bullets = files
    .slice(0, 5)
    .map((f) => `- ${statusVerb(f.status)} ${f.path}${withStats ? lineStats([f]) : ''}`);
  if (files.length > 5) {
    bullets.push(`- ...and ${files.length - 5} more files`);
  }
  return bullets;
}

function withBody(subject: string, bullets: string[]): string {
  return bullets.length > 0 ? `${subject}\n\n${bullets.join('\n')}` : subject;
}

const KIND_PHRASE: Record<string, string> = {
  docs: 'update documentation',
  chore: 'update project configuration',
  test: 'update tests',
  style: 'update styles',
};

/**
 * Several distinct messages for the same changes, best first, so asking again gives another one
 */
export function buildHeuristicCandidates(snapshot: CommitDiffSnapshot): string[] {
  const { files, patch } = snapshot;
  if (files.length === 0) {
    return ['chore: update repository files'];
  }

  const totalAdd = files.reduce((sum, f) => sum + f.additions, 0);
  const totalDel = files.reduce((sum, f) => sum + f.deletions, 0);
  const addedLines = extractAddedLines(patch);
  const addedCodeLines = extractAddedCodeLines(patch);
  const commitType = classifyCommitType(files, addedLines, totalAdd, totalDel, addedCodeLines);
  const scope = inferScope(files, commitType);
  const prefix = scope ? `${commitType}(${scope})` : commitType;
  const leadVerb = leadVerbOf(files);
  const areas = summarizeAreas(files);
  const areaNames = areas.map((a) => a.area);
  const heading = extractMarkdownHeading(addedLines);
  const symbol = extractAddedSymbol(addedCodeLines);
  const baseNames = files.map((f) => path.posix.basename(f.path));

  let description: string;
  if (files.length === 1) {
    const verb = statusVerb(files[0].status);
    if (commitType === 'docs') {
      description = heading ? `${verb} ${baseNames[0]} (${heading})` : `${verb} ${baseNames[0]}`;
    } else {
      description = symbol ? `${verb} ${symbol} in ${baseNames[0]}` : `${verb} ${baseNames[0]}`;
    }
  } else if (files.length <= 3) {
    description = `${leadVerb} ${baseNames.join(', ')}`;
  } else if (scope !== null) {
    description = `${leadVerb} ${files.length} ${scope} files`;
  } else {
    description = `${leadVerb} ${listWithMore(areaNames, 3)}`;
  }

  const candidates: string[] = [];
  const mainSubject = truncateSubject(`${prefix}: ${description}`);
  candidates.push(files.length < 4 ? mainSubject : withBody(mainSubject, fileBullets(files, false)));

  // By area, with the size of each
  const areaBullets =
    areas.length > 1
      ? areas
          .slice(0, 5)
          .map((a) =>
            a.files.length === 1
              ? `- ${statusVerb(a.files[0].status)} ${a.files[0].path}${lineStats(a.files)}`
              : `- ${a.area}: ${leadVerbOf(a.files)} ${a.files.length} files${lineStats(a.files)}`,
          )
          .concat(areas.length > 5 ? [`- ...and ${areas.length - 5} more areas`] : [])
      : fileBullets(files, true);
  candidates.push(
    withBody(
      truncateSubject(`${prefix}: ${leadVerb} ${listWithMore(areaNames.length > 1 ? areaNames : baseNames, 2)}`),
      files.length > 1 ? areaBullets : [],
    ),
  );

  // By what changed rather than where
  const topArea = areaNames[0];
  let kindDescription = KIND_PHRASE[commitType] ?? '';
  if (commitType === 'docs' && heading) {
    kindDescription = `document ${heading}`;
  } else if (commitType === 'feat') {
    kindDescription = `add ${symbol ?? topArea}`;
  } else if (commitType === 'fix') {
    kindDescription = `fix ${symbol ? `${symbol} in ` : ''}${topArea}`;
  } else if (commitType === 'refactor') {
    kindDescription = `refactor ${symbol ?? topArea}`;
  }
  if (kindDescription) {
    candidates.push(withBody(truncateSubject(`${prefix}: ${kindDescription}`), files.length > 1 ? fileBullets(files, true) : []));
  }

  // The short form: one line only
  candidates.push(mainSubject);

  const seen = new Set<string>();
  return candidates.filter((c) => {
    const key = c.trim();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export function buildHeuristicCommitMessage(snapshot: CommitDiffSnapshot): string {
  return buildHeuristicCandidates(snapshot)[0];
}

/** The next message not suggested yet; once all were used, they come round again */
export function pickHeuristicCommitMessage(
  snapshot: CommitDiffSnapshot,
  variant = 0,
  avoid: readonly string[] = [],
): string {
  const candidates = buildHeuristicCandidates(snapshot);
  const used = new Set(avoid.map((m) => m.trim()));
  const fresh = candidates.filter((c) => !used.has(c.trim()));
  if (fresh.length > 0) {
    return fresh[0];
  }
  return candidates[Math.abs(variant) % candidates.length];
}

function parseNumstat(output: string): Map<string, { additions: number; deletions: number }> {
  const map = new Map<string, { additions: number; deletions: number }>();
  for (const line of output.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    const parts = line.split('\t');
    if (parts.length < 3) {
      continue;
    }
    const additions = parts[0] === '-' ? 0 : Number.parseInt(parts[0], 10) || 0;
    const deletions = parts[1] === '-' ? 0 : Number.parseInt(parts[1], 10) || 0;
    const filePath = parts.slice(2).join('\t');
    map.set(filePath, { additions, deletions });
  }
  return map;
}

async function readUntrackedSample(
  repoRoot: string,
  untrackedFiles: FileChange[],
  currentPatchLength: number,
): Promise<string> {
  if (untrackedFiles.length === 0 || currentPatchLength >= MAX_PATCH_CHARS) {
    return '';
  }
  const first = untrackedFiles[0];
  try {
    const safePath = await resolveSafeRepoPath(repoRoot, first.path);
    const buf = await fs.readFile(safePath);
    if (isBinaryBuffer(buf)) {
      return '';
    }
    const text = buf.toString('utf8');
    const lines = text.split(/\r?\n/).slice(0, 40);
    const body = [`+++ b/${first.path}`, ...lines.map((l) => `+${l}`)].join('\n');
    return body.slice(0, Math.max(0, MAX_PATCH_CHARS - currentPatchLength));
  } catch {
    return '';
  }
}

function buildAiPrompt(snapshot: CommitDiffSnapshot, avoid: readonly string[] = []): string {
  const fileSummary = snapshot.files
    .slice(0, 30)
    .map((f) => `- [${f.status}] ${f.path} (+${f.additions}/-${f.deletions})`)
    .join('\n');
  const truncatedFiles =
    snapshot.files.length > 30 ? `\n...and ${snapshot.files.length - 30} more files` : '';

  const recentSection =
    snapshot.recentMessages.length > 0
      ? `Recent commit subjects in this repo:\n${snapshot.recentMessages
          .map((m) => `- ${m}`)
          .join('\n')}\n\n`
      : '';

  const patchExcerpt = snapshot.patch.slice(0, MAX_AI_PROMPT_PATCH_CHARS);

  return [
    'Generate a concise, accurate Git commit message in Conventional Commits style for the changes below.',
    'Rules:',
    '- First line: <type>(<optional-scope>): <imperative summary> (<= 72 characters, no trailing period).',
    '- Only add a short blank line + 2-4 concise "- " bullet points if multiple distinct areas changed.',
    '- Output ONLY the commit message text with no markdown code fences or extra commentary.',
    '',
    `Branch: ${snapshot.branchName}`,
    `Scope: ${snapshot.scope === 'staged' ? 'Staged changes' : 'Working tree changes'}`,
    '',
    'Changed files:',
    `${fileSummary}${truncatedFiles}`,
    '',
    recentSection,
    patchExcerpt ? `Diff excerpt:\n${patchExcerpt}` : '',
    avoid.length > 0
      ? `\nAlready suggested (write a clearly different message: another wording or focus, never one of these):\n${avoid
          .slice(-5)
          .map((m) => `- ${m.split('\n')[0]}`)
          .join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export interface SuggestOptions {
  /** How many suggestions were already shown for these changes; 0 for the first */
  variant?: number;
  /** Messages already suggested, which a new suggestion must not repeat */
  avoid?: string[];
}

export async function suggestCommitMessage(
  repoRoot: string,
  completeWithAi?: (prompt: string) => Promise<string | null>,
  options: SuggestOptions = {},
): Promise<CommitSuggestionResult> {
  const variant = options.variant ?? 0;
  const avoid = (options.avoid ?? []).map((m) => m.trim()).filter(Boolean);
  const status = await getRepoStatus(repoRoot);
  if (status.files.length === 0) {
    throw new GitError('NO_CHANGES', 'No changed files to generate a commit message from.');
  }

  const stagedFiles = status.files.filter(
    (f) => f.stageState === 'staged' || f.stageState === 'partial',
  );
  const scope: 'staged' | 'workingTree' = stagedFiles.length > 0 ? 'staged' : 'workingTree';
  // Unversioned files are left out: they are often build output or scratch files, and a
  // repo can hold hundreds of them. They count only when nothing else changed.
  const trackedFiles = status.files.filter((f) => f.stageState !== 'untracked');
  const targetFiles =
    scope === 'staged' ? stagedFiles : trackedFiles.length > 0 ? trackedFiles : status.files;

  const numstatArgs =
    scope === 'staged' ? ['diff', '--cached', '--numstat'] : ['diff', '--numstat'];
  const patchArgs =
    scope === 'staged'
      ? ['diff', '--cached', '-U1', '--no-color']
      : ['diff', '-U1', '--no-color'];

  const [numstatRes, patchRes, recentMessages] = await Promise.all([
    runGit(repoRoot, numstatArgs, { allowExitCodes: [0, 1, 128] }),
    runGit(repoRoot, patchArgs, { allowExitCodes: [0, 1, 128] }),
    getRecentCommitMessages(repoRoot, 5),
  ]);

  const statsMap = parseNumstat(String(numstatRes.stdout ?? ''));
  const files: DiffFileStat[] = targetFiles.map((f) => {
    const stat = statsMap.get(f.path);
    return {
      path: f.path,
      status: f.displayStatus,
      additions: stat?.additions ?? 0,
      deletions: stat?.deletions ?? 0,
    };
  });

  let patch = String(patchRes.stdout ?? '').slice(0, MAX_PATCH_CHARS);
  if (scope === 'workingTree' && trackedFiles.length === 0 && patch.length < MAX_PATCH_CHARS) {
    const untracked = targetFiles.filter((f) => f.stageState === 'untracked');
    const untrackedSample = await readUntrackedSample(repoRoot, untracked, patch.length);
    if (untrackedSample) {
      patch = patch ? `${patch}\n${untrackedSample}` : untrackedSample;
    }
  }

  const snapshot: CommitDiffSnapshot = {
    scope,
    branchName: status.branch.name,
    files,
    patch,
    recentMessages,
  };

  if (completeWithAi) {
    try {
      const rawAi = await completeWithAi(buildAiPrompt(snapshot, avoid));
      if (rawAi) {
        const sanitized = sanitizeCommitSuggestion(rawAi);
        if (sanitized.length > 0 && !avoid.includes(sanitized.trim())) {
          return {
            message: sanitized,
            source: 'ai',
            scope,
            fileCount: files.length,
          };
        }
      }
    } catch {
      // Fall back cleanly to deterministic heuristic analyzer
    }
  }

  return {
    message: pickHeuristicCommitMessage(snapshot, variant, avoid),
    source: 'heuristic',
    scope,
    fileCount: files.length,
  };
}
