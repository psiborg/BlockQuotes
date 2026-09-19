# BlockQuotes

A small, dependency-free JavaScript library that reads quotes out of a folder of
Markdown files and puts one on the page — either as a scrolling ticker pinned to
the top or bottom edge, or as a welcome dialog with a **Next quote** button.

- Plain ES modules. No build step, no framework, no web fonts.
- Quotes are written as ordinary Markdown blockquotes, so the data files stay
  readable on GitHub.
- Single-line quotes, multi-paragraph quotes and numbered or bulleted lists all
  parse correctly.
- Styling is a set of CSS custom properties. Change the accent, the fonts or the
  whole palette without forking the stylesheet.
- Random picks come from a shuffle bag, so every quote appears once before any
  of them repeats.

```
.
|   index.html          full demo, every option wired to a control
|   demo.html           minimal integration, three lines
|   manifest.json       web app manifest
|   README.md
|
+---css
|       app.css         styles for index.html
|       demo.css        styles for demo.html
|       settings.css    shared Settings dialog + hamburger
|
+---data                your quotes
|       inspirational.md
|       misc.md
|       tech.md
|
+---js
|       quotes.js       preconfigured instance shared by both pages
|       speech.js       Play button — Speechify, with a browser-voice fallback
|       settings.js     hamburger + Settings dialog, builds its own markup
|       app.js          wiring for index.html
|
\---libs
    \---blockquotes
            blockquotes.js   public API
            blockquotes.css
            parser.js        Markdown -> quote objects
            loader.js        fetching the data folder
            store.js         filtering and shuffle-bag selection
            ticker.js        scrolling ticker
            dialog.js        welcome dialog
            util.js
```

Drop `libs/blockquotes/` into any project and point `dataPath` at wherever the
Markdown lives. The eight files are the whole library; everything else here is
the demo.


## Quick start

```html
<script type="module">
  import { BlockQuotes } from './libs/blockquotes/blockquotes.js';

  // Loads data/inspirational.md, data/misc.md and data/tech.md.
  await BlockQuotes.ticker({ position: 'bottom' });
</script>
```

Paths in `dataPath` and `files` resolve against the page, not against the
library, so `libs/blockquotes/` can live anywhere without the data folder
following it.

### One configured instance per site

Rather than repeating the loader options on every page, put them in a module of
your own and export the loaded instance. `js/quotes.js` here does exactly that:

```js
// js/quotes.js
import { BlockQuotes } from '../libs/blockquotes/blockquotes.js';

export const quotes = await BlockQuotes.load({ dataPath: 'data' });

export function ticker(options = {}) {
  return quotes.ticker({ position: 'bottom', speed: 55, ...options });
}

export default quotes;
```

Top-level `await` means importers get an instance that is already populated:

```js
import { ticker } from './js/quotes.js';
ticker();
```

`demo.html` is that integration and nothing else; `index.html` imports the same
module and overrides every option from a control. Configuration lives in one
file, and `libs/blockquotes/` never learns where the data folder is.

That's the whole integration. The stylesheet is added for you the first time
either view is created.

Markdown files are read with `fetch()`, so the page has to be served over
`http://` — opening the file straight off disk will be blocked by the browser.
Any static server will do:

```sh
python3 -m http.server 8000     # then open http://localhost:8000/
```

## Writing quotes

A quote is one run of `>` lines. A blank line ends it.

```markdown
> Never make a plan without knowing as much as you can of the enemy. Never be
> afraid to change your plans when you receive new information.

> 1. You don't rise to the level of your goals. You fall to the level of your systems.
> 2. Every action you take is a vote for the type of person you wish to become.
> 3. Decide the type of person you want to be. Prove it to yourself with small wins.
> — James Clear
```

The rules, in full:

| In the Markdown | What you get |
| --- | --- |
| Consecutive text lines | One paragraph — soft wrapping is joined back up |
| A bare `>` line | A paragraph break inside the same quote |
| Lines starting `1.` or `-` | An ordered or bulleted list |
| A last line starting `—`, `--` or `~` | The attribution, shown separately |
| `## A heading` above quotes | The `section` of every quote beneath it |
| Text outside a blockquote | Ignored — use it for notes to yourself |

`**bold**`, `*italic*`, `` `code` `` and `[links](https://example.com)` work
inside a quote. Everything is HTML-escaped before formatting is applied, so
markup in a data file is shown as text rather than executed.

Files can open with optional front matter:

```markdown
---
label: Technology
tags: engineering, software
---
```

`label` is what the ticker chip and dialog show; it defaults to a title-cased
file name. `tags` are attached to every quote in the file and can be filtered on.

## Pointing at your data

The browser can't list a directory, so name the files one of three ways:

