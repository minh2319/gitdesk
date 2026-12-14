import { diffArrays } from 'diff';

export interface LineDiffPart {
  value: string[];
  count: number;
  added?: boolean;
  removed?: boolean;
}

/**
 * The exact algorithm is quadratic in the number of edits. Past this many it is abandoned for
 * anchors. This is a fixed count, not a time limit, because the extension and the webview must get
 * the same hunks from the same text.
 */
const MAX_EXACT_EDITS = 1500;

/**
 * Line diff of `a` and `b`, which are compared as they are. `texts` are the lines as written, when
 * `a` and `b` were changed for comparing (whitespace ignored): they decide only where a change that
 * could sit in several places is shown, by their indentation, as git does.
 */
export function diffLines(
  a: string[],
  b: string[],
  texts: { a: string[]; b: string[] } = { a, b },
): LineDiffPart[] {
  const raw: LineDiffPart[] = [];
  diffRange(a, b, raw);
  return compactChanges(a, b, mergeParts(raw), texts);
}

function diffRange(a: string[], b: string[], out: LineDiffPart[]): void {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start += 1;
  }
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }

  push(out, a.slice(0, start));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length === 0 || midB.length === 0) {
    push(out, midA, 'removed');
    push(out, midB, 'added');
  } else {
    const exact = diffArrays(midA, midB, { maxEditLength: MAX_EXACT_EDITS }) as
      | Array<{ value: string[]; added?: boolean; removed?: boolean }>
      | undefined;
    if (exact) {
      for (const p of exact) {
        push(out, p.value, p.added ? 'added' : p.removed ? 'removed' : undefined);
      }
    } else {
      diffAroundAnchors(midA, midB, out);
    }
  }
  push(out, a.slice(endA));
}

/** Patience diff: lines that occur once on both sides are matched first, then the gaps between. */
function diffAroundAnchors(a: string[], b: string[], out: LineDiffPart[]): void {
  const anchors = longestIncreasing(uniqueCommonLines(a, b));
  if (anchors.length === 0) {
    push(out, a, 'removed');
    push(out, b, 'added');
    return;
  }
  let fromA = 0;
  let fromB = 0;
  for (const [ai, bi] of anchors) {
    // An anchor may already be covered by a run matched after the previous one
    if (ai < fromA || bi < fromB) {
      continue;
    }
    diffRange(a.slice(fromA, ai), b.slice(fromB, bi), out);
    push(out, [a[ai]]);
    fromA = ai + 1;
    fromB = bi + 1;
  }
  diffRange(a.slice(fromA), b.slice(fromB), out);
}

function uniqueCommonLines(a: string[], b: string[]): Array<[number, number]> {
  const uniqueIndex = (lines: string[]) => {
    const seen = new Map<string, number>();
    lines.forEach((line, i) => seen.set(line, seen.has(line) ? -1 : i));
    return seen;
  };
  const inB = uniqueIndex(b);
  const pairs: Array<[number, number]> = [];
  for (const [line, ai] of uniqueIndex(a)) {
    const bi = inB.get(line);
    if (ai >= 0 && bi !== undefined && bi >= 0) {
      pairs.push([ai, bi]);
    }
  }
  return pairs.sort((x, y) => x[0] - y[0]);
}

/** Largest subset of pairs whose second index keeps growing */
function longestIncreasing(pairs: Array<[number, number]>): Array<[number, number]> {
  const tails: number[] = [];
  const previous: number[] = [];
  pairs.forEach(([, bi], i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]][1] < bi) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    previous[i] = lo > 0 ? tails[lo - 1] : -1;
    tails[lo] = i;
  });
  const result: Array<[number, number]> = [];
  for (let i = tails[tails.length - 1] ?? -1; i >= 0; i = previous[i]) {
    result.push(pairs[i]);
  }
  return result.reverse();
}

function push(out: LineDiffPart[], value: string[], kind?: 'added' | 'removed'): void {
  if (value.length > 0) {
    out.push({ value, count: value.length, ...(kind ? { [kind]: true } : {}) });
  }
}

/** Joins neighbouring parts of the same kind, with removals before additions in each change. */
function mergeParts(parts: LineDiffPart[]): LineDiffPart[] {
  const merged: LineDiffPart[] = [];
  let i = 0;
  while (i < parts.length) {
    const isChange = Boolean(parts[i].added || parts[i].removed);
    const same: string[] = [];
    const removed: string[] = [];
    const added: string[] = [];
    while (i < parts.length && Boolean(parts[i].added || parts[i].removed) === isChange) {
      const target = parts[i].removed ? removed : parts[i].added ? added : same;
      for (const line of parts[i].value) {
        target.push(line);
      }
      i += 1;
    }
    push(merged, same);
    push(merged, removed, 'removed');
    push(merged, added, 'added');
  }
  return merged;
}

