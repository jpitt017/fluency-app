/**
 * Verbatim speech-to-text for learner recordings.
 *
 * The transcript is the learner's own words. Grammar clean-up at the
 * transcription layer would destroy the errors the speaking feedback has to
 * show ("he go", "I have went", "more better"), so every provider setting
 * here keeps the recording exactly as spoken:
 *
 *   - `prompt`      gives Whisper example-style context (fillers and common
 *                   learner forms) so it keeps the recording verbatim; it
 *                   contains NO instruction sentences because silent/short
 *                   clips can echo the prompt back as a fake transcript (B3);
 *   - `response_format: 'verbose_json'` returns word and segment timing plus
 *                   per-segment `avg_logprob`, which is the confidence signal
 *                   the pronunciation flags use;
 *   - `timestamp_granularities: ['word', 'segment']` asks for word-level
 *                   timing so a low-confidence span can name the exact word;
 *   - `language: 'en'` keeps British/English decoding without rewriting the
 *                   wording;
 *   - `temperature: 0` keeps the output deterministic for the same clip.
 *
 * The full rationale and the provider contract live in
 * `docs/SPEAKING_TRANSCRIPTION.md`. Nothing in this module edits the
 * transcript text itself — `sanitizeLearnerText` only strips control
 * characters and escapes markup, and `cleanTranscriptionArtifacts` only
 * repairs known speech-to-text homophones ("TV stroke podcast").
 */

/**
 * The verbatim prompt sent with every learner recording.
 *
 * Whisper reads the prompt as the transcript that came *before* the clip and
 * copies its style. A prompt full of learner errors therefore makes Whisper
 * write the learner's errors down instead of quietly fixing them (task 42 ·
 * item 1). It is written, not instructed: no instruction sentences (a silent
 * clip can echo an instruction back as a fake transcript, task 34 · B3).
 *
 * It covers the error shapes Whisper was seen fixing (missing -s, a dropped
 * auxiliary, "to" after a modal, a wrong -ing, a missing "to", a doubled
 * article, a plural noun left singular, a repeated word), with DIFFERENT words
 * from the course scripts so it never puts a learner's exact phrase in their
 * mouth. The fillers keep Whisper in verbatim mode; `cleanSpokenVersion`
 * removes them from Better, so they never reach a learner's corrected text.
 * About 75 tokens, under Groq's 224-token prompt limit.
 */
export const VERBATIM_PROMPT =
  "Um, er, so I, I think. He go to the shop on Mondays. I have went there before. It was more better. She don't like it. We going there tomorrow. You can to park here. They was playing football with three friend. My sister always are cooking for the the family. I want that he help me. You should taking a coat. We have wash the car.";

/**
 * The provider settings every learner-recording transcription must use.
 * Frozen so a route cannot drop a field by accident; the unit test pins
 * each key.
 */
export const TRANSCRIPTION_SETTINGS = Object.freeze({
  model: 'whisper-large-v3-turbo',
  language: 'en',
  prompt: VERBATIM_PROMPT,
  response_format: 'verbose_json',
  timestamp_granularities: Object.freeze(['word', 'segment']),
  temperature: 0,
});

/**
 * Transcribe one learner recording with the verbatim settings.
 * Returns the provider's verbose result (`text`, `words`, `segments`,
 * `duration`); the caller reads `.text` and never rewrites it.
 */
export async function transcribeVerbatim(groq, file) {
  if (!groq?.audio?.transcriptions?.create) {
    throw new Error('Speech service is not configured.');
  }
  return groq.audio.transcriptions.create({
    file,
    ...TRANSCRIPTION_SETTINGS,
    timestamp_granularities: [...TRANSCRIPTION_SETTINGS.timestamp_granularities],
  });
}

/**
 * Task 47 · item 2: Gemini 3.5 Flash-Lite as a verbatim transcriber.
 *
 * Gemini is only safe with the strict instruction below: without it, task 46
 * saw a whole 52-second recording come back as a bare `<noise>` tag in 2 of 3
 * runs. `tests/unit/task47-gemini-transcription.test.mjs` pins the text line
 * by line, so a weakened instruction fails CI instead of failing learners.
 *
 * Task 46's instruction, plus: British spelling; numbers and times written as
 * spoken; repetitions and self-corrections kept. Model id: stable (GA)
 * `gemini-3.5-flash-lite` — never a `-preview` model in production.
 */
