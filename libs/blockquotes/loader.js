/**
 * BlockQuotes — source loading.
 *
 * The browser can't list a directory, so the data folder is described one of
 * three ways: an explicit `files` array (the default names are used when it is
 * omitted), a JSON `manifest` the folder ships alongside the Markdown, or raw
 * `markdown` strings passed straight in.
 *
 * @module loader
 */

import { parseDocument } from './parser.js';

export const DEFAULT_FILES = ['inspirational.md', 'misc.md', 'tech.md'];

/**
 * @param {object} options
 * @param {string} [options.dataPath='data']      Folder holding the Markdown.
 * @param {string[]} [options.files]              File names inside `dataPath`.
 * @param {string} [options.manifest]             URL of a JSON list of file names.
 * @param {Array<{source: string, text: string, label?: string}>} [options.markdown]
 *        Inline documents, used instead of (or alongside) fetching.
 * @param {RequestInit} [options.fetchOptions]
 * @param {(error: Error) => void} [options.onError]
 * @returns {Promise<{quotes: import('./parser.js').Quote[], sources: object[], errors: Error[]}>}
 */
export async function loadQuotes(options = {}) {
  const {
    dataPath = 'data',
    manifest,
    markdown = [],
    fetchOptions,
    onError
  } = options;

  const errors = [];
  const documents = [];

  for (const doc of markdown) {
    documents.push({
      source: doc.source ?? 'inline',
      label: doc.label,
      text: doc.text ?? ''
    });
  }

  let files = options.files;
  if (!files && manifest) {
    try {
      files = await fetchManifest(manifest, fetchOptions);
    } catch (error) {
      errors.push(error);
      onError?.(error);
    }
  }
  if (!files && !markdown.length) files = DEFAULT_FILES;

  const base = normaliseBase(dataPath);
  const requests = (files ?? []).map(async (file) => {
    const url = isAbsolute(file) ? file : base + file;
    const response = await fetch(url, { credentials: 'same-origin', ...fetchOptions });
    if (!response.ok) {
      throw new Error(`[BlockQuotes] ${response.status} ${response.statusText} for ${url}`);
    }
    return { source: stem(file), text: await response.text() };
  });

  for (const result of await Promise.allSettled(requests)) {
    if (result.status === 'fulfilled') {
      documents.push(result.value);
    } else {
      const error =
        result.reason instanceof Error ? result.reason : new Error(String(result.reason));
      errors.push(error);
      onError?.(error);
    }
  }

  const sources = [];
  const quotes = [];
  for (const doc of documents) {
    const parsed = parseDocument(doc.text, { source: doc.source, label: doc.label });
    sources.push({
      name: parsed.source,
      label: parsed.label,
      meta: parsed.meta,
      count: parsed.quotes.length
    });
    quotes.push(...parsed.quotes);
  }

  if (!quotes.length && errors.length) {
    const detail = errors.map((error) => error.message).join('; ');
    throw new Error(
      `[BlockQuotes] No quotes could be loaded. ${detail}. ` +
        'Markdown files are read with fetch(), so serve the page over http:// ' +
        'rather than opening it from the file system.'
    );
  }

  return { quotes, sources, errors };
}

async function fetchManifest(url, fetchOptions) {
  const response = await fetch(url, { credentials: 'same-origin', ...fetchOptions });
  if (!response.ok) {
    throw new Error(`[BlockQuotes] ${response.status} ${response.statusText} for ${url}`);
  }
  const data = await response.json();
  const list = Array.isArray(data) ? data : data.files;
  if (!Array.isArray(list)) {
    throw new Error(`[BlockQuotes] Manifest at ${url} must be an array or {"files": [...]}.`);
  }
  return list.map((entry) => (typeof entry === 'string' ? entry : entry.file));
}

function normaliseBase(path) {
  if (!path) return '';
  return path.endsWith('/') ? path : `${path}/`;
}

function isAbsolute(file) {
  return /^([a-z]+:)?\/\//i.test(file) || file.startsWith('/');
}

function stem(file) {
  const name = file.split(/[\\/]/).pop() ?? file;
  return name.replace(/\.[^.]+$/, '');
}
