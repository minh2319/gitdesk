import { describe, expect, it } from 'vitest';
import { highlightLines } from '../src/webview/lib/highlightLines';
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
    ['main.go', 'go'],
    ['Main.java', 'java'],
    ['a.h', 'cpp'],
    ['Program.cs', 'csharp'],
    ['A.kt', 'kotlin'],
    ['Gemfile', 'ruby'],
    ['install.sh', 'shell'],
    ['Cargo.lock', 'toml'],
    ['.env', 'properties'],
    ['App.csproj', 'xml'],
  ])('colours %s as %s', async (path, name) => {
    expect((await loadLanguage(path))?.language.name).toBe(name);
  });

  it.each([
    ['a.go', 'func main() { return "x" }', 'func'],
    ['A.java', 'public class A { int n = 1; }', 'public'],
    ['a.cpp', 'class A { int n = 1; };', 'class'],
    ['A.cs', 'public record A(string Name);', 'public'],
    ['a.kt', 'fun main() { val x = 1 }', 'fun'],
    ['a.scala', 'object A { def x = 1 }', 'object'],
    ['a.dart', 'class A { final x = 1; }', 'class'],
    ['a.swift', 'func a() { let x = 1 }', 'func'],
    ['a.rb', 'def a; return 1; end', 'def'],
    ['a.gradle', 'def x = 1', 'def'],
    ['a.sh', 'if true; then echo hi; fi', 'if'],
    ['a.ps1', 'function A { return 1 }', 'function'],
    ['deploy/Dockerfile', 'FROM node:22', 'FROM'],
    ['api.dockerfile', 'FROM node:22', 'FROM'],
    ['a.lua', 'local x = 1', 'local'],
    ['a.pl', 'return 1;', 'return'],
    ['a.r', 'if (TRUE) 1', 'if'],
    ['a.proto', 'message A { string b = 1; }', 'message'],
    ['a.toml', '# note', '# note'],
    ['a.ini', '# note', '# note'],
  ])('gives colours to the lines of %s', async (path, line, first) => {
    const lines = highlightLines(`${line}\n${line}`, await loadLanguage(path));
    expect(lines).toHaveLength(2);
    for (const tokens of lines!) {
      expect(tokens[0]).toMatchObject({ from: 0, to: first.length });
      expect(tokens[0].style.color).toMatch(/--jb-syn-/);
    }
  });

  it('knows without loading that a file has no language', async () => {
    for (const path of ['Makefile', 'a.unknown', 'folder.ts/file', 'a.constructor']) {
      expect(loadedLanguage(path)).toBeNull();
      expect(await loadLanguage(path)).toBeNull();
    }
  });
});
