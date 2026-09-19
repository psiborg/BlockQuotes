/**
 * The Settings dialog and its hamburger trigger.
 *
 * App code, shared by index.html and demo.html. It builds its own markup, so a
 * page opts in with one import and one call rather than pasting the same thirty
 * lines of dialog into every document.
 *
 * The one setting so far is the Speechify API key, which the visitor pastes
 * once and which then lives in this browser's localStorage.
 *
 * @module settings
 */

import { clearApiKey, engine, getApiKey, hasStoredKey, saveApiKey } from './speech.js';

/** Remembers that we've offered the key prompt, so it only happens once. */
const PROMPTED_KEY = 'speechify:prompted';

function flagged(key) {
  try {
    return Boolean(window.localStorage.getItem(key));
  } catch {
    return false;
  }
}

function flag(key) {
  try {
    window.localStorage.setItem(key, '1');
  } catch {
    /* storage blocked — the prompt will simply offer again next visit */
  }
}

/** Tiny element builder, so this module needs nothing from the library. */
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) if (child) node.append(child);
  return node;
}

const uid = (prefix) => `${prefix}-${(Math.random() * 1e9).toString(36).replace('.', '')}`;

/**
 * Create the hamburger and the dialog, and wire them up.
 *
 * @param {object} [options]
 * @param {string} [options.label='Settings'] Accessible name for the trigger.
 * @param {HTMLElement} [options.container=document.body]
 * @returns {{open: () => void, promptOnce: () => Promise<void>, refresh: () => void,
 *            trigger: HTMLButtonElement, dialog: HTMLDialogElement}}
 */
export function initSettings(options = {}) {
  const host = options.container ?? document.body;
  const titleId = uid('settings-title');
  const fieldId = uid('settings-key');

  const trigger = el(
    'button',
    {
      class: 'hamburger',
      type: 'button',
      'aria-label': options.label ?? 'Settings',
      'aria-haspopup': 'dialog'
    },
    [el('span'), el('span'), el('span')]
  );

  const input = el('input', {
    class: 'settings__input',
    id: fieldId,
    type: 'password',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    placeholder: 'Paste your key'
  });

  const reveal = el('button', { class: 'settings__reveal', type: 'button', text: 'Show' });
  const status = el('p', { class: 'settings__status', role: 'status' });

  const dialog = el('dialog', { class: 'settings', 'aria-labelledby': titleId }, [
    el('form', { class: 'settings__panel', method: 'dialog' }, [
      el('header', { class: 'settings__header' }, [
        el('h2', { class: 'settings__title', id: titleId, text: 'Settings' }),
        el('button', {
          class: 'settings__dismiss',
          value: 'cancel',
          'aria-label': 'Close',
          text: '\u2715'
        })
      ]),
      el('div', { class: 'settings__group' }, [
        el('label', { class: 'settings__label', for: fieldId, text: 'Speechify API key' }),
        el('div', { class: 'settings__field' }, [input, reveal]),
        el('p', {
          class: 'settings__help',
          text:
            'Paste once and it stays in this browser — nothing is committed to ' +
            'the project or sent anywhere but Speechify. It is not a secret from ' +
            'this page, though: any script on this origin can read it back, so on ' +
            'a site other people use, put the key behind a server of your own ' +
            'instead. Keys come from the Speechify console.'
        }),
        status
      ]),
      el('footer', { class: 'settings__footer' }, [
        el('button', { class: 'settings__button', value: 'clear', text: 'Clear key' }),
        el('span', { class: 'settings__spacer' }),
        el('button', { class: 'settings__button', value: 'cancel', text: 'Cancel' }),
        el('button', {
          class: 'settings__button settings__button--primary',
          value: 'save',
          text: 'Save'
        })
      ])
    ])
  ]);

  host.append(trigger, dialog);

  /** Describe the state plainly, including where the key lives. */
  function refresh() {
    status.textContent =
      engine() === 'speechify'
        ? hasStoredKey()
          ? 'Play uses Speechify. Your key is saved in this browser.'
          : 'Play uses Speechify, configured by this site.'
        : "Play uses your browser's built-in voice. Paste a key for Speechify.";
    status.dataset.engine = engine();
  }

  function open() {
    input.value = getApiKey();
    input.type = 'password';
    reveal.textContent = 'Show';
    refresh();
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.show();
    // Focus the field rather than a button — pasting is why it opened.
    input.focus();
  }

  trigger.addEventListener('click', open);

  reveal.addEventListener('click', () => {
    const hidden = input.type === 'password';
    input.type = hidden ? 'text' : 'password';
    reveal.textContent = hidden ? 'Hide' : 'Show';
    input.focus();
  });

  // The panel is a <form method="dialog">, so each button closes the dialog
  // with its own value and Enter in the field saves.
  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'save') {
      if (!saveApiKey(input.value) && input.value.trim()) {
        window.alert(
          "This browser wouldn't let the page store the key. " +
            'Private browsing and blocked site data both do that.'
        );
      }
    } else if (dialog.returnValue === 'clear') {
      clearApiKey();
    }
    refresh();
    trigger.focus();
  });

  refresh();

  return {
    trigger,
    dialog,
    open,
    refresh,

    /**
     * Offer the dialog once, the first time something needs a key. Resolves
     * when it closes — or immediately if a key already exists or the visitor
     * has been asked before.
     * @returns {Promise<void>}
     */
    promptOnce() {
      if (hasStoredKey() || flagged(PROMPTED_KEY)) return Promise.resolve();
      flag(PROMPTED_KEY);
      return new Promise((resolve) => {
        dialog.addEventListener('close', () => resolve(), { once: true });
        open();
      });
    }
  };
}
