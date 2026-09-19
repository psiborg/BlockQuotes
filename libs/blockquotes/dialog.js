/**
 * BlockQuotes — welcome dialog.
 *
 * Built on the native `<dialog>` element, so focus trapping, the backdrop and
 * Escape-to-close come from the platform rather than from us. `frequency`
 * decides how often a returning visitor sees it; the record is kept in web
 * storage under a key the developer can name.
 *
 * Two ways to move between quotes. `refresh()` draws at random from the shuffle
 * bag, the way opening the dialog does. `next()` and `previous()` walk the
 * filtered quotes in file order, wrapping at the ends. The two share a cursor:
 * a random draw moves the cursor to wherever that quote sits in the running
 * order, so stepping afterwards carries on from there rather than jumping back
 * to the start.
 *
 * @module dialog
 */

import { Emitter, el } from './util.js';

const DEFAULTS = {
  title: 'Welcome',
  intro: '',
  prevLabel: 'Previous',
  refreshLabel: 'Refresh',
  nextLabel: 'Next',
  closeLabel: 'Close',
  showNavigation: true,    // Previous / Next, walking the pool in file order
  showRefresh: true,       // the random draw
  showPosition: true,      // "4 / 29" in the header
  showSource: true,
  showAttribution: true,
  modal: true,
  openOnCreate: true,
  frequency: 'always',     // 'always' | 'session' | 'daily' | 'once'
  storageKey: 'blockquotes:dialog',
  rememberChoice: false,   // adds a "Don't show this again" checkbox
  rememberLabel: "Don't show this again",
  closeOnBackdrop: true,
  container: null,
  filter: null,
  actions: []              // extra buttons, inserted before Close
};

export class QuoteDialog extends Emitter {
  #store;
  #options;
  #dialog;
  #body;
  #meta;
  #remember;
  #position;
  #prevButton;
  #nextButton;
  #pool = [];
  #index = -1;
  #actionButtons = [];
  #current = null;
  #destroyed = false;
  #titleId = `bq-dialog-title-${(Math.random() * 1e9).toString(36)}`;

