/**
 * BlockQuotes — shared utilities.
 * @module util
 */

const HTML_ENTITIES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

/**
 * Escape a string for safe insertion into HTML.
 * @param {string} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ENTITIES[ch]);
}

const SAFE_URL = /^(https?:|mailto:|tel:|#|\/|\.)/i;

/**
 * Render the small subset of inline Markdown that makes sense inside a quote:
 * code spans, links, strong, emphasis. Input is escaped first, so any HTML in
 * the source Markdown is shown as text rather than executed.
 *
 * @param {string} raw
 * @returns {string} HTML
 */
export function inlineToHtml(raw) {
  const codeSpans = [];
  let out = escapeHtml(raw);

  // Pull code spans out first so their contents are never re-processed.
  out = out.replace(/`([^`]+)`/g, (_match, code) => {
    codeSpans.push(code);
    return `\u0000${codeSpans.length - 1}\u0000`;
  });

  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, text, href) => {
    const url = href.replace(/&amp;/g, '&');
    if (!SAFE_URL.test(url)) return match;
    return `<a href="${escapeHtml(url)}" rel="noopener noreferrer">${text}</a>`;
  });

  out = out
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[^\w_])_([^_\n]+)_(?!_)/g, '$1<em>$2</em>');

  out = out.replace(/\u0000(\d+)\u0000/g, (_m, i) => `<code>${codeSpans[Number(i)]}</code>`);
  return out;
}

/** Strip inline Markdown markers, leaving readable plain text. */
export function inlineToText(raw) {
  return String(raw)
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/(^|[^\w_])_([^_\n]+)_/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Turn a file stem such as `inspirational` into `Inspirational`. */
export function titleCase(value) {
  return String(value)
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Deterministic 32-bit PRNG. Used when a `seed` is supplied so demos and tests
 * can reproduce a sequence of quotes.
 * @param {number} seed
 * @returns {() => number}
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates, returning a new array. */
export function shuffle(items, random = Math.random) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Minimal event emitter shared by the store and the renderers. */
export class Emitter {
  #listeners = new Map();

  /**
   * @param {string} type
   * @param {(detail: any) => void} handler
   * @returns {() => void} unsubscribe
   */
  on(type, handler) {
    if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
    this.#listeners.get(type).add(handler);
    return () => this.off(type, handler);
  }

  off(type, handler) {
    this.#listeners.get(type)?.delete(handler);
    return this;
  }

  emit(type, detail) {
    for (const handler of this.#listeners.get(type) ?? []) {
      try {
        handler(detail);
      } catch (error) {
        console.error(`[BlockQuotes] listener for "${type}" threw`, error);
      }
    }
    return this;
  }

  removeAllListeners() {
    this.#listeners.clear();
    return this;
  }
}

/** True when the visitor has asked the operating system to reduce motion. */
export function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Small helper for building elements without a wall of `createElement`. */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined) continue;
    node.append(child);
  }
  return node;
}