```js
// 1. Default — data/inspirational.md, data/misc.md, data/tech.md
await BlockQuotes.load();

// 2. Explicit
await BlockQuotes.load({ dataPath: 'content/quotes', files: ['stoics.md', 'ops.md'] });

// 3. A JSON manifest listing the files, so the page doesn't hard-code them
await BlockQuotes.load({ manifest: 'data/quotes.json' });
```

A manifest is either `["a.md", "b.md"]` or `{ "files": ["a.md", "b.md"] }`. Give
it a name other than `manifest.json` if the site root already uses that for the
web app manifest, as this one does.

You can also skip fetching entirely and hand over Markdown you already have:

```js
await BlockQuotes.load({ markdown: [{ source: 'inline', text: '> Measure twice, cut once.' }] });
```

If one file 404s the others still load; the failures show up in
`instance.errors`. Only a total failure throws.

## The ticker

```js
const quotes = await BlockQuotes.load();

const ticker = quotes.ticker({
  position: 'bottom',   // 'top' | 'bottom'
  direction: 'left',    // 'left' (right-to-left travel) | 'right'
  mode: 'auto',         // 'auto' | 'scroll' | 'fade'
  speed: 60,            // pixels per second
  gap: 64,              // pixels between quotes
  pauseOnHover: true,
  pauseWhenHidden: true,// stop while the tab is in the background
  controls: true,       // pause/resume button
  dismissible: true,    // close button
  offsetBody: true,     // pad the page so the bar covers nothing
  showSource: true,
  showAttribution: true,
  filter: { source: 'tech' },
  container: null       // mount somewhere other than <body>
});

ticker.pause();
ticker.resume();
ticker.next();                      // push another quote in immediately
ticker.update({ speed: 120 });
ticker.on('quote', (q) => console.log(q.text));
ticker.destroy();
```

Motion is driven by `requestAnimationFrame` at a constant pixels-per-second
speed, so a long quote takes longer to cross but never travels faster than a
short one. Quotes are appended as room opens at the trailing edge and removed
once they leave the viewport, so the bar holds a handful of DOM nodes however
long it runs.

**Accessibility.** Moving text must be stoppable (WCAG 2.2.2); the pause button
and hover-to-pause both do that, and focusing anything inside the bar pauses it
too. When the visitor prefers reduced motion, `mode: 'auto'` switches to `fade`:
the quote sits still and cross-fades on an interval instead of scrolling.

## The dialog

```js
const dialog = quotes.dialog({
  title: 'Welcome',
  intro: 'A thought to start with.',
  prevLabel: 'Previous',
  refreshLabel: 'Refresh',
  nextLabel: 'Next',
  closeLabel: 'Close',
  showNavigation: true,   // Previous / Next
  showRefresh: true,      // the random draw
  showPosition: true,     // "4 / 29" in the header
  frequency: 'daily',     // 'always' | 'session' | 'daily' | 'once'
  storageKey: 'blockquotes:dialog',
  rememberChoice: true,   // adds a "Don't show this again" checkbox
  closeOnBackdrop: true,
  openOnCreate: true,
  filter: { section: 'Systems' },
  actions: []             // your own buttons, inserted before Close
});

dialog.refresh();         // random draw
dialog.next();            // step forward in file order
dialog.previous();        // step back
dialog.close();
dialog.open();            // opens regardless of `frequency`
dialog.shouldOpen();      // ask whether `frequency` would allow it
dialog.pool;              // the quotes it will step through
dialog.index;             // where it currently sits in that pool
dialog.on('close', (quote) => {});
```

Buttons run **Previous · Refresh · Next · Close**. Refresh draws at random from
the shuffle bag, the way opening the dialog does; Previous and Next walk the
filtered quotes in file order and wrap at the ends. The two share one cursor, so
a random draw moves the cursor to wherever that quote falls in the running order
and stepping afterwards carries on from there. Left and right arrow keys do the
same as the two step buttons.

The footer stacks: the "Don't show this again" checkbox takes its own line, and
every button sits in one right-aligned row that never wraps. On narrow screens
the buttons shed padding first, then the words "Previous" and "Next" drop out
and the arrows remain; the `aria-label` stays either way. When the
filter leaves one quote or none, both step buttons disable themselves.

### Adding your own buttons

`actions` puts buttons of your own between the navigation and Close:

```js
quotes.dialog({
  actions: [{
    label: 'Copy',
    className: 'bq-button--ghost',   // optional
    ariaLabel: 'Copy this quote',    // optional
    onClick: (dialog, button) => {
      navigator.clipboard.writeText(dialog.quote.text);
      button.textContent = 'Copied';
    }
  }]
});
```

The handler receives the dialog, so it can read `dialog.quote`, and its own
button, so it can show progress in the label. `dialog.actionButtons` returns
them in the order given.