  /**
   * @param {import('./store.js').QuoteStore} store
   * @param {Partial<typeof DEFAULTS>} [options]
   */
  constructor(store, options = {}) {
    super();
    this.#store = store;
    this.#options = { ...DEFAULTS, ...options };
    this.#build();
    if (this.#options.openOnCreate && this.shouldOpen()) this.open();
  }

  get element() {
    return this.#dialog;
  }

  /** The quote currently on screen. */
  get quote() {
    return this.#current;
  }

  get isOpen() {
    return this.#dialog.open;
  }

  #build() {
    const o = this.#options;

    this.#body = el('blockquote', { class: 'bq-dialog__quote' });
    this.#meta = el('figcaption', { class: 'bq-dialog__meta' });

    const figure = el('figure', { class: 'bq-dialog__figure' }, [
      el('span', { class: 'bq-dialog__mark', 'aria-hidden': 'true', text: '\u201C' }),
      this.#body,
      this.#meta
    ]);

    // Order is fixed: Previous, Refresh, Next, Close.
    const actions = [];

    if (o.showNavigation) {
      this.#prevButton = navButton('prev', o.prevLabel, '\u2039', () => this.previous());
      actions.push(this.#prevButton);
    }

    if (o.showRefresh) {
      actions.push(
        el('button', {
          type: 'button',
          class: 'bq-button bq-button--ghost',
          text: o.refreshLabel,
          onclick: () => this.refresh()
        })
      );
    }

    if (o.showNavigation) {
      this.#nextButton = navButton('next', o.nextLabel, '\u203a', () => this.next());
      actions.push(this.#nextButton);
    }

    // Host-supplied buttons sit between the navigation and Close, so Close
    // stays the last thing in the row wherever they come from.
    for (const action of o.actions) {
      const button = el('button', {
        type: 'button',
        class: `bq-button ${action.className ?? 'bq-button--ghost'}`,
        text: action.label ?? 'Action',
        'aria-label': action.ariaLabel ?? null
      });
      button.addEventListener('click', () => action.onClick?.(this, button));
      this.#actionButtons.push(button);
      actions.push(button);
    }

    actions.push(
      el('button', {
        type: 'button',
        class: 'bq-button bq-button--primary',
        text: o.closeLabel,
        autofocus: true,
        onclick: () => this.close('button')
      })
    );

    let rememberRow = null;
    if (o.rememberChoice) {
      this.#remember = el('input', { type: 'checkbox', class: 'bq-dialog__checkbox' });
      rememberRow = el('label', { class: 'bq-dialog__remember' }, [
        this.#remember,
        el('span', { text: o.rememberLabel })
      ]);
    }

    this.#dialog = el(
      'dialog',
      { class: 'bq bq-dialog', 'aria-labelledby': this.#titleId },
      [
        el('div', { class: 'bq-dialog__panel' }, [
          el('header', { class: 'bq-dialog__header' }, [
            el('h2', { class: 'bq-dialog__title', id: this.#titleId, text: o.title }),
            o.showPosition
              ? (this.#position = el('span', {
                  class: 'bq-dialog__position',
                  'aria-live': 'polite'
                }))
              : null,
            el('button', {
              type: 'button',
              class: 'bq-dialog__dismiss',
              'aria-label': 'Close',
              text: '\u2715',
              onclick: () => this.close('dismiss')
            })
          ]),
          o.intro ? el('p', { class: 'bq-dialog__intro', text: o.intro }) : null,
          figure,
          el('footer', { class: 'bq-dialog__footer' }, [
            rememberRow,
            el('div', { class: 'bq-dialog__actions' }, actions)
          ])
        ])
      ]
    );

    this.#dialog.addEventListener('close', () => {
      if (this.#remember?.checked) writeStorage('once', this.#mutedKey, '1');
      this.emit('close', this.#current);
    });

    if (o.showNavigation) {
      this.#dialog.addEventListener('keydown', (event) => {
        // Leave arrows alone when the visitor is inside a form control.
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          this.previous();
        } else if (event.key === 'ArrowRight') {
          event.preventDefault();
          this.next();
        }
      });
    }

