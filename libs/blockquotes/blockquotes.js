/**
 * BlockQuotes — random quotes from a folder of Markdown files.
 *
 *   import { BlockQuotes } from './libs/blockquotes/blockquotes.js';
 *
 *   // One-liners: load the data folder and show something.
 *   await BlockQuotes.ticker({ position: 'bottom' });
 *   await BlockQuotes.dialog({ title: 'Welcome back' });
 *
 *   // Or keep the instance when you want both, or want to pick quotes yourself.
 *   const quotes = await BlockQuotes.load({ dataPath: 'data' });
 *   quotes.ticker({ position: 'top', filter: { source: 'tech' } });
 *   console.log(quotes.random().text);
 *
 * @module blockquotes
 * @version 1.1.0
 */

import { loadQuotes, DEFAULT_FILES } from './loader.js';
import { QuoteStore } from './store.js';
import { Ticker } from './ticker.js';
import { QuoteDialog } from './dialog.js';
import { Emitter } from './util.js';
import { parseDocument, parseAll, parseFrontMatter } from './parser.js';

const STYLE_ID = 'bq-stylesheet';

export class BlockQuotes extends Emitter {
  #store;
  #sources;
  #errors;
  #views = new Set();

  /**
   * Prefer {@link BlockQuotes.load}; the constructor takes already-parsed
   * quotes, which is handy in tests or when quotes come from your own API.
   *
   * @param {import('./parser.js').Quote[]} quotes
   * @param {{seed?: number, sources?: object[], errors?: Error[]}} [options]
   */
  constructor(quotes = [], options = {}) {
    super();
    this.#store = new QuoteStore(quotes, options);
    this.#sources = options.sources ?? [];
    this.#errors = options.errors ?? [];
  }

  /**
   * Fetch and parse the data folder.
   *
   * @param {object} [options]
   * @param {string} [options.dataPath='data']
   * @param {string[]} [options.files=['inspirational.md','misc.md','tech.md']]
   * @param {string} [options.manifest] JSON list of file names to load instead.
   * @param {Array<{source: string, text: string}>} [options.markdown] Inline documents.
   * @param {number} [options.seed] Fixes the shuffle order — useful for tests.
   * @param {boolean} [options.injectStyles=true] Add the stylesheet if it is missing.
   * @returns {Promise<BlockQuotes>}
   */
  static async load(options = {}) {
    if (options.injectStyles !== false) BlockQuotes.injectStyles();
    const { quotes, sources, errors } = await loadQuotes(options);
    return new BlockQuotes(quotes, { seed: options.seed, sources, errors });
  }

  /**
   * Load the data folder and show a ticker in one call.
   * @param {object} [options] Loader options plus {@link BlockQuotes#ticker} options.
   * @returns {Promise<Ticker>}
   */
  static async ticker(options = {}) {
    const instance = await BlockQuotes.load(options);
    return instance.ticker(options);
  }

  /**
   * Load the data folder and show the welcome dialog in one call.
   * @param {object} [options] Loader options plus {@link BlockQuotes#dialog} options.
   * @returns {Promise<QuoteDialog>}
   */
  static async dialog(options = {}) {
    const instance = await BlockQuotes.load(options);
    return instance.dialog(options);
  }

  /**
   * Add `blockquotes.css` to the page once. Skipped if a stylesheet with the
   * id `bq-stylesheet` is already present, so you can ship your own build.
   * @param {string} [href] Override the default location.
   */
  static injectStyles(href) {
    if (typeof document === 'undefined') return null;
    const existing = document.getElementById(STYLE_ID);
    if (existing) return existing;
    const link = document.createElement('link');
    link.id = STYLE_ID;
    link.rel = 'stylesheet';
    link.href = href ?? new URL('./blockquotes.css', import.meta.url).href;
    document.head.append(link);
    return link;
  }

  /** Quotes, in the order they were read. */
  get quotes() {
    return this.#store.all();
  }

  /** One entry per Markdown file: `{ name, label, meta, count }`. */
  get sources() {
    return this.#sources.slice();
  }

  /** Files that failed to load. Loading continues on partial failure. */
  get errors() {
    return this.#errors.slice();
  }

  get size() {
    return this.#store.size;
  }

  /** The underlying store, if you want direct access to filtering. */
  get store() {
    return this.#store;
  }

  /**
   * Draw a random quote, cycling through the whole set before repeating.
   * @param {object|Function} [filter] See {@link QuoteStore#filter}.
   * @returns {?import('./parser.js').Quote}
   */
  random(filter) {
    const quote = this.#store.next(filter);
    if (quote) this.emit('quote', quote);
    return quote;
  }

  /**
   * Every quote matching a filter.
   * @param {object|Function} [filter]
   */
  filter(filter) {
    return this.#store.filter(filter);
  }

  /**
   * Mount a scrolling ticker.
   *
   * @param {object} [options]
   * @param {'top'|'bottom'} [options.position='bottom']
   * @param {'left'|'right'} [options.direction='left']
   * @param {'auto'|'scroll'|'fade'} [options.mode='auto'] `auto` falls back to
   *        `fade` when the visitor prefers reduced motion.
   * @param {number} [options.speed=60] Pixels per second.
   * @param {number} [options.gap=64] Pixels between quotes.
   * @param {boolean} [options.pauseOnHover=true]
   * @param {boolean} [options.controls=true] Pause/resume button.
   * @param {boolean} [options.dismissible=false] Close button.
   * @param {boolean} [options.offsetBody=true] Reserve page space for the bar.
   * @param {object|Function} [options.filter]
   * @returns {Ticker}
   */
  ticker(options = {}) {
    return this.#track(new Ticker(this.#store, options));
  }

  /**
   * Mount the welcome dialog.
   *
   * @param {object} [options]
   * @param {string} [options.title='Welcome']
   * @param {string} [options.intro] Optional line above the quote.
   * @param {boolean} [options.showNext=true] Show the "Next quote" button.
   * @param {'always'|'session'|'daily'|'once'} [options.frequency='always']
   * @param {boolean} [options.rememberChoice=false] Adds an opt-out checkbox.
   * @param {boolean} [options.openOnCreate=true]
   * @param {object|Function} [options.filter]
   * @returns {QuoteDialog}
   */
  dialog(options = {}) {
    return this.#track(new QuoteDialog(this.#store, options));
  }

  #track(view) {
    this.#views.add(view);
    view.on('quote', (quote) => this.emit('quote', quote));
    view.on('destroy', () => this.#views.delete(view));
    return view;
  }

  /** Tear down every ticker and dialog this instance created. */
  destroy() {
    for (const view of [...this.#views]) view.destroy();
    this.#views.clear();
    this.removeAllListeners();
  }
}

export default BlockQuotes;
export {
  Ticker,
  QuoteDialog,
  QuoteStore,
  loadQuotes,
  parseDocument,
  parseAll,
  parseFrontMatter,
  DEFAULT_FILES
};
