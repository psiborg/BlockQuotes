/**
 * Demo page wiring. Nothing here is part of the library — it just drives the
 * controls on index.html so every option can be tried live.
 *
 * The instance comes from quotes.js, already loaded, so this file never
 * mentions the data folder. Every option below is set explicitly from a
 * control, which is why it calls `quotes.ticker()` directly rather than the
 * `ticker()` helper — there are no defaults left to inherit.
 */

import quotes, { welcome } from './quotes.js';
import { playAction } from './speech.js';
import { initSettings } from './settings.js';

const $ = (id) => document.getElementById(id);
const readout = $('readout');

// Populate the source picker from the files that actually loaded.
for (const source of quotes.sources) {
  const option = document.createElement('option');
  option.value = source.name;
  option.textContent = `${source.label} (${source.count})`;
  $('source').append(option);
}

$('sources').innerHTML = quotes.sources
  .map((s) => `<div><span>data/${s.name}.md</span><span>${s.count} quotes</span></div>`)
  .join('');

let ticker = null;

/**
 * Read the controls into a ticker options object.
 * `dismissible` isn't a control — the demo always wants the close button.
 */
function readOptions() {
  const source = $('source').value;
  return {
    position: $('position').value,
    direction: $('direction').value,
    mode: $('mode').value,
    speed: Number($('speed').value),
    filter: source ? { source } : null,
    dismissible: true
  };
}

/** The library's own defaults. Anything matching these is left out of the snippet. */
const TICKER_DEFAULTS = {
  position: 'bottom',
  direction: 'left',
  mode: 'auto',
  speed: 60,
  filter: null,
  dismissible: false
};

/** Format a value the way it would be typed in source. */
function literal(value) {
  if (value === null) return 'null';
  if (typeof value === 'string') return `'${value}'`;
  if (typeof value === 'object') {
    const body = Object.entries(value)
      .map(([key, inner]) => `${key}: ${literal(inner)}`)
      .join(', ');
    return `{ ${body} }`;
  }
  return String(value);
}

/**
 * Rewrite the Usage snippet so it shows the shortest code that would reproduce
 * what's on screen — options left at their library default are omitted, which
 * is the interesting part: change nothing and the call has no arguments at all.
 */
function renderUsage() {
  const options = readOptions();
  const changed = Object.entries(options).filter(
    ([key, value]) => literal(value) !== literal(TICKER_DEFAULTS[key])
  );

  let call;
  if (!changed.length) {
    call = 'await BlockQuotes.ticker();';
  } else if (changed.length === 1) {
    call = `await BlockQuotes.ticker({ ${changed[0][0]}: ${literal(changed[0][1])} });`;
  } else {
    const body = changed.map(([key, value]) => `  ${key}: ${literal(value)}`).join(',\n');
    call = `await BlockQuotes.ticker({\n${body}\n});`;
  }

  const lines = [
    "import { BlockQuotes } from './libs/blockquotes/blockquotes.js';",
    '',
    call
  ];

  const theme = $('theme').value;
  if (theme === 'light') {
    lines.push('', '// Then on the page:', '// <html data-bq-theme="light">');
  } else if (theme === 'amber') {
    lines.push(
      '',
      '/* Then in your own stylesheet: */',
      '.bq {',
      '  --bq-accent: #ffb000;',
      '  --bq-bg: #14100a;',
      '  --bq-fg: #ffd899;',
      '}'
    );
  }

  $('usage').textContent = lines.join('\n');
}

function build() {
  ticker?.destroy();
  ticker = quotes.ticker(readOptions());
  renderUsage();
  ticker.on('quote', (quote) => {
    readout.innerHTML =
      `now showing <b>${quote.id}</b> · ${quote.type}` +
      (quote.attribution ? ` · ${quote.attribution}` : '');
  });
  $('toggle-ticker').textContent = 'Pause ticker';
}

for (const id of ['position', 'direction', 'mode', 'source']) {
  $(id).addEventListener('change', build);
}

$('speed').addEventListener('input', (event) => {
  $('speed-value').textContent = event.target.value;
  ticker?.update({ speed: Number(event.target.value) });
  renderUsage();
});

$('theme').addEventListener('change', (event) => {
  const value = event.target.value;
  document.documentElement.dataset.bqTheme = value === 'amber' ? 'dark' : value;
  document.body.classList.toggle('amber', value === 'amber');
  renderUsage();
});

$('copy-usage').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  try {
    await navigator.clipboard.writeText($('usage').textContent);
    button.textContent = 'Copied';
  } catch {
    // Clipboard access needs a secure context; say so rather than failing mute.
    button.textContent = 'Select and copy';
  }
  setTimeout(() => { button.textContent = 'Copy'; }, 1600);
});

// The hamburger, top right — where the Speechify key is pasted.
const settings = initSettings();

// One dialog, reused. `frequency: 'always'` overrides the house default so the
// button works every time; `openOnCreate: false` keeps it shut until asked.
const dialog = welcome({
  frequency: 'always',
  openOnCreate: false,
  actions: [playAction({ onMissingKey: settings.promptOnce })]
});

dialog.on('quote', (quote) => {
  readout.innerHTML = `dialog showing <b>${quote.id}</b> · ${quote.sourceLabel}`;
});

$('open-dialog').addEventListener('click', () => dialog.open());

$('toggle-ticker').addEventListener('click', () => {
  if (!ticker?.element?.isConnected) return build();
  ticker.toggle();
  $('toggle-ticker').textContent = ticker.paused ? 'Resume ticker' : 'Pause ticker';
});

$('remove-ticker').addEventListener('click', () => ticker?.destroy());

build();

readout.textContent = `${quotes.size} quotes loaded from ${quotes.sources.length} files.`;
if (quotes.errors.length) {
  readout.textContent += ` ${quotes.errors.length} file(s) failed to load.`;
}