/*
 * Where a change can slide, git shows it in one agreed place, and so must we: an added block that
 * starts and ends with the same line, such as "}," in JSON, could be marked one line higher or
 * lower and still be correct. What follows is git's xdl_change_compact (xdiff/xdiffi.c), with its
 * indent heuristic, which git uses by default: slide each change as far up and down as it goes,
 * join it with changes it touches, line it up with a change on the other side if it can, and
 * otherwise put it where the indentation says a block begins and ends.
 */

/** Changed-line flags of one side, with the lines compared and the lines as written */
interface Side {
  keys: string[];
  texts: string[];
  changed: Uint8Array;
}

/** A run of changed lines [start, end), possibly empty, between two unchanged lines */
interface Group {
  start: number;
  end: number;
}

const isChanged = (side: Side, i: number) => i >= 0 && i < side.keys.length && side.changed[i] === 1;

function groupInit(side: Side): Group {
  let end = 0;
  while (isChanged(side, end)) {
    end += 1;
  }
  return { start: 0, end };
}

function groupNext(side: Side, g: Group): boolean {
  if (g.end === side.keys.length) {
    return false;
  }
  g.start = g.end + 1;
  g.end = g.start;
  while (isChanged(side, g.end)) {
    g.end += 1;
  }
  return true;
}

function groupPrevious(side: Side, g: Group): boolean {
  if (g.start === 0) {
    return false;
  }
  g.end = g.start - 1;
  g.start = g.end;
  while (isChanged(side, g.start - 1)) {
    g.start -= 1;
  }
  return true;
}

function groupSlideDown(side: Side, g: Group): boolean {
  if (g.end < side.keys.length && side.keys[g.start] === side.keys[g.end]) {
    side.changed[g.start] = 0;
    side.changed[g.end] = 1;
    g.start += 1;
    g.end += 1;
    while (isChanged(side, g.end)) {
      g.end += 1;
    }
    return true;
  }
  return false;
}

function groupSlideUp(side: Side, g: Group): boolean {
  if (g.start > 0 && side.keys[g.start - 1] === side.keys[g.end - 1]) {
    g.start -= 1;
    g.end -= 1;
    side.changed[g.start] = 1;
    side.changed[g.end] = 0;
    while (isChanged(side, g.start - 1)) {
      g.start -= 1;
    }
    return true;
  }
  return false;
}

const MAX_INDENT = 200;
const MAX_BLANKS = 20;
const INDENT_HEURISTIC_MAX_SLIDING = 100;
const START_OF_FILE_PENALTY = 1;
const END_OF_FILE_PENALTY = 21;
const TOTAL_BLANK_WEIGHT = -30;
const POST_BLANK_WEIGHT = 6;
const RELATIVE_INDENT_PENALTY = -4;
const RELATIVE_INDENT_WITH_BLANK_PENALTY = 10;
const RELATIVE_OUTDENT_PENALTY = 24;
const RELATIVE_OUTDENT_WITH_BLANK_PENALTY = 17;
const RELATIVE_DEDENT_PENALTY = 23;
const RELATIVE_DEDENT_WITH_BLANK_PENALTY = 17;
const INDENT_WEIGHT = 60;

/** Columns of leading whitespace, or -1 for a line that is only whitespace */
function getIndent(line: string): number {
  let indent = 0;
  for (const ch of line) {
    // C's isspace, as git uses
    if (!' \t\n\v\f\r'.includes(ch)) {
      return indent;
    }
    if (ch === ' ') {
      indent += 1;
    } else if (ch === '\t') {
      indent += 8 - (indent % 8);
    }
    if (indent >= MAX_INDENT) {
      return MAX_INDENT;
    }
  }
  return -1;
}

interface SplitMeasurement {
  endOfFile: boolean;
  indent: number;
  preBlank: number;
  preIndent: number;
  postBlank: number;
  postIndent: number;
}

function measureSplit(side: Side, split: number): SplitMeasurement {
  const n = side.texts.length;
  const m: SplitMeasurement = {
    endOfFile: split >= n,
    indent: split >= n ? -1 : getIndent(side.texts[split]),
    preBlank: 0,
    preIndent: -1,
    postBlank: 0,
    postIndent: -1,
  };
  for (let i = split - 1; i >= 0; i--) {
    const indent = getIndent(side.texts[i]);
    if (indent !== -1) {
      m.preIndent = indent;
      break;
    }
    m.preBlank += 1;
    if (m.preBlank === MAX_BLANKS) {
      m.preIndent = 0;
      break;
    }
  }
  for (let i = split + 1; i < n; i++) {
    const indent = getIndent(side.texts[i]);
    if (indent !== -1) {
      m.postIndent = indent;
      break;
    }
    m.postBlank += 1;
    if (m.postBlank === MAX_BLANKS) {
      m.postIndent = 0;
      break;
    }
  }
  return m;
}

interface SplitScore {
  effectiveIndent: number;
  penalty: number;
}

