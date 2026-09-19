/**
 * Read the current quote aloud.
 *
 * This is app code, not part of BlockQuotes. The library exposes an `actions`
 * slot on the dialog and knows nothing about speech; everything specific to
 * Speechify lives here.
 *
 * ---------------------------------------------------------------------------
 * About the API key
 * ---------------------------------------------------------------------------
 * Speechify's own documentation says API keys must never appear in client-side
 * code, and it is right: anything this page can read, so can anyone who opens
 * devtools. A key pasted into `CONFIG.apiKey` on a public site is a published
 * key. Two safe ways to run this, in order of preference:
 *
 *   1. Point `CONFIG.endpoint` at a small server of your own that holds the key
 *      and forwards the request. The browser never sees the key. This also
 *      sidesteps CORS — the Speechify API is built for server-to-server calls
 *      and may refuse a cross-origin request from a page.
 *
 *   2. Let the visitor paste their own key, which is what the Settings dialog
 *      in demo.html does. It lands in this browser's localStorage and is never
 *      committed or sent anywhere but Speechify. Note that it is not a secret
 *      from the page: any script running on this origin can read it back.
 *
 * With neither configured the Play button falls back to the browser's built-in
 * SpeechSynthesis voice, so demo.html works with no setup at all.
 *
 * @module speech
 */

const CONFIG = {
  /**
   * Speechify direct, or your own proxy. A proxy should accept the same JSON
   * body and return the same `{ audio_data }` shape.
   * Speechify also serves this API at https://api.speechify.ai/v1/audio/speech.
   */
  endpoint: 'https://api.sws.speechify.com/v1/audio/speech',

  /** Leave empty. See the note above — use a proxy, or localStorage locally. */
  apiKey: '',

  /**
   * Voice and model travel together — a voice the model doesn't serve is a 400.
   *
   * `harper_32` belongs to the curated allow-list the Simba 3 models serve:
   * beatrice_32, dominic_32, edmund_32, geffen_32, harper_32, hugh_32,
   * imogen_32, wyatt_32. It is paired here with simba-3.2, the model those IDs
   * were registered for and Speechify's recommendation for English-only work
   * (lower time-to-first-byte, richer expressivity). If 3.2 isn't enabled on
   * your workspace, simba-3.0 serves the same curated voices and covers seven
   * more locales besides English.
   *
   * The classic catalog names — george, henry, carly, sabrina — belong to
   * simba-3.0 and the retired simba-english, not to 3.2.
   *
   * Both Simba 3 models are English-only today; use simba-3.0 for anything
   * else. `simba-english` was retired from API version 2026-09-21 and is
   * switched off entirely on 2026-11-21.
   */
  voiceId: 'harper_32',
  model: 'simba-3.2',
  audioFormat: 'mp3'
};

const STORAGE_KEY = 'speechify:key';

/** Synthesised audio, keyed by the text, so replaying costs nothing. */
const cache = new Map();

let current = null; // the HTMLAudioElement now playing, if any

/**
 * Look for a key in the config, a meta tag, then web storage. Returns an empty
 * string when there is none, which is the signal to use the browser voice.
 * @returns {string}
 */
