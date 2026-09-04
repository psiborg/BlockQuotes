/**
 * BlockQuotes — scrolling ticker.
 *
 * Quotes stream across a fixed bar pinned to the top or bottom of the page.
 * Scrolling is driven by requestAnimationFrame at a constant pixels-per-second
 * speed, so a long quote takes longer to pass but never moves faster than a
 * short one. Items are appended as space opens up at the trailing edge and
 * dropped once they leave the viewport, which keeps the DOM to a handful of
 * nodes no matter how long the bar runs.
 *
 * When the visitor prefers reduced motion the bar switches to `fade` mode: the
 * quote sits still and cross-fades to the next one on an interval.
 *
 * @module ticker
 */

import { Emitter, el, prefersReducedMotion } from './util.js';

const DEFAULTS = {
  position: 'bottom',      // 'top' | 'bottom'
  direction: 'left',       // 'left' | 'right'
  mode: 'auto',            // 'auto' | 'scroll' | 'fade'
  speed: 60,               // pixels per second
  interval: 8000,          // fade mode dwell time, ms
  gap: 64,                 // px between quotes
  pauseOnHover: true,
  pauseWhenHidden: true,
  controls: true,
  dismissible: false,
  showSource: true,
  showAttribution: true,
  offsetBody: true,        // reserve page space so the bar covers nothing
  label: 'Quotes',
  container: null,         // mount somewhere other than <body>
  filter: null
};

export class Ticker extends Emitter {
  #store;
  #options;
  #root;
  #viewport;
  #track;
  #toggle;
  #frame = 0;
  #lastTime = 0;
  #offset = 0;
  #gap = 0;
  #paused = false;
  #hovering = false;
  #destroyed = false;
  #fadeTimer = 0;
  #observers = [];

  /**
   * @param {import('./store.js').QuoteStore} store
   * @param {Partial<typeof DEFAULTS>} [options]
   */
  constructor(store, options = {}) {
    super();
    this.#store = store;
    this.#options = { ...DEFAULTS, ...options };
    this.#build();
  }

  /** The ticker's root element. */
  get element() {
    return this.#root;
  }

  get paused() {
    return this.#paused;
  }

  get mode() {
    return this.#options.mode === 'auto'
      ? prefersReducedMotion()
        ? 'fade'
        : 'scroll'
      : this.#options.mode;
  }

  #build() {
    const { position, direction, controls, dismissible, label } = this.#options;
    const mode = this.mode;

    this.#track = el('div', { class: 'bq-ticker__track' });
    this.#viewport = el('div', { class: 'bq-ticker__viewport' }, [this.#track]);