export const GEMINI_TRANSCRIPTION_MODEL = 'gemini-3.5-flash-lite';

export const GEMINI_VERBATIM_INSTRUCTION = [
  'You are a verbatim transcriber for an English course. The speaker is a learner of English.',
  'Transcribe exactly what the speaker says, word for word.',
  'Keep every grammar, vocabulary and word-form mistake exactly as spoken (for example "he go", "every days", "we can swimming", "you works").',
  'Never correct, complete or improve anything: do not fix grammar, tense, agreement, plurals, articles or word choice, and do not add missing words.',
  'Keep repetitions and self-corrections as spoken (for example "I go, I went").',
  'Use British spelling (for example "colour", "neighbour", "realise").',
  'Write numbers and times as words, the way they were said (for example "ten o\'clock", "eight", "half past six"), never as digits such as "10:00" or "8".',
  'Leave out hesitation fillers such as "um", "uh", "erm" and "er".',
  'Output only the transcript: no title, no notes, no tags, no quotation marks, no explanation.',
].join('\n');

export const GEMINI_VERBATIM_USER = 'Transcribe this recording exactly, word for word.';

/** The request settings; frozen and pinned by the unit test. */
export const GEMINI_TRANSCRIPTION_SETTINGS = Object.freeze({
  model: GEMINI_TRANSCRIPTION_MODEL,
  temperature: 0,
  thinkingLevel: 'minimal',
});

const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Gemini's MIME type for a learner recording (codec parameters dropped). */
export function geminiMimeType(file) {
  const type = String(file?.type ?? '').split(';')[0].trim().toLowerCase();
  if (type === 'audio/x-m4a' || type === 'audio/m4a') return 'audio/mp4';
  if (type.startsWith('audio/') || type.startsWith('video/')) return type;
  const name = String(file?.name ?? '').toLowerCase();
  if (name.endsWith('.m4a') || name.endsWith('.mp4')) return 'audio/mp4';
  if (name.endsWith('.ogg')) return 'audio/ogg';
  if (name.endsWith('.mp3')) return 'audio/mp3';
  if (name.endsWith('.wav')) return 'audio/wav';
  return 'audio/webm';
}

/**
 * The generateContent body: audio inline, temperature 0, minimal thinking,
 * and `store: false` on EVERY request — the request-level setting overrides
 * the AI Studio project's "API request storage"/logging switch, so learner
 * audio and transcripts are never kept in our project's logs even if that
 * switch is turned back on (new paid projects store by default). Pinned by
 * tests/unit/task47-gemini-transcription.test.mjs.
 */
export function geminiTranscriptionBody({ audioBase64, mimeType }) {
  return {
    store: false,
    systemInstruction: { parts: [{ text: GEMINI_VERBATIM_INSTRUCTION }] },
    contents: [{
      role: 'user',
      parts: [
        { inline_data: { mime_type: mimeType, data: audioBase64 } },
        { text: GEMINI_VERBATIM_USER },
      ],
    }],
    generationConfig: {
      temperature: GEMINI_TRANSCRIPTION_SETTINGS.temperature,
      thinkingConfig: { thinkingLevel: GEMINI_TRANSCRIPTION_SETTINGS.thinkingLevel },
    },
  };
}

async function fileToBase64(file) {
  if (typeof file?.arrayBuffer === 'function') return Buffer.from(await file.arrayBuffer()).toString('base64');
  if (file instanceof Uint8Array) return Buffer.from(file).toString('base64');
  throw new Error('Unreadable recording');
}

/**
 * One Gemini transcription. Returns `{ text, finishReason, usage }` with the
 * raw model text (not yet normalised). Errors carry only a short `reason`
 * (`no_key`, `timeout`, `network`, `http_<status>`) — never the key, the
 * audio or the response body.
 *
 * @param {{ apiKey?: string, file: Blob | File, fetchImpl?: typeof fetch, signal?: AbortSignal }} params
 */
