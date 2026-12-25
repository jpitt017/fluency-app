/**
 * Task 47 · items 3–5: the ONE function every learner recording goes through
 * (`/api/speaking/evaluate`, `/api/week/speaking/check`,
 * `/api/speaking/part3/turn`, `lib/b1b2/transcription.ts`), so all 32 weeks
 * and every speaking part use the same provider path.
 *
 *   TRANSCRIPTION_PROVIDER=whisper (default) — Groq whisper-large-v3-turbo
 *     with the verbatim prompt, exactly as before task 47.
 *   TRANSCRIPTION_PROVIDER=gemini — Gemini 3.5 Flash-Lite (strict verbatim)
 *     and Whisper turbo in PARALLEL. Gemini's text is the transcript; Whisper's
 *     verbose_json supplies only duration, segments (fluency) and word timings
 *     and confidence, mapped onto Gemini's words where the words match.
 *     Whisper's transcript is the fallback (item 5).
 *
 * The result has the verbose-json shape the routes already read
 * (`text`, `words`, `segments`, `duration`) plus `provider`,
 * `fallbackReason` and `timings`. Logged: provider, reason, timings and word
 * counts — never transcript text, audio or a key.
 *
 * Learner audio goes only to Groq and Google (Gemini API).
 */
import { transcribeGemini, transcribeVerbatim, isBareTag, normaliseGeminiTranscript } from './verbatim-transcription.mjs';

export const TRANSCRIPTION_PROVIDERS = Object.freeze(['whisper', 'gemini']);

/** The configured provider; anything but "gemini" means "whisper". */
export function transcriptionProvider(env = process.env) {
  return String(env?.TRANSCRIPTION_PROVIDER ?? '').trim().toLowerCase() === 'gemini' ? 'gemini' : 'whisper';
}

/** Gemini's budget: 6 s for a clip up to 60 s, scaled for longer clips. */
export const GEMINI_BUDGET_MS = 6000;
/** Never longer than one recording may take on Groq (lib/b1b2/groq-client.ts). */
export const GEMINI_LONGEST_BUDGET_MS = 20_000;
/** Used until Whisper reports the clip's length (or if it never does). */
export const GEMINI_BUDGET_UNKNOWN_LENGTH_MS = 12000;

export function geminiBudgetMs(seconds) {
  const length = Number(seconds);
  if (!Number.isFinite(length) || length <= 0) return GEMINI_BUDGET_UNKNOWN_LENGTH_MS;
  return Math.min(GEMINI_LONGEST_BUDGET_MS, Math.round(GEMINI_BUDGET_MS * Math.max(1, length / 60)));
}

/** Gemini's transcript is "far shorter" than Whisper's below this share of its words. */
export const MIN_WORD_SHARE = 0.6;
/** The share check only applies when Whisper heard at least this many words. */
export const MIN_WORDS_FOR_SHARE_CHECK = 5;

export const FALLBACK_REASONS = Object.freeze([
  'no_key', 'gemini_error', 'timeout', 'empty', 'bare_tag', 'finish_reason', 'too_short',
]);

