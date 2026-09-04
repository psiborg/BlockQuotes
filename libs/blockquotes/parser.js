/**
 * BlockQuotes — Markdown blockquote parser.
 *
 * A quote is one contiguous run of `>` lines. A blank line, a heading, a
 * horizontal rule or the end of the file closes it. Inside a quote:
 *
 *   - consecutive text lines are joined into one paragraph (soft wrapping),
 *   - a bare `>` starts a new paragraph,
 *   - a run of `1.` / `-` lines becomes a list,
 *   - a trailing line beginning with an em dash becomes the attribution.
 *
 * Headings above a quote are recorded as its `section`, so a single file can
 * hold several groups without needing separate files.
 *
 * @module parser
 */

import { inlineToHtml, inlineToText, titleCase } from './util.js';

const RE_BLOCKQUOTE = /^ {0,3}>[ \t]?(.*)$/;
const RE_HEADING = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/;
const RE_RULE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const RE_ORDERED = /^[ \t]*(\d{1,9})[.)][ \t]+(.*)$/;
const RE_BULLET = /^[ \t]*[-*+][ \t]+(.*)$/;
const RE_ATTRIBUTION = /^[ \t]*(?:—|–|&mdash;|&ndash;|--|~)[ \t]*(.+?)[ \t]*$/;
const RE_META = /^([A-Za-z0-9_-]+)[ \t]*:[ \t]*(.*)$/;

/**
 * Split optional YAML-ish front matter off the top of a document.
 * Only flat `key: value` pairs are supported — enough for a label or a tag list.
 *
 * @param {string} text
 * @returns {{ meta: Record<string, string|string[]>, body: string }}
 */
