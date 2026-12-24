import { describe, expect, it } from 'vitest';
import { loadedLanguage, loadLanguage } from '../src/webview/lib/languages';

describe('languages of the diff views', () => {
  it('loads a language once, and has it at hand from then on', async () => {
    expect(loadedLanguage('src/a.py')).toBeUndefined();
    const [first, second] = await Promise.all([loadLanguage('src/a.py'), loadLanguage('B.PY')]);
    expect(first?.language.name).toBe('python');
    expect(second).toBe(first);
    expect(loadedLanguage('c.py')).toBe(first);
  });

  it.each([
    ['a.ts', 'typescript'],
    ['a.tsx', 'typescript'],
    ['a.jsx', 'javascript'],
    ['a.mjs', 'javascript'],
    ['a.phtml', 'php'],
    ['a.vue', 'html'],
    ['a.scss', 'css'],
    ['a.jsonc', 'json'],
    ['README.md', 'markdown'],
    ['a.rs', 'rust'],
    ['a.sql', 'sql'],
    ['a.svg', 'xml'],
    ['.github/workflows/ci.yml', 'yaml'],
  ])('colours %s as %s', async (path, name) => {
    expect((await loadLanguage(path))?.language.name).toBe(name);
  });

  it('knows without loading that a file has no language', async () => {
    for (const path of ['Makefile', 'a.unknown', 'folder.ts/file', 'a.constructor']) {
      expect(loadedLanguage(path)).toBeNull();
      expect(await loadLanguage(path)).toBeNull();
    }
  });
});