    if (o.closeOnBackdrop) {
      this.#dialog.addEventListener('click', (event) => {
        if (event.target === this.#dialog) this.close('backdrop');
      });
    }

    (o.container ? resolveContainer(o.container) : document.body).append(this.#dialog);
    this.#syncPool();
  }

  /** Whether the `frequency` rule allows the dialog to appear right now. */
  shouldOpen() {
    const { frequency, storageKey, rememberChoice } = this.#options;
    if (rememberChoice && readStorage('once', this.#mutedKey)) return false;
    if (frequency === 'always') return true;

    const stored = readStorage(frequency, storageKey);
    if (!stored) return true;
    if (frequency === 'once' || frequency === 'session') return false;
    if (frequency === 'daily') return stored !== today();
    return true;
  }

  get #mutedKey() {
    return `${this.#options.storageKey}:muted`;
  }

  #record(frequency = this.#options.frequency) {
    writeStorage(frequency, this.#options.storageKey, frequency === 'daily' ? today() : '1');
  }

  /** Show the dialog with a fresh quote. */
  open() {
    if (this.#destroyed || this.#dialog.open) return this;
    this.#syncPool();
    this.refresh();
    if (this.#options.modal && typeof this.#dialog.showModal === 'function') {
      this.#dialog.showModal();
    } else {
      this.#dialog.show();
    }
    this.#record();
    this.emit('open', this.#current);
    return this;
  }

  close(reason = 'api') {
    if (this.#dialog.open) this.#dialog.close(reason);
    return this;
  }

  /**
   * Draw a random quote, the way opening the dialog does. The cursor follows,
   * so `next()` afterwards continues from this quote rather than the start.
   * @returns {?import('./parser.js').Quote}
   */
  refresh() {
    if (!this.#pool.length) this.#syncPool();
    const quote = this.#store.next(this.#options.filter);
    if (!quote) return this.#showEmpty();
    this.#index = this.#pool.findIndex((candidate) => candidate.id === quote.id);
    return this.#show(quote);
  }

  /**
   * Step forward through the filtered quotes in file order, wrapping at the end.
   * @returns {?import('./parser.js').Quote}
   */
  next() {
    return this.#step(1);
  }

  /**
   * Step backward through the filtered quotes, wrapping at the start.
   * @returns {?import('./parser.js').Quote}
   */
  previous() {
    return this.#step(-1);
  }

  #step(delta) {
    if (!this.#pool.length) this.#syncPool();
    if (!this.#pool.length) return this.#showEmpty();
    this.#index = (this.#index + delta + this.#pool.length) % this.#pool.length;
    return this.#show(this.#pool[this.#index]);
  }

  #syncPool() {
    this.#pool = this.#store.filter(this.#options.filter);
    if (this.#current) {
      this.#index = this.#pool.findIndex((quote) => quote.id === this.#current.id);
    }
    const navigable = this.#pool.length > 1;
    for (const button of [this.#prevButton, this.#nextButton]) {
      if (button) button.disabled = !navigable;
    }
  }

  #showEmpty() {
    this.#body.innerHTML = '<p>No quotes are available.</p>';
    this.#meta.textContent = '';
    if (this.#position) this.#position.textContent = '';
    return null;
  }

  #show(quote) {
    this.#current = quote;
    this.#body.innerHTML = quote.html;
    this.#body.dataset.bqId = quote.id;
    this.#body.classList.toggle('bq-dialog__quote--list', quote.type === 'list');

    const meta = [];
    if (this.#options.showAttribution && quote.attribution) {
      meta.push(el('cite', { class: 'bq-dialog__author', text: quote.attribution }));
    }
    if (this.#options.showSource) {
      meta.push(
        el('span', { class: 'bq-dialog__source', text: quote.section ?? quote.sourceLabel })
      );
    }
    this.#meta.replaceChildren(...meta);

    if (this.#position) {
      this.#position.textContent =
        this.#index >= 0 && this.#pool.length ? `${this.#index + 1} / ${this.#pool.length}` : '';
    }

    // Restart the entry animation on every swap.
    this.#body.classList.remove('is-entering');
    void this.#body.offsetWidth;
    this.#body.classList.add('is-entering');

    this.emit('quote', quote);
    return quote;
  }

  update(options = {}) {
    Object.assign(this.#options, options);
    if ('filter' in options) {
      this.#index = -1;
      this.#syncPool();
    }
    return this;
  }

  /** The quotes the dialog will step through, in file order. */
  get pool() {
    return this.#pool.slice();
  }

  /** Zero-based position of the current quote in {@link QuoteDialog#pool}. */
  get index() {
    return this.#index;
  }

  /** The buttons created from the `actions` option, in the order given. */
  get actionButtons() {
    return this.#actionButtons.slice();
  }

  destroy() {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.close('destroy');
    this.#dialog.remove();
    this.emit('destroy', this);
    this.removeAllListeners();
  }
}

/** Prev/Next share a shape: an arrow that always shows, a label that can hide. */
function navButton(kind, label, glyph, onclick) {
  const parts = [el('span', { class: 'bq-button__glyph', 'aria-hidden': 'true', text: glyph })];
  const text = el('span', { class: 'bq-button__label', text: label });
  if (kind === 'prev') parts.push(text);
  else parts.unshift(text);
  return el(
    'button',
    { type: 'button', class: `bq-button bq-button--nav bq-button--${kind}`, 'aria-label': label, onclick },
    parts
  );
}

function resolveContainer(container) {
  if (typeof container === 'string') {
    const found = document.querySelector(container);
    if (!found) throw new Error(`[BlockQuotes] No element matches "${container}".`);
    return found;
  }
  return container;
}

function storageFor(frequency) {
  try {
    return frequency === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null; // Storage can be blocked entirely in private modes.
  }
}

function readStorage(frequency, key) {
  try {
    return storageFor(frequency)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(frequency, key, value) {
  if (frequency === 'always') return;
  try {
    storageFor(frequency)?.setItem(key, value);
  } catch {
    /* storage unavailable — the dialog simply shows again next time */
  }
}

function today() {
  return new Date().toISOString().slice(0, 10);
}