export function parseFrontMatter(text) {
  const meta = {};
  const normalised = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!normalised.startsWith('---\n')) return { meta, body: normalised };

  const end = normalised.indexOf('\n---', 3);
  if (end === -1) return { meta, body: normalised };

  for (const line of normalised.slice(4, end).split('\n')) {
    const match = RE_META.exec(line.trim());
    if (!match) continue;
    const [, key, rawValue] = match;
    const value = rawValue.replace(/^["']|["']$/g, '').trim();
    meta[key] = value.includes(',')
      ? value.split(',').map((part) => part.trim()).filter(Boolean)
      : value;
  }

  const bodyStart = normalised.indexOf('\n', end + 1);
  return { meta, body: bodyStart === -1 ? '' : normalised.slice(bodyStart + 1) };
}

/**
 * @typedef {object} Quote
 * @property {string}   id           Stable identifier, e.g. `tech:3`.
 * @property {string}   source       File stem the quote came from.
 * @property {string}   sourceLabel  Human label for the source.
 * @property {?string}  section      Nearest heading above the quote.
 * @property {'text'|'list'} type
 * @property {string[]} paragraphs   Present when `type === 'text'`.
 * @property {Array<{marker: string, text: string}>} items  When `type === 'list'`.
 * @property {boolean}  ordered      Numbered list rather than bulleted.
 * @property {number}   start        First number of an ordered list.
 * @property {?string}  attribution
 * @property {string[]} tags
 * @property {string}   text         Plain-text rendering, one line.
 * @property {string}   html         Rendered body markup.
 */

/**
 * Parse one Markdown document into quotes.
 *
 * @param {string} markdown
 * @param {{source?: string, label?: string}} [options]
 * @returns {{source: string, label: string, meta: object, quotes: Quote[]}}
 */
export function parseDocument(markdown, options = {}) {
  const source = options.source ?? 'quotes';
  const { meta, body } = parseFrontMatter(String(markdown ?? ''));
  const label = options.label ?? meta.label ?? meta.title ?? titleCase(source);
  const fileTags = [].concat(meta.tags ?? []).filter(Boolean);

  const quotes = [];
  let buffer = [];
  let section = null;
  let collecting = false;

  const flush = () => {
    if (buffer.length) {
      const quote = buildQuote(buffer, {
        source,
        sourceLabel: label,
        section,
        index: quotes.length + 1,
        fileTags
      });
      if (quote) quotes.push(quote);
    }
    buffer = [];
    collecting = false;
  };

  for (const line of body.split('\n')) {
    const blockquote = RE_BLOCKQUOTE.exec(line);
    if (blockquote) {
      buffer.push(blockquote[1]);
      collecting = true;
      continue;
    }

    const isBlank = line.trim() === '';
    if (isBlank) {
      flush();
      continue;
    }

    const heading = RE_HEADING.exec(line);
    if (heading) {
      flush();
      section = heading[2].trim();
      continue;
    }

    if (RE_RULE.test(line)) {
      flush();
      continue;
    }

    // Markdown lazy continuation: a plain line directly under a `>` line still
    // belongs to the quote.
    if (collecting) buffer.push(line.trim());
  }
  flush();

  return { source, label, meta, quotes };
}

function buildQuote(rawLines, context) {
  const lines = rawLines.slice();
  while (lines.length && lines[0].trim() === '') lines.shift();
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  if (!lines.length) return null;

  let attribution = null;
  const lastIndex = lines.length - 1;
  const attributionMatch = RE_ATTRIBUTION.exec(lines[lastIndex]);
  if (attributionMatch && lines.length > 1) {
    attribution = inlineToText(attributionMatch[1]);
    lines.pop();
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  }
  if (!lines.length) return null;

  const content = lines.filter((line) => line.trim() !== '');
  const orderedMatches = content.map((line) => RE_ORDERED.exec(line));
  const bulletMatches = content.map((line) => RE_BULLET.exec(line));
  const isOrdered = orderedMatches.every(Boolean);
  const isBulleted = !isOrdered && bulletMatches.every(Boolean);

  const quote = {
    id: `${context.source}:${context.index}`,
    source: context.source,
    sourceLabel: context.sourceLabel,
    section: context.section,
    attribution,
    tags: [...context.fileTags],
    type: 'text',
    paragraphs: [],
    items: [],
    ordered: false,
    start: 1
  };

  if (isOrdered || isBulleted) {
    quote.type = 'list';
    quote.ordered = isOrdered;
    quote.start = isOrdered ? Number(orderedMatches[0][1]) : 1;
    quote.items = content.map((line, i) =>
      isOrdered
        ? { marker: `${orderedMatches[i][1]}.`, text: orderedMatches[i][2].trim() }
        : { marker: '•', text: bulletMatches[i][1].trim() }
    );
  } else {
    quote.paragraphs = toParagraphs(lines);
  }

  quote.text = toPlainText(quote);
  quote.html = toHtml(quote);
  return quote;
}

function toParagraphs(lines) {
  const paragraphs = [];
  let current = [];
  for (const line of lines) {
    if (line.trim() === '') {
      if (current.length) paragraphs.push(current.join(' ').trim());
      current = [];
    } else {
      current.push(line.trim());
    }
  }
  if (current.length) paragraphs.push(current.join(' ').trim());
  return paragraphs.filter(Boolean);
}

function toPlainText(quote) {
  const body =
    quote.type === 'list'
      ? quote.items.map((item) => `${item.marker} ${inlineToText(item.text)}`).join('  ')
      : quote.paragraphs.map(inlineToText).join(' ');
  return body.replace(/\s+/g, ' ').trim();
}

function toHtml(quote) {
  if (quote.type === 'list') {
    const items = quote.items.map((item) => `<li>${inlineToHtml(item.text)}</li>`).join('');
    return quote.ordered
      ? `<ol class="bq-list" start="${quote.start}">${items}</ol>`
      : `<ul class="bq-list">${items}</ul>`;
  }
  return quote.paragraphs.map((text) => `<p>${inlineToHtml(text)}</p>`).join('');
}

/**
 * Parse several documents at once.
 * @param {Array<{source: string, label?: string, text: string}>} documents
 * @returns {Quote[]}
 */
export function parseAll(documents) {
  return documents.flatMap(
    (doc) => parseDocument(doc.text, { source: doc.source, label: doc.label }).quotes
  );
}
