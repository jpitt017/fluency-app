/**
 * Task 46 · items 2–4: the transcription settings compared on the owner's
 * S1–S4 readings. TEST ONLY — nothing here is imported by the app; the app's
 * provider and settings stay in lib/b1b2/verbatim-transcription.mjs.
 *
 * Every function takes its client / fetch as an argument so the unit test can
 * exercise it without a network or a key. No key is ever logged: errors carry
 * only an HTTP status and the provider's error code.
 */
import { TRANSCRIPTION_SETTINGS } from '../../lib/b1b2/verbatim-transcription.mjs';

export const PRICES_CHECKED = '18 December 2026';

/**
 * List prices (USD). Sources:
 *  - Groq: https://groq.com/pricing — whisper-large-v3-turbo $0.04/hour,
 *    whisper-large-v3 $0.111/hour, billed at least 10 s per request.
 *  - Gemini: https://ai.google.dev/gemini-api/docs/pricing — paid tier.
 *    gemini-3.5-flash-lite: $0.30 / 1M input tokens (text, image, video AND
 *    audio — no separate audio line), $2.50 / 1M output.
 *    gemini-3.8-flash: $0.75 / 1M input, $3.75 / 1M output through
 *    31 Dec 2026, then $1.50 / $7.50 from 1 Jan 2027; no separate audio input
 *    line was found, so the input price is assumed for audio (unconfirmed).
 *    The 2027 price is used for the monthly estimate (the going rate).
 *    Audio is counted at 25 tokens per second; the eval uses the token counts
 *    the API returns, not that figure.
 */
export const PRICES = {
  'whisper-large-v3-turbo': { perHour: 0.04, minSeconds: 10 },
  'whisper-large-v3': { perHour: 0.111, minSeconds: 10 },
  'gemini-3.5-flash-lite': { inputPerM: 0.30, audioPerM: 0.30, outputPerM: 2.50 },
  'gemini-3.8-flash': { inputPerM: 1.50, audioPerM: 1.50, outputPerM: 7.50, note: 'introductory $0.75/$3.75 until 31 Dec 2026; audio input price assumed = input price' },
};

/** 20 minutes of speaking a week → seconds a month (52 weeks / 12). */
export const SECONDS_PER_LEARNER_MONTH = 20 * 60 * 52 / 12;

/** Task 46 · item 3: the strict verbatim instruction. */
export const GEMINI_STRICT_INSTRUCTION = [
  'You are a verbatim transcriber for an English course. The speaker is a learner of English.',
  'Transcribe exactly what the speaker says, word for word.',
  'Keep every grammar, vocabulary and word-form mistake exactly as spoken (for example "he go", "every days", "we can swimming", "you works").',
  'Never correct, complete or improve anything: do not fix grammar, tense, agreement, plurals, articles or word choice, and do not add missing words.',
  'Keep repetitions and self-corrections as spoken.',
  'Leave out hesitation fillers such as "um", "uh" and "er".',
  'Output only the transcript: no title, no notes, no quotation marks, no explanation.',
].join('\n');
export const GEMINI_STRICT_USER = 'Transcribe this recording exactly, word for word.';
/** The variant without the strict instruction, to show the risk. */
export const GEMINI_PLAIN_USER = 'Transcribe this audio.';

export const SETTINGS = [
  { id: 'turbo', label: 'Groq whisper-large-v3-turbo + task-42 prompt (current app)', kind: 'groq', model: 'whisper-large-v3-turbo' },
  { id: 'large-v3', label: 'Groq whisper-large-v3 + task-42 prompt', kind: 'groq', model: 'whisper-large-v3' },
  { id: 'gemini-lite-strict', label: 'Gemini 3.5 Flash-Lite, strict instruction', kind: 'gemini', model: 'gemini-3.5-flash-lite', strict: true },
  { id: 'gemini-flash-strict', label: 'Gemini 3.8 Flash, strict instruction', kind: 'gemini', model: 'gemini-3.8-flash', strict: true },
  { id: 'gemini-lite-plain', label: 'Gemini 3.5 Flash-Lite, NO strict instruction (risk check)', kind: 'gemini', model: 'gemini-3.5-flash-lite', strict: false },
];

