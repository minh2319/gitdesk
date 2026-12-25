import type { BlameLineInfo } from '../../shared/protocol';

const STEPS: Array<[seconds: number, name: string]> = [
  [365 * 24 * 3600, 'year'],
  [30 * 24 * 3600, 'month'],
  [7 * 24 * 3600, 'week'],
  [24 * 3600, 'day'],
  [3600, 'hour'],
  [60, 'minute'],
];

export function timeAgo(dateIso: string, now = Date.now()): string {
  const seconds = (now - Date.parse(dateIso)) / 1000;
  if (!Number.isFinite(seconds)) {
    return '';
  }
  for (const [length, name] of STEPS) {
    const count = Math.floor(seconds / length);
    if (count >= 1) {
      return `${count} ${name}${count === 1 ? '' : 's'} ago`;
    }
  }
  return 'just now';
}

const MAX_SUMMARY = 80;

/** What is written after the line the cursor is on */
export function describeBlame(info: BlameLineInfo, now = Date.now()): string {
  if (info.uncommitted) {
    return 'You • Not committed yet';
  }
  const summary =
    info.summary.length > MAX_SUMMARY ? `${info.summary.slice(0, MAX_SUMMARY - 1).trimEnd()}…` : info.summary;
  return [`${info.author}, ${timeAgo(info.dateIso, now)}`, summary].filter(Boolean).join(' • ');
}

/** The part of a file that is blamed in one go: all of it, unless it is very long */
export const BLAME_BLOCK = 2000;

/** The 1-based lines to blame for a 0-based line, or null for the empty line after the last one */
export function blameBlock(line: number, lineCount: number, lastLineIsEmpty: boolean): { start: number; end: number } | null {
  const total = lastLineIsEmpty ? lineCount - 1 : lineCount;
  if (line >= total) {
    return null;
  }
  const start = Math.floor(line / BLAME_BLOCK) * BLAME_BLOCK + 1;
  return { start, end: Math.min(total, start + BLAME_BLOCK - 1) };
}

const NAME_WIDTH = 16;
const AGE_WIDTH = 14;
/** Spaces that are not folded into one */
const pad = (text: string, width: number) => {
  // By characters as people see them, so that accents and emoji do not count twice
  const letters = [...new Intl.Segmenter().segment(text)].map((s) => s.segment);
  const cut = letters.length > width ? [...letters.slice(0, width - 1), '…'] : letters;
  return cut.join('') + '\u00a0'.repeat(width - cut.length);
};

/** The text in front of a line. As wide for each of them, and empty when it says the same as the one above. */
export function blameColumn(info: BlameLineInfo | undefined, isRepeated: boolean, now = Date.now()): string {
  if (!info || isRepeated) {
    return '\u00a0'.repeat(NAME_WIDTH + 1 + AGE_WIDTH);
  }
  const [name, age] = info.uncommitted ? ['You', 'not committed'] : [info.author, timeAgo(info.dateIso, now)];
  return `${pad(name, NAME_WIDTH)}\u00a0${pad(age, AGE_WIDTH)}`.replace(/ /g, '\u00a0');
}

/** Who changed lines last, and how many people wrote them. Null when none of them is committed. */
export function summarizeAuthors(
  lines: Map<number, BlameLineInfo>,
  start: number,
  end: number,
  now = Date.now(),
): { last: string; authors: string; hash: string } | null {
  let newest: BlameLineInfo | undefined;
  const authors = new Set<string>();
  for (let line = start; line <= end; line += 1) {
    const info = lines.get(line);
    if (!info || info.uncommitted) {
      continue;
    }
    authors.add(info.author);
    if (!newest || info.dateIso > newest.dateIso) {
      newest = info;
    }
  }
  return newest
    ? {
        last: `${newest.author}, ${timeAgo(newest.dateIso, now)}`,
        authors: `${authors.size} author${authors.size === 1 ? '' : 's'}`,
        hash: newest.hash,
      }
    : null;
}

/** The names TypeScript makes up for functions without one, such as `items.map() callback` */
export function isAnonymousSymbol(name: string): boolean {
  return / callback$|^<(function|class)>$/.test(name);
}