function apiKey() {
  if (CONFIG.apiKey) return CONFIG.apiKey;
  const meta = document.querySelector('meta[name="speechify-api-key"]')?.content?.trim();
  if (meta) return meta;
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

/** True when a request will carry a key, or go to a proxy that supplies one. */
export function isConfigured() {
  return Boolean(apiKey()) || !CONFIG.endpoint.includes('speechify.com');
}

/** The stored key, or '' — for prefilling the Settings field. */
export function getApiKey() {
  return apiKey();
}

/** True when the key came from this browser's storage rather than the source. */
export function hasStoredKey() {
  try {
    return Boolean(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return false;
  }
}

/**
 * Save a key for this browser. Returns false if storage is unavailable, which
 * happens in private modes and when the visitor has blocked site data.
 * @param {string} value
 * @returns {boolean}
 */
export function saveApiKey(value) {
  const key = String(value ?? '').trim();
  cache.clear(); // audio synthesised under the old key is no longer wanted
  try {
    if (key) window.localStorage.setItem(STORAGE_KEY, key);
    else window.localStorage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Forget the stored key and any audio made with it. */
export function clearApiKey() {
  return saveApiKey('');
}

/** Which engine the next Play press will use: 'speechify' or 'browser'. */
export function engine() {
  return isConfigured() ? 'speechify' : 'browser';
}

/**
 * Turn a quote into the sentence that gets spoken. The plain-text form already
 * flattens list quotes onto one line.
 * @param {object} quote
 * @returns {string}
 */
export function toSpeakable(quote) {
  return quote.attribution ? `${quote.text} — by ${quote.attribution}.` : quote.text;
}

/**
 * Synthesise text through Speechify and return a playable object URL.
 * @param {string} text
 * @returns {Promise<string>}
 */
async function synthesise(text) {
  if (cache.has(text)) return cache.get(text);

  const headers = { 'Content-Type': 'application/json' };
  const key = apiKey();
  if (key) headers.Authorization = `Bearer ${key}`;

  const response = await fetch(CONFIG.endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      input: text,
      voice_id: CONFIG.voiceId,
      model: CONFIG.model,
      audio_format: CONFIG.audioFormat
    })
  });

  if (!response.ok) {
    throw new Error(`Speechify ${response.status}: ${await describeError(response)}`);
  }

  // Non-streaming responses carry the audio base64-encoded in `audio_data`.
  const { audio_data: audioData, audio_format: format } = await response.json();
  if (!audioData) throw new Error('Speechify returned no audio_data');

  const bytes = Uint8Array.from(atob(audioData), (ch) => ch.charCodeAt(0));
  const url = URL.createObjectURL(
    new Blob([bytes], { type: `audio/${format ?? CONFIG.audioFormat}` })
  );
  cache.set(text, url);
  return url;
}

/**
 * Pull the human-readable part out of an error response. Speechify returns
 * `{ error: { code, message } }`, and the message is the useful bit — it names
 * the retired model or the rejected voice rather than making you guess.
 * @param {Response} response
 * @returns {Promise<string>}
 */
async function describeError(response) {
  const body = await response.text().catch(() => '');
  try {
    const parsed = JSON.parse(body);
    return parsed?.error?.message ?? parsed?.message ?? body.slice(0, 300);
  } catch {
    return body.slice(0, 300) || response.statusText;
  }
}

/** Stop whatever is playing, from either engine. */
export function stop() {
  if (current) {
    current.pause();
    current.currentTime = 0;
    current = null;
  }
  window.speechSynthesis?.cancel();
}

/**
 * Speak some text. Resolves when playback finishes, rejects if it can't start.
 * @param {string} text
 * @param {{onStart?: () => void}} [hooks]
 * @returns {Promise<void>}
 */
export async function speak(text, hooks = {}) {
  stop();

  if (!isConfigured()) return speakLocally(text, hooks);

  const url = await synthesise(text);
  await new Promise((resolve, reject) => {
    const audio = new Audio(url);
    current = audio;
    audio.addEventListener('ended', () => {
      if (current === audio) current = null;
      resolve();
    });
    audio.addEventListener('error', () => reject(new Error('Playback failed')));
    audio.play().then(() => hooks.onStart?.(), reject);
  });
}

/** The browser's own voice — no key, no network, no cost. */
function speakLocally(text, hooks = {}) {
  const synth = window.speechSynthesis;
  if (!synth) return Promise.reject(new Error('No speech support in this browser'));

  return new Promise((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.95;
    utterance.addEventListener('end', resolve);
    utterance.addEventListener('error', () => reject(new Error('Playback failed')));
    synth.speak(utterance);
    hooks.onStart?.();
  });
}

/**
 * Build the Play action for `dialog({ actions: [...] })`.
 *
 * The button toggles: a second press stops playback. It also stops when the
 * quote changes or the dialog closes, so nothing keeps talking about a quote
 * that is no longer on screen.
 *
 * @param {object} [options]
 * @param {string} [options.label='Play']
 * @param {string} [options.busyLabel='Loading…']
 * @param {string} [options.stopLabel='Stop']
 * @param {() => Promise<void>} [options.onMissingKey] Called before the first
 *        playback when no key is configured — the Settings dialog hooks in here
 *        to offer a one-time paste. Whatever it does, playback continues
 *        afterwards, on the browser voice if still no key.
 * @returns {object} an action object the dialog understands
 */
export function playAction(options = {}) {
  const labels = options;
  const idle = labels.label ?? 'Play';
  const busy = labels.busyLabel ?? 'Loading…';
  const stopping = labels.stopLabel ?? 'Stop';
  let playing = false;
  let wired = false;

  return {
    label: idle,
    className: 'bq-button--ghost',
    async onClick(dialog, button) {
      // Bind to the dialog the first time it is used, not at construction.
      if (!wired) {
        wired = true;
        const reset = () => {
          stop();
          playing = false;
          button.textContent = idle;
        };
        dialog.on('quote', reset);
        dialog.on('close', reset);
      }

      if (playing) {
        stop();
        playing = false;
        button.textContent = idle;
        return;
      }

      const quote = dialog.quote;
      if (!quote) return;

      // Offer the key prompt before the first playback, not on every press.
      if (!isConfigured() && options.onMissingKey) {
        try {
          await options.onMissingKey();
        } catch {
          /* the visitor dismissed it — carry on with the browser voice */
        }
      }

      playing = true;
      button.textContent = busy;
      button.disabled = true;

      try {
        await speak(toSpeakable(quote), {
          onStart: () => {
            button.disabled = false;
            button.textContent = stopping;
          }
        });
      } catch (error) {
        console.error('[speech]', error);
        button.textContent = 'Unavailable';
        button.title = error.message; // hover to see what the API objected to
        setTimeout(() => {
          button.textContent = idle;
          button.removeAttribute('title');
        }, 2500);
      } finally {
        playing = false;
        button.disabled = false;
        if (button.textContent === stopping) button.textContent = idle;
      }
    }
  };
}
