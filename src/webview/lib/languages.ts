import { LanguageSupport, StreamLanguage, type StreamParser } from '@codemirror/language';
import { useEffect, useState } from 'react';

/** A language that CodeMirror 6 only has from its predecessor: colours line by line, no syntax tree */
const legacy = (parser: StreamParser<unknown>) => new LanguageSupport(StreamLanguage.define(parser));

/** Each language is a file of its own, read the first time a diff needs it */
const LOADERS = {
  ts: async () => (await import('@codemirror/lang-javascript')).javascript({ typescript: true }),
  tsx: async () =>
    (await import('@codemirror/lang-javascript')).javascript({ typescript: true, jsx: true }),
  jsx: async () => (await import('@codemirror/lang-javascript')).javascript({ jsx: true }),
  js: async () => (await import('@codemirror/lang-javascript')).javascript(),
  php: async () => (await import('@codemirror/lang-php')).php(),
  html: async () => (await import('@codemirror/lang-html')).html(),
  css: async () => (await import('@codemirror/lang-css')).css(),
  json: async () => (await import('@codemirror/lang-json')).json(),
  markdown: async () => (await import('@codemirror/lang-markdown')).markdown(),
  python: async () => (await import('@codemirror/lang-python')).python(),
  rust: async () => (await import('@codemirror/lang-rust')).rust(),
  sql: async () => (await import('@codemirror/lang-sql')).sql(),
  xml: async () => (await import('@codemirror/lang-xml')).xml(),
  yaml: async () => (await import('@codemirror/lang-yaml')).yaml(),
  go: async () => (await import('@codemirror/lang-go')).go(),
  java: async () => (await import('@codemirror/lang-java')).java(),
  cpp: async () => (await import('@codemirror/lang-cpp')).cpp(),
  csharp: async () => legacy((await import('@codemirror/legacy-modes/mode/clike')).csharp),
  kotlin: async () => legacy((await import('@codemirror/legacy-modes/mode/clike')).kotlin),
  scala: async () => legacy((await import('@codemirror/legacy-modes/mode/clike')).scala),
  dart: async () => legacy((await import('@codemirror/legacy-modes/mode/clike')).dart),
  swift: async () => legacy((await import('@codemirror/legacy-modes/mode/swift')).swift),
  ruby: async () => legacy((await import('@codemirror/legacy-modes/mode/ruby')).ruby),
  groovy: async () => legacy((await import('@codemirror/legacy-modes/mode/groovy')).groovy),
  shell: async () => legacy((await import('@codemirror/legacy-modes/mode/shell')).shell),
  powershell: async () => legacy((await import('@codemirror/legacy-modes/mode/powershell')).powerShell),
  dockerfile: async () => legacy((await import('@codemirror/legacy-modes/mode/dockerfile')).dockerFile),
  lua: async () => legacy((await import('@codemirror/legacy-modes/mode/lua')).lua),
  perl: async () => legacy((await import('@codemirror/legacy-modes/mode/perl')).perl),
  r: async () => legacy((await import('@codemirror/legacy-modes/mode/r')).r),
  protobuf: async () => legacy((await import('@codemirror/legacy-modes/mode/protobuf')).protobuf),
  toml: async () => legacy((await import('@codemirror/legacy-modes/mode/toml')).toml),
  properties: async () => legacy((await import('@codemirror/legacy-modes/mode/properties')).properties),
} satisfies Record<string, () => Promise<LanguageSupport>>;

type LanguageId = keyof typeof LOADERS;