`js/speech.js` in this project is a worked example: a **Play** button that reads
the current quote aloud through the [Speechify](https://docs.sws.speechify.com)
text-to-speech API, falling back to the browser's built-in voice when no key is
configured. It also listens for the dialog's `quote` and `close` events so
audio stops when the quote it belongs to leaves the screen.

#### Supplying the key

Speechify API keys are server-side credentials, and a key written into a page's
JavaScript is a published key. So `demo.html` never ships one. Instead the
hamburger in the corner opens a Settings dialog (`js/settings.js`, present on
both pages) where the visitor pastes their own key once; it goes into that browser's `localStorage`
and nowhere else. The first press of Play opens the same dialog automatically,
then remembers that it has asked, so the offer happens once and never nags.

That is the right arrangement for a personal tool, not for a site other people
use: `localStorage` keeps the key out of your repository, but any script running
on the origin can still read it. For anything public, point `CONFIG.endpoint` in
`js/speech.js` at a small proxy of your own that holds the key server-side. The
proxy also settles the cross-origin question, since the API is built for
server-to-server calls and a browser request to it may simply be refused.

With no key at all the Play button uses the browser's own `SpeechSynthesis`
voice, which is why `demo.html` works with no setup.

It's a native `<dialog>`, so focus trapping, the backdrop and Escape-to-close
come from the browser. `frequency` records a visit in `localStorage` (or
`sessionStorage` for `'session'`); if storage is unavailable the dialog just
shows every time rather than failing.

## Picking quotes yourself

```js
quotes.size;                        // total loaded
quotes.sources;                     // [{ name, label, meta, count }, …]
quotes.quotes;                      // every quote, in file order

quotes.random();                    // shuffle-bag draw
quotes.random({ source: 'tech' });  // each filter keeps its own bag
quotes.filter({ type: 'list' });    // everything matching
quotes.filter((q) => q.text.length < 80);
```

A filter object accepts `source`, `section`, `tag` (any of which may be an array),
`type` (`'text'` or `'list'`) and `maxLength`. Pass a function for anything else.
`maxLength` is handy for a ticker on a narrow layout.

Each quote looks like this:

```js
{
  id: 'tech:5',
  source: 'tech',
  sourceLabel: 'Technology',
  section: 'Practice',
  type: 'list',                     // or 'text'
  ordered: true,
  start: 1,
  items: [{ marker: '1.', text: 'Make it work.' }, …],
  paragraphs: [],                   // populated when type === 'text'
  attribution: 'Kent Beck',
  tags: ['engineering', 'software'],
  text: '1. Make it work. 2. Make it right. …',   // one plain line
  html: '<ol class="bq-list" start="1">…</ol>'
}
```

Pass `seed: 12345` to `BlockQuotes.load()` to make the shuffle deterministic —
useful in tests and screenshots.

## Styling

Everything is scoped to `.bq` and driven by custom properties:

```css
.bq {
  --bq-accent: #ffb000;
  --bq-bg: #14100a;
  --bq-fg: #ffd899;
  --bq-font-quote: "Iosevka", monospace;
  --bq-ticker-height: 2.25rem;
}
```

Colours follow `prefers-color-scheme` by default. Force one with
`<html data-bq-theme="dark">` or `"light"`.

`libs/blockquotes/blockquotes.css` is added to the page automatically the first
time a view is created, resolved relative to the module. To take control of
that, link your own stylesheet with `id="bq-stylesheet"` before the library runs
(as `index.html` does), or pass `injectStyles: false` to `BlockQuotes.load()`.

## Browser support

Current Chrome, Edge, Firefox and Safari. The library uses ES modules, private
class fields, `<dialog>`, `ResizeObserver` and `color-mix()` — all baseline
since 2023. There is no IE or legacy Edge story.

## API summary

| Call | Returns |
| --- | --- |
| `BlockQuotes.load(options)` | `Promise<BlockQuotes>` |
| `BlockQuotes.ticker(options)` | `Promise<Ticker>` — loads and mounts in one step |
| `BlockQuotes.dialog(options)` | `Promise<QuoteDialog>` |
| `instance.ticker(options)` | `Ticker` |
| `instance.dialog(options)` | `QuoteDialog` |
| `instance.random(filter)` | `Quote \| null` |
| `instance.filter(filter)` | `Quote[]` |
| `instance.destroy()` | tears down every view it created |

`Ticker` and `QuoteDialog` both emit `quote`, `destroy` and (dialog only)
`open` / `close`; `ticker.on(...)` returns an unsubscribe function.

## Changes

**1.2.1** — dialog footer reworked: the checkbox moved onto its own line and
the buttons now hold a single non-wrapping row at every width.

**1.2.0** — the dialog takes an `actions` array of extra buttons, placed
between the navigation and Close, and exposes them as `dialog.actionButtons`.

**1.1.0** — the dialog gained Previous/Next buttons, arrow-key stepping and a
position readout. `dialog.next()` used to mean "another random quote"; that is
now `dialog.refresh()`, and `next()` steps forward in file order. The
`showNext` option became `showRefresh`, and `nextLabel` now labels the step
button rather than the random one.