function scoreAddSplit(m: SplitMeasurement, s: SplitScore): void {
  if (m.preIndent === -1 && m.preBlank === 0) {
    s.penalty += START_OF_FILE_PENALTY;
  }
  if (m.endOfFile) {
    s.penalty += END_OF_FILE_PENALTY;
  }
  const postBlank = m.indent === -1 ? 1 + m.postBlank : 0;
  const totalBlank = m.preBlank + postBlank;
  s.penalty += TOTAL_BLANK_WEIGHT * totalBlank;
  s.penalty += POST_BLANK_WEIGHT * postBlank;
  const indent = m.indent !== -1 ? m.indent : m.postIndent;
  const anyBlanks = totalBlank !== 0;
  s.effectiveIndent += indent;
  if (indent === -1 || m.preIndent === -1) {
    return;
  }
  if (indent > m.preIndent) {
    s.penalty += anyBlanks ? RELATIVE_INDENT_WITH_BLANK_PENALTY : RELATIVE_INDENT_PENALTY;
  } else if (indent < m.preIndent) {
    if (m.postIndent !== -1 && m.postIndent > indent) {
      s.penalty += anyBlanks ? RELATIVE_OUTDENT_WITH_BLANK_PENALTY : RELATIVE_OUTDENT_PENALTY;
    } else {
      s.penalty += anyBlanks ? RELATIVE_DEDENT_WITH_BLANK_PENALTY : RELATIVE_DEDENT_PENALTY;
    }
  }
}

function scoreCompare(s1: SplitScore, s2: SplitScore): number {
  const cmpIndents = Math.sign(s1.effectiveIndent - s2.effectiveIndent);
  return INDENT_WEIGHT * cmpIndents + (s1.penalty - s2.penalty);
}

function compactSide(side: Side, other: Side): void {
  const g = groupInit(side);
  const go = groupInit(other);
  for (;;) {
    if (g.end !== g.start) {
      let groupSize: number;
      let earliestEnd: number;
      let endMatchingOther: number;
      do {
        groupSize = g.end - g.start;
        endMatchingOther = -1;
        while (groupSlideUp(side, g)) {
          groupPrevious(other, go);
        }
        earliestEnd = g.end;
        if (go.end > go.start) {
          endMatchingOther = g.end;
        }
        while (groupSlideDown(side, g)) {
          groupNext(other, go);
          if (go.end > go.start) {
            endMatchingOther = g.end;
          }
        }
      } while (groupSize !== g.end - g.start);

      if (g.end === earliestEnd) {
        // It cannot slide
      } else if (endMatchingOther !== -1) {
        // Line it up with the change on the other side
        while (go.end === go.start) {
          groupSlideUp(side, g);
          groupPrevious(other, go);
        }
      } else {
        let shift = Math.max(earliestEnd, g.end - groupSize - 1, g.end - INDENT_HEURISTIC_MAX_SLIDING);
        let bestShift = -1;
        let best: SplitScore = { effectiveIndent: 0, penalty: 0 };
        for (; shift <= g.end; shift++) {
          const score: SplitScore = { effectiveIndent: 0, penalty: 0 };
          scoreAddSplit(measureSplit(side, shift), score);
          scoreAddSplit(measureSplit(side, shift - groupSize), score);
          if (bestShift === -1 || scoreCompare(score, best) <= 0) {
            best = score;
            bestShift = shift;
          }
        }
        while (g.end > bestShift) {
          groupSlideUp(side, g);
          groupPrevious(other, go);
        }
      }
    }
    if (!groupNext(side, g)) {
      break;
    }
    groupNext(other, go);
  }
}

function compactChanges(
  a: string[],
  b: string[],
  parts: LineDiffPart[],
  texts: { a: string[]; b: string[] },
): LineDiffPart[] {
  const sideA: Side = { keys: a, texts: texts.a, changed: new Uint8Array(a.length) };
  const sideB: Side = { keys: b, texts: texts.b, changed: new Uint8Array(b.length) };
  let i = 0;
  let j = 0;
  for (const p of parts) {
    if (p.removed) {
      sideA.changed.fill(1, i, i + p.count);
      i += p.count;
    } else if (p.added) {
      sideB.changed.fill(1, j, j + p.count);
      j += p.count;
    } else {
      i += p.count;
      j += p.count;
    }
  }
  if (!sideA.changed.includes(1) && !sideB.changed.includes(1)) {
    return parts;
  }
  compactSide(sideA, sideB);
  compactSide(sideB, sideA);

  const out: LineDiffPart[] = [];
  i = 0;
  j = 0;
  while (i < a.length || j < b.length) {
    const before = i + j;
    const sameFrom = i;
    while (i < a.length && j < b.length && !sideA.changed[i] && !sideB.changed[j]) {
      i += 1;
      j += 1;
    }
    push(out, a.slice(sameFrom, i));
    const removedFrom = i;
    while (i < a.length && sideA.changed[i]) {
      i += 1;
    }
    push(out, a.slice(removedFrom, i), 'removed');
    const addedFrom = j;
    while (j < b.length && sideB.changed[j]) {
      j += 1;
    }
    push(out, b.slice(addedFrom, j), 'added');
    if (i + j === before) {
      throw new Error('Line diff lost track of the unchanged lines');
    }
  }
  return out;
}