const MIME = { '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.mp3': 'audio/mp3', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.webm': 'audio/webm', '.aac': 'audio/aac' };
export function mimeFor(extension) {
  return MIME[String(extension).toLowerCase()] ?? 'application/octet-stream';
}

/** Groq Whisper with the app's verbatim settings; only the model may differ. */
export async function transcribeGroq(groq, file, model) {
  const result = await groq.audio.transcriptions.create({
    file,
    ...TRANSCRIPTION_SETTINGS,
    model,
    timestamp_granularities: [...TRANSCRIPTION_SETTINGS.timestamp_granularities],
  });
  return { text: String(result?.text ?? '').trim(), duration: Number(result?.duration) || null };
}

/** The generateContent body: audio inline, temperature 0. */
export function geminiRequestBody({ audioBase64, mimeType, strict, thinking = true }) {
  const body = {
    // Task 47: never kept in the project's AI Studio request logs.
    store: false,
    contents: [{ role: 'user', parts: [{ inline_data: { mime_type: mimeType, data: audioBase64 } }, { text: strict ? GEMINI_STRICT_USER : GEMINI_PLAIN_USER }] }],
    generationConfig: { temperature: 0 },
  };
  if (strict) body.systemInstruction = { parts: [{ text: GEMINI_STRICT_INSTRUCTION }] };
  // Gemini 3 models think by default; transcription needs none of it, and
  // thoughts are billed as output and add latency. Dropped if refused.
  if (thinking) body.generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
  return body;
}

/** Text and token usage from a generateContent response. */
export function parseGeminiResponse(payload) {
  const parts = payload?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.filter((part) => !part.thought && typeof part.text === 'string').map((part) => part.text).join('').trim();
  const usage = payload?.usageMetadata ?? {};
  const byModality = Object.fromEntries((usage.promptTokensDetails ?? []).map((d) => [d.modality, d.tokenCount]));
  return {
    text,
    finishReason: payload?.candidates?.[0]?.finishReason ?? null,
    usage: {
      audioTokens: byModality.AUDIO ?? 0,
      textInputTokens: byModality.TEXT ?? Math.max(0, (usage.promptTokenCount ?? 0) - (byModality.AUDIO ?? 0)),
      outputTokens: usage.candidatesTokenCount ?? 0,
      thoughtTokens: usage.thoughtsTokenCount ?? 0,
    },
    modelVersion: payload?.modelVersion ?? null,
  };
}

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

/**
 * One Gemini transcription. `fetchImpl` is injected; a 400 that names the
 * thinking config is retried once without it. Throws an Error carrying only
 * `status` and the provider's error `code` (never the key or the body).
 */
export async function transcribeGemini(fetchImpl, { apiKey, model, audioBase64, mimeType, strict, timeoutMs = 60000 }) {
  let thinking = true;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(`${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(geminiRequestBody({ audioBase64, mimeType, strict, thinking })),
        signal: controller.signal,
      });
    } catch (error) {
      throw Object.assign(new Error(error?.name === 'AbortError' ? 'timeout' : 'network error'), { status: 0 });
    } finally {
      clearTimeout(timer);
    }
    let payload = null;
    try { payload = await response.json(); } catch { payload = null; }
    if (response.ok) return { ...parseGeminiResponse(payload), thinkingConfig: thinking ? 'minimal' : 'default' };
    const message = String(payload?.error?.message ?? '');
    if (response.status === 400 && thinking && /think/i.test(message)) { thinking = false; continue; }
    throw Object.assign(new Error(`Gemini ${response.status} ${payload?.error?.status ?? ''}`.trim()), { status: response.status, code: payload?.error?.status ?? null });
  }
  throw new Error('unreachable');
}

/** Model ids the key can call that support generateContent (names only). */
export async function listGeminiModels(fetchImpl, apiKey) {
  const response = await fetchImpl(`${GEMINI_BASE}/models?pageSize=1000`, { headers: { 'x-goog-api-key': apiKey } });
  if (!response.ok) return [];
  const payload = await response.json();
  return (payload?.models ?? [])
    .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m) => String(m.name).replace(/^models\//, ''));
}

/**
 * The model id to call: the requested one if listed; else the newest listed
 * id that starts with it (e.g. a `-preview` suffix); else the requested id
 * (the call then reports the error).
 */
export function resolveModel(requested, available) {
  if (!available.length || available.includes(requested)) return requested;
  const close = available.filter((id) => id.startsWith(requested)).sort();
  return close.at(-1) ?? requested;
}

/** USD for one call. */
export function callCost(model, { seconds = 0, usage = null } = {}) {
  const price = PRICES[model];
  if (!price) return null;
  if (price.perHour) return (Math.max(seconds, price.minSeconds) / 3600) * price.perHour;
  if (!usage) return null;
  return (usage.audioTokens * price.audioPerM + usage.textInputTokens * price.inputPerM + (usage.outputTokens + usage.thoughtTokens) * price.outputPerM) / 1e6;
}
