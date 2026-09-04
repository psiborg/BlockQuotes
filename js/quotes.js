/**
 * The site's configured BlockQuotes instance.
 *
 * Every page imports from here rather than calling `BlockQuotes.load()` itself,
 * so the data folder and the house defaults are decided in exactly one place.
 * This module is app code: it names the folder, the files and the look. The
 * library in libs/blockquotes/ stays unaware of all of it.
 *
 * Loading happens once, at import. Top-level `await` means anything importing
 * this module receives an instance that is already populated — no promise to
 * unwrap, no "is it ready yet" check:
 *
 *   // from a page at the site root:
 *   import quotes, { ticker, welcome } from './js/quotes.js';
 *   ticker();
 */

import { BlockQuotes } from '../libs/blockquotes/blockquotes.js';

/**
 * `dataPath` resolves against the page, not against this module, so every page
 * at the site root sees the same folder.
 */
export const quotes = await BlockQuotes.load({
  dataPath: 'data',
  files: ['inspirational.md', 'misc.md', 'tech.md']
});

/** House defaults for the ticker. Any call can override them. */
const TICKER_DEFAULTS = {
  position: 'bottom',
  speed: 55,
  dismissible: true
};

/** House defaults for the welcome dialog. */
const DIALOG_DEFAULTS = {
  title: 'Welcome',
  intro: 'A thought to start with.',
  frequency: 'daily',
  rememberChoice: true
};

/**
 * Mount the ticker with the site's defaults.
 * @param {object} [options] Anything from `instance.ticker()`.
 */
export function ticker(options = {}) {
  return quotes.ticker({ ...TICKER_DEFAULTS, ...options });
}

/**
 * Mount the welcome dialog with the site's defaults. At `frequency: 'daily'`
 * it opens itself once a day; call `.open()` on the result to force it.
 * @param {object} [options] Anything from `instance.dialog()`.
 */
export function welcome(options = {}) {
  return quotes.dialog({ ...DIALOG_DEFAULTS, ...options });
}

export default quotes;
