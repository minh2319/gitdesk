import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { diffArrays } from 'diff';
import { describe, expect, it } from 'vitest';
import { computeDiff } from '../src/shared/diffEngine';
import { diffLines } from '../src/shared/lineDiff';
import { revertSelectedLines } from '../src/shared/linePatch';

function apply(a: string[], parts: ReturnType<typeof diffLines>): string[] {
  const out: string[] = [];
  let i = 0;
  for (const p of parts) {
    if (p.removed) {
      i += p.count;
    } else {
      out.push(...p.value);
      if (!p.added) {
        expect(a.slice(i, i + p.count)).toEqual(p.value);
        i += p.count;
      }
    }
  }
  expect(i).toBe(a.length);
  return out;
}

/** The best of three runs: other tests on the same machine only ever make a run slower */
function fastest(run: () => void): number {
  return Math.min(
    ...[1, 2, 3].map(() => {
      const start = performance.now();
      run();
      return performance.now() - start;
    }),
  );
}

describe('diffLines', () => {
  it('gives the same result as the reference diff on ordinary edits', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let round = 0; round < 200; round++) {
      const a = Array.from({ length: rnd(40) }, () => `${rnd(8)}`);
      const b = a.filter(() => rnd(5) > 0).flatMap((l) => (rnd(6) === 0 ? [l, `${rnd(8)}`] : [l]));
      const parts = diffLines(a, b);
      expect(apply(a, parts)).toEqual(b);
      const edits = (ps: Array<{ added?: boolean; removed?: boolean; count?: number; value: string[] }>) =>
        ps.reduce((n, p) => n + (p.added || p.removed ? p.value.length : 0), 0);
      expect(edits(parts)).toBe(edits(diffArrays(a, b)));
    }
  });

  it('stays fast and correct when a large file is rewritten', () => {
    const a = Array.from({ length: 20000 }, (_, i) => (i % 50 === 0 ? `keep ${i}` : `old ${i}`));
    const b = Array.from({ length: 20000 }, (_, i) => (i % 50 === 0 ? `keep ${i}` : `new ${i}`));
    const parts = diffLines(a, b);
    expect(fastest(() => diffLines(a, b))).toBeLessThan(1000);
    expect(apply(a, parts)).toEqual(b);
    // The lines both versions share are still matched up
    expect(parts.filter((p) => !p.added && !p.removed)).toHaveLength(400);
  });

  it('handles a large rewrite without any shared unique line', () => {
    const a = Array.from({ length: 8000 }, (_, i) => `a${i % 97}`);
    const b = Array.from({ length: 8000 }, (_, i) => `b${i % 89}`);
    expect(apply(a, diffLines(a, b))).toEqual(b);
    expect(fastest(() => diffLines(a, b))).toBeLessThan(1000);
  });
});

describe('where a change that could slide is shown', () => {
  type Span = [number, number, number, number];
  const ours = (left: string, right: string): Span[] =>
    computeDiff(left, right, { path: 'f', whitespaceMode: 'none', editable: false }).hunks.map((h) => [
      h.leftStart,
      h.leftEnd,
      h.rightStart,
      h.rightEnd,
    ]);

  /** Hunks of `git diff -U0`, 0-based and end-exclusive like ours */
  const gits = (left: string, right: string): Span[] => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitdesk-slide-'));
    try {
      fs.writeFileSync(path.join(dir, 'a'), left);
      fs.writeFileSync(path.join(dir, 'b'), right);
      let out = '';
      try {
        execFileSync('git', ['diff', '--no-index', '-U0', '--no-color', 'a', 'b'], { cwd: dir, encoding: 'utf8' });
      } catch (err) {
        out = (err as { stdout: string }).stdout; // Exit code 1 means the files differ
      }
      return [...out.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map((m) => {
        const lc = m[2] === undefined ? 1 : Number(m[2]);
        const rc = m[4] === undefined ? 1 : Number(m[4]);
        const ls = lc === 0 ? Number(m[1]) : Number(m[1]) - 1;
        const rs = rc === 0 ? Number(m[3]) : Number(m[3]) - 1;
        return [ls, ls + lc, rs, rs + rc];
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  const pkg = (name: string) =>
    [`    "node_modules/${name}": {`, `      "version": "1.0.0",`, `      "bin": {`, `        "${name}": "cli.js"`, `      }`, `    },`];

  it('marks an added package-lock entry from its name to its closing brace, as git does', () => {
    const left = ['{', ...pkg('a'), ...pkg('c'), '}', ''].join('\n');
    const right = ['{', ...pkg('a'), ...pkg('b'), ...pkg('c'), '}', ''].join('\n');
    const [hunk] = ours(left, right);
    expect(right.split('\n')[hunk[2]]).toBe('    "node_modules/b": {');
    expect(right.split('\n')[hunk[3] - 1]).toBe('    },');
    expect(ours(left, right)).toEqual(gits(left, right));
  });

  it('puts added and removed blocks where git does, in code, JSON and CSS', () => {
    const files = [
      ['{', ...pkg('a'), ...pkg('b'), ...pkg('c'), ...pkg('d'), '}'],
      ['.a {', '  color: red;', '}', '', '.b {', '  color: red;', '}', '', '.c {', '  margin: 0;', '}'],
      ['function f() {', '  if (x) {', '    return 1;', '  }', '', '  if (y) {', '    return 1;', '  }', '}'],
    ];
    let seed = 11;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    let checked = 0;
    for (const base of files) {
      for (let round = 0; round < 60; round++) {
        // Insert or remove a run of lines copied from elsewhere in the file, so it can slide
        const from = rnd(base.length);
        const run = base.slice(from, from + 1 + rnd(6));
        const at = rnd(base.length + 1);
        const edited = round % 2 === 0 ? [...base.slice(0, at), ...run, ...base.slice(at)] : base.filter((_, i) => i < at || i >= at + run.length);
        const [left, right] = round % 4 < 2 ? [base, edited] : [edited, base];
        const l = `${left.join('\n')}\n`;
        const r = `${right.join('\n')}\n`;
        expect(ours(l, r), `${l}\n----\n${r}`).toEqual(gits(l, r));
        checked += 1;
      }
    }
    expect(checked).toBe(180);
  });
});

describe('revertSelectedLines', () => {
  const revert = (left: string, right: string, side: 'left' | 'right', start: number, end: number) => {
    const doc = computeDiff(left, right, { path: 'f', whitespaceMode: 'none', editable: true });
    return revertSelectedLines(doc, { side, start, end });
  };

  it('reverts only the selected lines of a block', () => {
    expect(revert('a\nb\nc\n', 'A\nB\nC\n', 'right', 1, 2)).toBe('A\nb\nC\n');
    expect(revert('a\n', 'a\n1\n2\n3\n', 'right', 2, 3)).toBe('a\n1\n3\n');
    expect(revert('1\n2\n3\n4\n', '1\n4\n', 'left', 1, 2)).toBe('1\n2\n4\n');
  });

  it('returns null when the selection has no changed line', () => {
    expect(revert('a\nb\n', 'a\nB\n', 'right', 0, 1)).toBeNull();
  });
});
