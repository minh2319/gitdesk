import type { LanguageSupport } from '@codemirror/language';
import { useEffect, useState } from 'react';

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
};

const loaded = new Map<LanguageId, LanguageSupport>();
const loading = new Map<LanguageId, Promise<LanguageSupport | null>>();

function languageIdForPath(filePath: string): LanguageId | null {
  const extension = /\.([^./\\]+)$/.exec(filePath.toLowerCase())?.[1] ?? '';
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