function normWord(word) {
  return String(word ?? '').toLowerCase().replace(/[’‘`]/g, "'").replace(/[^a-z0-9']/g, '').replace(/^'+|'+$/g, '');
}

export function transcriptWords(text) {
  return (String(text ?? '').match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? []).map(normWord).filter(Boolean);
}

/**
 * Item 4: Whisper's word timings and confidence, mapped onto Gemini's words.
 *
 * A longest-common-subsequence alignment on normalised words. Only words
 * that MATCH carry Whisper's timing and confidence (with Gemini's spelling of
 * the word); a Gemini word Whisper heard differently gets no entry, so it can
 * never be flagged as hard to understand, and a Whisper word Gemini did not
 * write is dropped.
 *
 * @param {string} geminiText
 * @param {Array<{ word: string, start?: number, end?: number, probability?: number }>} whisperWords
 */
export function mapWordConfidences(geminiText, whisperWords) {
  const target = (String(geminiText ?? '').match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? [])
    .map((word) => ({ word, norm: normWord(word) }))
    .filter((item) => item.norm);
  const source = (Array.isArray(whisperWords) ? whisperWords : [])
    .filter((entry) => entry && typeof entry.word === 'string')
    .map((entry) => ({ entry, norm: normWord(entry.word) }))
    .filter((item) => item.norm);
  const n = target.length;
  const m = source.length;
  if (!n || !m) return [];
  // LCS table (clips are short: ≤ a few hundred words each).
  const table = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] = target[i].norm === source[j].norm
        ? table[i + 1][j + 1] + 1
        : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const mapped = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (target[i].norm === source[j].norm) {
      mapped.push({ ...source[j].entry, word: target[i].word });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return mapped;
}

/**
 * Item 5: the reason to fall back to Whisper's transcript, or null to use
 * Gemini's. `gemini` is `{ text, finishReason }` (raw text) or null.
 */
export function geminiFallbackReason(gemini, whisperText) {
  if (!gemini) return 'gemini_error';
  const raw = String(gemini.text ?? '').trim();
  if (!raw) return 'empty';
  if (isBareTag(raw)) return 'bare_tag';
  if (gemini.finishReason !== 'STOP') return 'finish_reason';
  const text = normaliseGeminiTranscript(raw);
  if (!text) return 'empty';
  const whisperCount = transcriptWords(whisperText).length;
  if (whisperCount >= MIN_WORDS_FOR_SHARE_CHECK && transcriptWords(text).length < MIN_WORD_SHARE * whisperCount) {
    return 'too_short';
  }
  return null;
}

function defaultLog(entry) {
  console.info('[transcription]', JSON.stringify(entry));
}

/**
 * Transcribe one learner recording through the configured provider.
 *
 * @param {object} params
 * @param {object} params.groq  Groq client (Whisper turbo).
 * @param {File | Blob} params.file  The recording.
 * @param {Record<string, string | undefined>} [params.env]  Defaults to process.env.
 * @param {typeof fetch} [params.fetchImpl]  For Gemini; injected by tests.
 * @param {(entry: object) => void} [params.log]  Receives counts, timings, provider and reason only.
 * @param {() => number} [params.now]
 * @param {(fn: () => void, ms: number) => unknown} [params.setTimer]
 * @param {(handle: unknown) => void} [params.clearTimer]
 */
export async function transcribeLearnerAudio({
  groq,
  file,
  env = process.env,
  fetchImpl = globalThis.fetch,
  log = defaultLog,
  now = () => performance.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (handle) => clearTimeout(handle),
} = {}) {
  const provider = transcriptionProvider(env);
  const started = now();

  if (provider === 'whisper') {
    const whisper = await transcribeVerbatim(groq, file);
    const whisperMs = Math.round(now() - started);
    log({ provider: 'whisper', configured: 'whisper', reason: null, whisperMs, words: transcriptWords(whisper?.text).length });
    return { ...whisper, provider: 'whisper', fallbackReason: null, timings: { whisperMs, geminiMs: null, totalMs: whisperMs } };
  }

  // Gemini and Whisper in parallel. Gemini gets a budget that starts with the
  // unknown-length allowance and is tightened once Whisper reports duration.
  const apiKey = env?.GEMINI_API_KEY;
  const controller = new AbortController();
  let geminiTimer = null;
  let geminiTimedOut = false;
  const armGeminiTimer = (ms) => {
    if (geminiTimer !== null) clearTimer(geminiTimer);
    geminiTimer = setTimer(() => { geminiTimedOut = true; controller.abort(); }, Math.max(0, ms));
  };

  let geminiMs = null;
  const geminiPromise = apiKey
    ? (armGeminiTimer(GEMINI_BUDGET_UNKNOWN_LENGTH_MS),
      transcribeGemini({ apiKey, file, fetchImpl, signal: controller.signal })
        .then((result) => ({ ok: true, result }), (error) => ({ ok: false, reason: geminiTimedOut ? 'timeout' : (error?.reason === 'timeout' ? 'timeout' : 'gemini_error') }))
        .finally(() => { geminiMs = Math.round(now() - started); if (geminiTimer !== null) clearTimer(geminiTimer); }))
    : Promise.resolve({ ok: false, reason: 'no_key' });

  let whisperMs = null;
  const whisperPromise = transcribeVerbatim(groq, file)
    .then((result) => {
      whisperMs = Math.round(now() - started);
      // Item 5: the budget is measured from the start of the parallel call.
      const budget = geminiBudgetMs(result?.duration);
      if (apiKey && geminiMs === null) armGeminiTimer(budget - (now() - started));
      return { ok: true, result };
    }, (error) => {
      whisperMs = Math.round(now() - started);
      return { ok: false, error };
    });

  const [whisperOutcome, geminiOutcome] = await Promise.all([whisperPromise, geminiPromise]);
  const whisper = whisperOutcome.ok ? whisperOutcome.result : null;
  const whisperText = String(whisper?.text ?? '').trim();
  const reason = geminiOutcome.ok ? geminiFallbackReason(geminiOutcome.result, whisperText) : geminiOutcome.reason;
  const timings = { whisperMs, geminiMs, totalMs: Math.round(now() - started) };
  const usage = geminiOutcome.ok ? geminiOutcome.result.usage : null;

  if (reason === null) {
    const text = normaliseGeminiTranscript(geminiOutcome.result.text);
    const words = whisper ? mapWordConfidences(text, whisper.words) : [];
    log({ provider: 'gemini', configured: 'gemini', reason: null, ...timings, words: transcriptWords(text).length, whisperWords: transcriptWords(whisperText).length, mappedWords: words.length, whisperOk: Boolean(whisper), usage });
    return {
      text,
      words,
      segments: whisper?.segments ?? [],
      duration: whisper?.duration ?? null,
      provider: 'gemini',
      fallbackReason: null,
      timings,
    };
  }

  if (!whisper) {
    log({ provider: 'none', configured: 'gemini', reason, ...timings, whisperOk: false });
    throw whisperOutcome.error ?? new Error('Speech service is not available.');
  }
  log({ provider: 'whisper', configured: 'gemini', reason, ...timings, words: transcriptWords(whisperText).length, usage });
  return { ...whisper, provider: 'whisper', fallbackReason: reason, timings };
}