const LANGUAGE_BY_EXTENSION: Record<string, LanguageId> = {
  ts: 'ts',
  tsx: 'tsx',
  jsx: 'jsx',
  js: 'js',
  mjs: 'js',
  cjs: 'js',
  php: 'php',
  phtml: 'php',
  html: 'html',
  htm: 'html',
  vue: 'html',
  svelte: 'html',
  css: 'css',
  scss: 'css',
  less: 'css',
  json: 'json',
  jsonc: 'json',
  md: 'markdown',
  mdx: 'markdown',
  py: 'python',
  rs: 'rust',
  sql: 'sql',
  xml: 'xml',
  svg: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
  mts: 'ts',
  cts: 'ts',
  go: 'go',
  java: 'java',
  c: 'cpp',
  h: 'cpp',
  cc: 'cpp',
  cpp: 'cpp',
  cxx: 'cpp',
  hh: 'cpp',
  hpp: 'cpp',
  ino: 'cpp',
  cs: 'csharp',
  kt: 'kotlin',
  kts: 'kotlin',
  scala: 'scala',
  dart: 'dart',
  swift: 'swift',
  rb: 'ruby',
  rake: 'ruby',
  gemspec: 'ruby',
  groovy: 'groovy',
  gradle: 'groovy',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ps1: 'powershell',
  psm1: 'powershell',
  psd1: 'powershell',
  dockerfile: 'dockerfile',
  lua: 'lua',
  pl: 'perl',
  pm: 'perl',
  r: 'r',
  proto: 'protobuf',
  toml: 'toml',
  ini: 'properties',
  properties: 'properties',
  env: 'properties',
  editorconfig: 'properties',
  csproj: 'xml',
  props: 'xml',
  targets: 'xml',
  xaml: 'xml',
  plist: 'xml',
};

const LANGUAGE_BY_NAME: Record<string, LanguageId> = {
  dockerfile: 'dockerfile',
  containerfile: 'dockerfile',
  gemfile: 'ruby',
  rakefile: 'ruby',
  jenkinsfile: 'groovy',
  'cargo.lock': 'toml',
  'poetry.lock': 'toml',
  'composer.lock': 'json',
  '.gitconfig': 'properties',
  '.npmrc': 'properties',
  '.bashrc': 'shell',
  '.zshrc': 'shell',
  '.babelrc': 'json',
  '.eslintrc': 'json',
  '.prettierrc': 'json',
};

const loaded = new Map<LanguageId, LanguageSupport>();
const loading = new Map<LanguageId, Promise<LanguageSupport | null>>();

function languageIdForPath(filePath: string): LanguageId | null {
  const name = filePath.toLowerCase().split(/[\\/]/).pop() ?? '';
  if (Object.hasOwn(LANGUAGE_BY_NAME, name)) {
    return LANGUAGE_BY_NAME[name];
  }
  const extension = /\.([^.]+)$/.exec(name)?.[1] ?? '';
  return Object.hasOwn(LANGUAGE_BY_EXTENSION, extension) ? LANGUAGE_BY_EXTENSION[extension] : null;
}

/** The language when it is already here, null when there is none, undefined when it has to load */
export function loadedLanguage(filePath: string): LanguageSupport | null | undefined {
  const id = languageIdForPath(filePath);
  return id ? loaded.get(id) : null;
}

/** Null when the file has no known language, or when it cannot be read: a diff works without colours */
export async function loadLanguage(filePath: string): Promise<LanguageSupport | null> {
  const id = languageIdForPath(filePath);
  if (!id) {
    return null;
  }
  let pending = loading.get(id);
  if (!pending) {
    pending = LOADERS[id]().then(
      (support) => {
        loaded.set(id, support);
        return support;
      },
      () => {
        loading.delete(id);
        return null;
      },
    );
    loading.set(id, pending);
  }
  return pending;
}

/** The language of a file, or null until it has loaded */
export function useLanguage(filePath: string): LanguageSupport | null {
  const [, setLoadedPath] = useState('');
  const language = loadedLanguage(filePath);
  useEffect(() => {
    if (language !== undefined) {
      return;
    }
    let isCurrent = true;
    void loadLanguage(filePath).then(() => isCurrent && setLoadedPath(filePath));
    return () => {
      isCurrent = false;
    };
  }, [filePath, language]);
  return language ?? null;
}