export async function transcribeGemini({ apiKey, file, fetchImpl = globalThis.fetch, signal } = {}) {
  if (!apiKey) throw Object.assign(new Error('Gemini is not configured'), { reason: 'no_key' });
  const body = geminiTranscriptionBody({ audioBase64: await fileToBase64(file), mimeType: geminiMimeType(file) });
  let response;
  try {
    response = await fetchImpl(`${GEMINI_ENDPOINT}/${GEMINI_TRANSCRIPTION_MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    const aborted = error?.name === 'AbortError' || signal?.aborted;
    throw Object.assign(new Error(aborted ? 'Gemini timed out' : 'Gemini unreachable'), { reason: aborted ? 'timeout' : 'network' });
  }
  let payload = null;
  try { payload = await response.json(); } catch { payload = null; }
  if (!response.ok) {
    throw Object.assign(new Error(`Gemini HTTP ${response.status}`), { reason: `http_${response.status}` });
  }
  const candidate = payload?.candidates?.[0];
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  const text = parts.filter((part) => !part?.thought && typeof part?.text === 'string').map((part) => part.text).join('').trim();
  const usage = payload?.usageMetadata ?? {};
  return {
    text,
    finishReason: candidate?.finishReason ?? null,
    usage: {
      inputTokens: Number(usage.promptTokenCount) || 0,
      outputTokens: Number(usage.candidatesTokenCount) || 0,
      thoughtTokens: Number(usage.thoughtsTokenCount) || 0,
    },
  };
}

/** A transcript that is nothing but tags such as `<noise>` or `[inaudible]`. */
export function isBareTag(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return true;
  return !raw.replace(/<[^>]{0,40}>|\[[^\]]{0,40}\]|\((?:inaudible|noise|silence|music|unclear|laughs?|coughs?)\)/gi, '').replace(/[\s.,!?…"'“”‘’-]+/g, '');
}

/**
 * Task 47 · item 6: tidy Gemini's text without touching the learner's words.
 * Strips tags (`<noise>`, `[inaudible]`, `(laughs)`), wrapping quotation
 * marks and runs of whitespace. Spelling, numbers and grammar are left
 * exactly as Gemini wrote them: the instruction asks for British spelling and
 * spoken numbers, and the feedback step ignores clock-format differences
 * (`speaking-corrections.mjs`, `isFormatOnlyChange`).
 */
export function normaliseGeminiTranscript(text) {
  return String(text ?? '')
    .replace(/<[^>]{0,40}>|\[[^\]]{0,40}\]|\((?:inaudible|noise|silence|music|unclear|laughs?|coughs?)\)/gi, ' ')
    .replace(/^\s*["“”]+|["“”]+\s*$/g, '')
    .replace(/[ \t]*\n+[ \t]*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    .trim();
}

/** Remove only a complete spoken start cue at the start of a long turn. */
export function stripLeadingCountdown(text) {
  return String(text ?? '').replace(/^\s*(?:(?:three|3)[\s,.!?-]+)?(?:two|2)[\s,.!?-]+(?:one|1)[\s,.!?-]+go\b[\s,.!?-]*/i, '').trim();
}

/** The transcript text from a verbose result, never rewritten. */
export function verbatimText(result) {
  return String(result?.text ?? '').trim();
}

/** Words a low-confidence flag must never pick up: fillers and glue words. */
const NEVER_FLAG = new Set([
  'um', 'uh', 'erm', 'er', 'ah', 'eh', 'mm', 'hmm', 'mhm',
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'than', 'so',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'as', 'by', 'from', 'into',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am',
  'i', 'you', 'we', 'he', 'she', 'it', 'they', 'me', 'him', 'her', 'us', 'them',
  'my', 'your', 'his', 'its', 'our', 'their', 'this', 'that', 'these', 'those',
  'not', 'no', 'do', 'does', 'did', 'have', 'has', 'had', 'will', 'would',
  'can', 'could', 'should', 'must', 'there', 'here', 'what', 'when', 'where',
  'who', 'which', 'how', 'why', 'very', 'just', 'also', 'about', 'would',
]);

/**
 * Word-level confidence from a verbose transcription result.
 *
 * Prefers an explicit per-word probability when the provider sends one,
 * otherwise maps each word's midpoint to its segment and uses
 * `exp(avg_logprob)` — the segment's own confidence. Returns `[]` when the
 * result carries no confidence data at all (never guesses).
 *
 * @returns {Array<{ word: string, start: number, end: number, confidence: number | null }>}
 */
export function wordConfidences(result) {
  const rawWords = Array.isArray(result?.words) ? result.words : [];
  if (!rawWords.length) return [];
  const segments = (Array.isArray(result?.segments) ? result.segments : [])
    .filter((segment) => segment
      && Number.isFinite(segment.start)
      && Number.isFinite(segment.end)
      && typeof segment.avg_logprob === 'number');
  return rawWords
    .filter((entry) => entry && typeof entry.word === 'string' && entry.word.trim())
    .map((entry) => {
      const start = Number(entry.start);
      const end = Number(entry.end);
      let confidence = null;
      if (typeof entry.probability === 'number' && Number.isFinite(entry.probability)) {
        confidence = Math.max(0, Math.min(1, entry.probability));
      } else if (Number.isFinite(start) && Number.isFinite(end)) {
        const midpoint = (start + end) / 2;
        const segment = segments.find((item) => midpoint >= item.start && midpoint <= item.end)
          ?? segments.find((item) => Math.abs(item.start - midpoint) <= 1);
        if (segment) confidence = Math.max(0, Math.min(1, Math.exp(segment.avg_logprob)));
      }
      return {
        word: entry.word.trim(),
        start: Number.isFinite(start) ? start : 0,
        end: Number.isFinite(end) ? end : 0,
        confidence,
      };
    });
}

export { NEVER_FLAG as NEVER_FLAG_WORDS };

/** Known Whisper silence/echo hallucinations and old prompt instruction fragments. */
const PROMPT_ECHO_PHRASES = [
  'do not add commentary',
  'use sentence breaks only',
  'never correct the grammar',
  'write exactly what was said',
  'verbatim english transcription',
  'thank you for watching',
  'thanks for watching',
  'thank you.',
  'thanks for watching.',
  // The task-34 prompt's opening line, kept so an echo of it stays caught.
  'um er like you know',
];

function normalizeEchoText(text) {
  return String(text ?? '').trim().toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ');
}

function echoWords(text) {
  return normalizeEchoText(text).match(/[a-z0-9']+/g) ?? [];
}

/**
 * True when a Whisper result is not usable learner speech: empty, too short to
 * be real speech, or an echo/overlap of the transcription prompt (B1/B2/B3).
 * Silent or very-short clips can make Whisper return the prompt text (e.g.
 * "Do not add commentary.") which must never become a learner turn.
 */
export function isPromptEchoTranscript(text, prompt = VERBATIM_PROMPT) {
  const normalized = normalizeEchoText(text);
  if (!normalized) return { echo: true, reason: 'empty' };
  const words = echoWords(normalized);
  // Very short with no real speech (filler-only or 1-2 tokens).
  const fillerOnly = words.length > 0 && words.every((w) => NEVER_FLAG.has(w));
  if (words.length < 2 || fillerOnly) return { echo: true, reason: 'too_short' };

  const plain = normalized.replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (const phrase of PROMPT_ECHO_PHRASES) {
    const p = normalizeEchoText(phrase);
    if (plain === p || plain.includes(p)) return { echo: true, reason: 'prompt_echo' };
  }

  // Match/overlap any sentence of the transcription prompt.
  const promptSentences = String(prompt ?? '')
    .split(/[.!?]+/)
    .map((s) => normalizeEchoText(s).replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 3);
  for (const sentence of promptSentences) {
    if (!sentence) continue;
    if (plain === sentence) return { echo: true, reason: 'prompt_echo' };
    // Overlap: transcript is the prompt sentence (or vice versa) allowing for
    // a short transcript that is mostly the prompt content.
    if (words.length <= 12 && (plain.includes(sentence) || sentence.includes(plain))) {
      return { echo: true, reason: 'prompt_overlap' };
    }
  }
  return { echo: false, reason: null };
}

/** Convenience boolean for callers that just need the gate. */
export function isUnusableTranscript(text, prompt = VERBATIM_PROMPT) {
  return isPromptEchoTranscript(text, prompt).echo;
}
