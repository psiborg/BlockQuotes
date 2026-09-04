/**
 * BlockQuotes — quote selection.
 *
 * Random picks come from a shuffle bag rather than `Math.random()` on every
 * call, so a visitor sees every quote once before any of them repeats.
 *
 * @module store
 */

import { mulberry32, shuffle } from './util.js';

export class QuoteStore {
  #quotes;
  #random;
  #bags = new Map();
  #lastId = null;

  /**
   * @param {import('./parser.js').Quote[]} quotes
   * @param {{seed?: number}} [options]
   */
  constructor(quotes = [], options = {}) {
    this.#quotes = quotes;
    this.#random = typeof options.seed === 'number' ? mulberry32(options.seed) : Math.random;
  }

  get size() {
    return this.#quotes.length;
  }

  /** Every quote, in file order. */
  all() {
    return this.#quotes.slice();
  }

  /** Distinct source names, in the order they were loaded. */
  sources() {
    return [...new Set(this.#quotes.map((quote) => quote.source))];
  }

  /**
   * @param {object|Function} [filter]
   * @param {string|string[]} [filter.source]
   * @param {string|string[]} [filter.section]
   * @param {string|string[]} [filter.tag]
   * @param {'text'|'list'} [filter.type]
   * @param {number} [filter.maxLength] Plain-text character ceiling.
   * @returns {import('./parser.js').Quote[]}
   */
  filter(filter) {
    if (!filter) return this.all();
    if (typeof filter === 'function') return this.#quotes.filter(filter);

    const wanted = (value) => (value === undefined ? null : new Set([].concat(value)));
    const sources = wanted(filter.source);
    const sections = wanted(filter.section);
    const tags = wanted(filter.tag);

    return this.#quotes.filter((quote) => {
      if (sources && !sources.has(quote.source)) return false;
      if (sections && !sections.has(quote.section)) return false;
      if (tags && !quote.tags.some((tag) => tags.has(tag))) return false;
      if (filter.type && quote.type !== filter.type) return false;
      if (filter.maxLength && quote.text.length > filter.maxLength) return false;
      return true;
    });
  }

  /** @param {string} id */
  byId(id) {
    return this.#quotes.find((quote) => quote.id === id) ?? null;
  }

  /**
   * Draw the next quote for a filter, refilling and reshuffling when the bag
   * runs dry. Each distinct filter keeps its own bag.
   *
   * @param {object|Function} [filter]
   * @returns {?import('./parser.js').Quote}
   */
  next(filter) {
    const key = bagKey(filter);
    let bag = this.#bags.get(key);
    if (!bag || !bag.length) {
      const pool = this.filter(filter);
      if (!pool.length) return null;
      bag = shuffle(pool, this.#random);
      // Avoid an immediate repeat across the bag boundary.
      if (bag.length > 1 && this.#bags.has(key) && bag[bag.length - 1]?.id === this.#lastId) {
        bag.push(bag.shift());
      }
      this.#bags.set(key, bag);
    }
    const quote = bag.pop();
    this.#lastId = quote?.id ?? null;
    return quote ?? null;
  }

  /** Discard the drawn history so the next call starts a fresh cycle. */
  reset() {
    this.#bags.clear();
    this.#lastId = null;
    return this;
  }
}

function bagKey(filter) {
  if (!filter) return '*';
  if (typeof filter === 'function') return `fn:${filter.name || filter.toString().length}`;
  return JSON.stringify(
    Object.keys(filter)
      .sort()
      .map((key) => [key, filter[key]])
  );
}
