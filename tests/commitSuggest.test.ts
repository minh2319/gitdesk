import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildHeuristicCandidates,
  buildHeuristicCommitMessage,
  pickHeuristicCommitMessage,
  sanitizeCommitSuggestion,
  suggestCommitMessage,
} from '../src/extension/git/commitSuggest';

const execFileAsync = promisify(execFile);

const tempDirs: string[] = [];

async function initTempRepo(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitdesk-suggest-'));
  tempDirs.push(dir);
  await execFileAsync('git', ['init', '-b', 'main'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.name', 'Test User'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  await fs.writeFile(path.join(dir, 'README.md'), '# Repo\n', 'utf8');
  await fs.writeFile(path.join(dir, 'app.ts'), 'export function main() { return 1; }\n', 'utf8');
  await execFileAsync('git', ['add', '.'], { cwd: dir });
  await execFileAsync('git', ['commit', '-m', 'chore: init repo'], { cwd: dir });
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

describe('sanitizeCommitSuggestion', () => {
  it('strips code fences, labels, and surrounding quotes', () => {
    expect(sanitizeCommitSuggestion('```\nfeat(diff): add suggest button\n```')).toBe(
      'feat(diff): add suggest button',
    );
    expect(sanitizeCommitSuggestion('Commit message: "fix(git): handle unborn HEAD"')).toBe(
      'fix(git): handle unborn HEAD',
    );
  });
});

describe('buildHeuristicCommitMessage', () => {
  it('classifies docs and extracts Vietnamese Markdown heading', () => {
    const msg = buildHeuristicCommitMessage({
      scope: 'workingTree',
      branchName: 'main',
      recentMessages: [],
      files: [{ path: 'Docs/Task/MO_TA_FLOW.md', status: 'modified', additions: 12, deletions: 0 }],
      patch: [
        '+++ b/Docs/Task/MO_TA_FLOW.md',
        '+### 4. Trường hợp đặc biệt: Lỡ nạp file sai dữ liệu',
        '+- Nguyên tắc: kiểm tra dữ liệu đầu vào.',
      ].join('\n'),
    });
    expect(msg.startsWith('docs(task):')).toBe(true);
    expect(msg).toContain('Trường hợp đặc biệt');
    expect(msg.length).toBeLessThanOrEqual(72);
  });

  it('classifies test, style, chore, feat, and fix appropriately', () => {
    expect(
      buildHeuristicCommitMessage({
        scope: 'staged',
        branchName: 'main',
        recentMessages: [],
        files: [{ path: 'tests/commitSuggest.test.ts', status: 'added', additions: 40, deletions: 0 }],
        patch: '',
      }),
    ).toBe('test: add commitSuggest.test.ts');

    expect(
      buildHeuristicCommitMessage({
        scope: 'staged',
        branchName: 'main',
        recentMessages: [],
        files: [{ path: 'src/webview/styles/jetbrains.css', status: 'modified', additions: 20, deletions: 5 }],
        patch: '',
      }),
    ).toBe('style(webview): update jetbrains.css');

    expect(
      buildHeuristicCommitMessage({
        scope: 'staged',
        branchName: 'main',
        recentMessages: [],
        files: [{ path: 'package.json', status: 'modified', additions: 1, deletions: 1 }],
        patch: '',
      }),
    ).toBe('chore: update package.json');

    expect(
      buildHeuristicCommitMessage({
        scope: 'staged',
        branchName: 'main',
        recentMessages: [],
        files: [{ path: 'src/extension/git/commitSuggest.ts', status: 'added', additions: 90, deletions: 0 }],
        patch: '+export async function suggestCommitMessage() {\n+  return null;\n+}',
      }),
    ).toBe('feat(extension): add suggestCommitMessage in commitSuggest.ts');

    expect(
      buildHeuristicCommitMessage({
        scope: 'workingTree',
        branchName: 'main',
        recentMessages: [],
        files: [{ path: 'src/extension/git/gitOps.ts', status: 'modified', additions: 4, deletions: 1 }],
        patch: '+if (!trimmed) { throw new Error("fallback guard"); }',
      }),
    ).toBe('fix(extension): update gitOps.ts');
  });

  it('includes up to 5 bullet lines when 4+ files changed and keeps subject <= 72 chars', () => {
    const files = Array.from({ length: 6 }, (_, i) => ({
      path: `src/webview/components/very-long-component-name-number-${i + 1}.tsx`,
      status: 'modified' as const,
      additions: 3,
      deletions: 1,
    }));
    const msg = buildHeuristicCommitMessage({
      scope: 'workingTree',
      branchName: 'main',
      recentMessages: [],
      files,
      patch: '',
    });
    const [subject, , ...bullets] = msg.split('\n');
    expect(subject.length).toBeLessThanOrEqual(72);
    expect(bullets).toHaveLength(6); // 5 files + "...and 1 more files"
    expect(bullets[5]).toBe('- ...and 1 more files');
  });
});

describe('suggestCommitMessage integration', () => {
  it('prioritizes staged changes when both staged and unstaged edits exist, and falls back to workingTree otherwise', async () => {
    const dir = await initTempRepo();

    // Unstaged change only (keep main() unchanged, add helperFn)
    await fs.writeFile(
      path.join(dir, 'app.ts'),
      'export function main() { return 1; }\nexport function helperFn() { return 3; }\n',
      'utf8',
    );
    const workingSuggestion = await suggestCommitMessage(dir);
    expect(workingSuggestion.source).toBe('heuristic');
    expect(workingSuggestion.scope).toBe('workingTree');
    expect(workingSuggestion.fileCount).toBe(1);
    expect(workingSuggestion.message).toContain('helperFn');

    // Stage README.md only while app.ts stays unstaged -> staged scope wins
    await fs.writeFile(path.join(dir, 'README.md'), '# Repo\n\n## Getting Started\nInstall steps.\n', 'utf8');
    await execFileAsync('git', ['add', 'README.md'], { cwd: dir });

    const stagedSuggestion = await suggestCommitMessage(dir);
    expect(stagedSuggestion.scope).toBe('staged');
    expect(stagedSuggestion.fileCount).toBe(1);
    expect(stagedSuggestion.message).toMatch(/^docs:/);
    expect(stagedSuggestion.message).toContain('Getting Started');
  });

  it('uses AI completer when available and falls back to heuristic when AI throws', async () => {
    const dir = await initTempRepo();
    await fs.writeFile(path.join(dir, 'app.ts'), 'export function main() { return 9; }\n', 'utf8');

    const aiOk = await suggestCommitMessage(dir, async () => '```\nfeat(core): update return value\n```');
    expect(aiOk).toEqual({
      message: 'feat(core): update return value',
      source: 'ai',
      scope: 'workingTree',
      fileCount: 1,
    });

    const warnSpy = vi.fn(async () => {
      throw new Error('Model unavailable');
    });
    const fallback = await suggestCommitMessage(dir, warnSpy);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(fallback.source).toBe('heuristic');
    expect(fallback.message).toContain('app.ts');
  });

  it('leaves unversioned files out while tracked files changed', async () => {
    const dir = await initTempRepo();
    await fs.writeFile(path.join(dir, 'README.md'), '# Repo\n\n## Usage\nRun it.\n', 'utf8');
    await fs.mkdir(path.join(dir, 'build'));
    for (let i = 0; i < 20; i++) {
      await fs.writeFile(path.join(dir, 'build', `out-${i}.log`), 'error: retry\n', 'utf8');
    }
    const res = await suggestCommitMessage(dir);
    expect(res.fileCount).toBe(1);
    expect(res.message).toMatch(/^docs:/);
    expect(res.message).not.toContain('build/');
  });

  it('gives a different message each time it is asked again, then comes round', async () => {
    const dir = await initTempRepo();
    await fs.mkdir(path.join(dir, 'Docs/Task'), { recursive: true });
    for (const name of ['A.md', 'B.md', 'C.md']) {
      await fs.writeFile(path.join(dir, 'Docs/Task', name), `# ${name}\n`, 'utf8');
    }
    await execFileAsync('git', ['add', '.'], { cwd: dir });
    await execFileAsync('git', ['commit', '-m', 'docs: add task docs'], { cwd: dir });
    for (const name of ['A.md', 'B.md', 'C.md']) {
      await fs.appendFile(path.join(dir, 'Docs/Task', name), '\n## Error handling\nRetry on timeout.\n', 'utf8');
    }
    await fs.writeFile(path.join(dir, 'README.md'), '# Repo\n\nMore.\n', 'utf8');
    await fs.writeFile(path.join(dir, 'config.ini'), 'a=1\n', 'utf8');
    await execFileAsync('git', ['add', 'config.ini'], { cwd: dir });
    await execFileAsync('git', ['commit', '-m', 'chore: add config'], { cwd: dir });
    await fs.writeFile(path.join(dir, 'config.ini'), 'a=2\n', 'utf8');

    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await suggestCommitMessage(dir, undefined, { variant: seen.length, avoid: [...seen] });
      expect(seen).not.toContain(res.message);
      // Words like "error" or "retry" in docs do not make it a fix
      expect(res.message.startsWith('fix')).toBe(false);
      seen.push(res.message);
    }
    expect(seen[0]).toMatch(/^docs/);

    // An AI answer equal to one already shown is not used again
    const ai = await suggestCommitMessage(dir, async () => seen[0], { variant: 3, avoid: [seen[0]] });
    expect(ai.source).toBe('heuristic');
    expect(ai.message).not.toBe(seen[0]);
  });
});

describe('heuristic candidates', () => {
  const snapshot = {
    scope: 'workingTree' as const,
    branchName: 'main',
    recentMessages: [],
    files: [
      { path: 'client/config.ini', status: 'modified' as const, additions: 2, deletions: 2 },
      { path: 'Docs/Task/TEST/HUONG_DAN_TEST.md', status: 'modified' as const, additions: 48, deletions: 6 },
      { path: 'Docs/Task/KE_HOACH.md', status: 'modified' as const, additions: 21, deletions: 4 },
      { path: 'Docs/Task/Product Development.csv', status: 'modified' as const, additions: 3, deletions: 3 },
      { path: 'CLAUDE.md', status: 'modified' as const, additions: 14, deletions: 0 },
      { path: 'Makefile', status: 'modified' as const, additions: 1, deletions: 1 },
    ],
    patch: '+++ b/Docs/Task/KE_HOACH.md\n+error handling and retry\n',
  };

  it('names the areas instead of "update N files" and keeps docs-only changes out of fix', () => {
    const subject = buildHeuristicCommitMessage(snapshot).split('\n')[0];
    expect(subject).toBe('docs: update Docs/Task, CLAUDE.md, client and 1 more');
  });

  it('offers several distinct messages and cycles once all were used', () => {
    const all = buildHeuristicCandidates(snapshot);
    expect(all.length).toBeGreaterThanOrEqual(3);
    expect(new Set(all).size).toBe(all.length);
    expect(pickHeuristicCommitMessage(snapshot, 1, [all[0]])).toBe(all[1]);
    expect(pickHeuristicCommitMessage(snapshot, all.length, all)).toBe(all[0]);
  });
});