    const buttons = [];
    if (controls && mode === 'scroll') {
      this.#toggle = el('button', {
        type: 'button',
        class: 'bq-ticker__button bq-ticker__button--toggle',
        'aria-label': 'Pause the quote ticker',
        onclick: () => this.toggle()
      }, [el('span', { class: 'bq-ticker__icon', 'aria-hidden': 'true', text: '❙❙' })]);
      buttons.push(this.#toggle);
    }
    if (controls && mode === 'fade') {
      buttons.push(
        el('button', {
          type: 'button',
          class: 'bq-ticker__button',
          'aria-label': 'Show another quote',
          onclick: () => this.next()
        }, [el('span', { class: 'bq-ticker__icon', 'aria-hidden': 'true', text: '⟳' })])
      );
    }
    if (dismissible) {
      buttons.push(
        el('button', {
          type: 'button',
          class: 'bq-ticker__button bq-ticker__button--close',
          'aria-label': 'Hide the quote ticker',
          onclick: () => {
            this.emit('dismiss', this);
            this.destroy();
          }
        }, [el('span', { class: 'bq-ticker__icon', 'aria-hidden': 'true', text: '✕' })])
      );
    }

    this.#root = el(
      'div',
      {
        class: `bq bq-ticker bq-ticker--${position} bq-ticker--${direction} bq-ticker--${mode}`,
        role: 'region',
        'aria-label': label,
        dataset: { bqPosition: position }
      },
      [this.#viewport, buttons.length ? el('div', { class: 'bq-ticker__controls' }, buttons) : null]
    );

    const host = resolveContainer(this.#options.container);
    host.append(this.#root);

    if (this.#options.pauseOnHover) {
      this.#root.addEventListener('pointerenter', () => {
        this.#hovering = true;
        this.#syncRunning();
      });
      this.#root.addEventListener('pointerleave', () => {
        this.#hovering = false;
        this.#syncRunning();
      });
      this.#root.addEventListener('focusin', () => {
        this.#hovering = true;
        this.#syncRunning();
      });
      this.#root.addEventListener('focusout', () => {
        this.#hovering = false;
        this.#syncRunning();
      });
    }

    if (this.#options.pauseWhenHidden) {
      const onVisibility = () => this.#syncRunning();
      document.addEventListener('visibilitychange', onVisibility);
      this.#observers.push(() => document.removeEventListener('visibilitychange', onVisibility));
    }

    if (this.#options.offsetBody && !this.#options.container) this.#reserveSpace();

    if (mode === 'scroll') this.#startScrolling();
    else this.#startFading();
  }

  #reserveSpace() {
    const apply = () => {
      const height = this.#root.offsetHeight;
      document.documentElement.style.setProperty(
        `--bq-ticker-space-${this.#options.position}`,
        `${height}px`
      );
      document.documentElement.classList.add(`bq-has-ticker-${this.#options.position}`);
    };
    apply();
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(apply);
      observer.observe(this.#root);
      this.#observers.push(() => observer.disconnect());
    }
  }

  #releaseSpace() {
    document.documentElement.classList.remove(`bq-has-ticker-${this.#options.position}`);
    document.documentElement.style.removeProperty(`--bq-ticker-space-${this.#options.position}`);
  }

  // ---------------------------------------------------------------- scrolling

  #startScrolling() {
    this.#gap = this.#options.gap;
    this.#track.style.setProperty('--bq-ticker-gap', `${this.#gap}px`);
    this.#offset = this.#viewportWidth();
    this.#fill();
    this.#render();

    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(() => this.#fill());
      observer.observe(this.#viewport);
      this.#observers.push(() => observer.disconnect());
    }
    this.#syncRunning();
  }

  #viewportWidth() {
    return this.#viewport.clientWidth || window.innerWidth || 0;
  }

  /** Keep roughly one screen of quotes queued past the trailing edge. */
  #fill() {
    const width = this.#viewportWidth();
    let guard = 0;
    while (this.#offset + this.#track.scrollWidth < width * 2 && guard < 24) {
      const quote = this.#store.next(this.#options.filter);
      if (!quote) break;
      this.#track.append(this.#createItem(quote));
      this.emit('quote', quote);
      guard += 1;
    }
  }

  #render() {
    const sign = this.#options.direction === 'left' ? 1 : -1;
    this.#track.style.transform = `translate3d(${sign * this.#offset}px, 0, 0)`;
  }

  #tick = (time) => {
    if (this.#destroyed) return;
    const delta = this.#lastTime ? Math.min((time - this.#lastTime) / 1000, 0.1) : 0;
    this.#lastTime = time;
    this.#offset -= this.#options.speed * delta;

    let first = this.#track.firstElementChild;
    while (first && this.#offset + first.offsetWidth + this.#gap <= 0) {
      this.#offset += first.offsetWidth + this.#gap;
      first.remove();
      this.emit('exit', first);
      first = this.#track.firstElementChild;
    }

    this.#fill();
    this.#render();
    this.#frame = requestAnimationFrame(this.#tick);
  };

  #syncRunning() {
    const shouldRun =
      this.mode === 'scroll' &&
      !this.#destroyed &&
      !this.#paused &&
      !(this.#options.pauseOnHover && this.#hovering) &&
      !(this.#options.pauseWhenHidden && document.hidden);

    if (shouldRun && !this.#frame) {
      this.#lastTime = 0;
      this.#frame = requestAnimationFrame(this.#tick);
    } else if (!shouldRun && this.#frame) {
      cancelAnimationFrame(this.#frame);
      this.#frame = 0;
    }
    this.#root.classList.toggle('is-paused', !shouldRun);
  }

  // ------------------------------------------------------------------- fading

  #startFading() {
    this.next();
    if (this.#options.interval > 0) {
      this.#fadeTimer = window.setInterval(() => {
        if (this.#paused || (this.#options.pauseWhenHidden && document.hidden)) return;
        this.next();
      }, this.#options.interval);
    }
  }

  // -------------------------------------------------------------------- items

  #createItem(quote) {
    const parts = [el('span', { class: 'bq-ticker__quote', html: quote.html })];

    if (this.#options.showAttribution && quote.attribution) {
      parts.push(
        el('span', { class: 'bq-ticker__attribution', text: `— ${quote.attribution}` })
      );
    }
    if (this.#options.showSource) {
      parts.push(el('span', { class: 'bq-ticker__source', text: quote.sourceLabel }));
    }
    parts.push(el('span', { class: 'bq-ticker__mark', 'aria-hidden': 'true', text: '◆' }));

    return el(
      'div',
      {
        class: 'bq-ticker__item',
        dataset: { bqId: quote.id },
        title: quote.text || null
      },
      parts
    );
  }

  // ----------------------------------------------------------------- controls

  /** Show another quote immediately. In fade mode this swaps the visible one. */
  next() {
    const quote = this.#store.next(this.#options.filter);
    if (!quote) return null;

    if (this.mode === 'fade') {
      const item = this.#createItem(quote);
      item.classList.add('bq-ticker__item--fade');
      this.#track.replaceChildren(item);
    } else {
      this.#track.append(this.#createItem(quote));
    }
    this.emit('quote', quote);
    return quote;
  }

  pause() {
    this.#paused = true;
    this.#updateToggle();
    this.#syncRunning();
    return this;
  }

  resume() {
    this.#paused = false;
    this.#updateToggle();
    this.#syncRunning();
    return this;
  }

  toggle() {
    return this.#paused ? this.resume() : this.pause();
  }

  #updateToggle() {
    if (!this.#toggle) return;
    const icon = this.#toggle.querySelector('.bq-ticker__icon');
    if (icon) icon.textContent = this.#paused ? '▶' : '❙❙';
    this.#toggle.setAttribute(
      'aria-label',
      this.#paused ? 'Resume the quote ticker' : 'Pause the quote ticker'
    );
  }

  /** Change speed, filter, gap and so on without rebuilding the bar. */
  update(options = {}) {
    Object.assign(this.#options, options);
    if ('gap' in options) {
      this.#gap = options.gap;
      this.#track.style.setProperty('--bq-ticker-gap', `${this.#gap}px`);
    }
    if ('filter' in options && this.mode === 'fade') this.next();
    return this;
  }

  destroy() {
    if (this.#destroyed) return;
    this.#destroyed = true;
    if (this.#frame) cancelAnimationFrame(this.#frame);
    if (this.#fadeTimer) clearInterval(this.#fadeTimer);
    for (const dispose of this.#observers) dispose();
    this.#observers = [];
    if (this.#options.offsetBody && !this.#options.container) this.#releaseSpace();
    this.#root.remove();
    this.emit('destroy', this);
    this.removeAllListeners();
  }
}

function resolveContainer(container) {
  if (!container) return document.body;
  if (typeof container === 'string') {
    const found = document.querySelector(container);
    if (!found) throw new Error(`[BlockQuotes] No element matches "${container}".`);
    return found;
  }
  return container;
}
