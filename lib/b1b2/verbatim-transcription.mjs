/**
 * Verbatim speech-to-text for learner recordings.
 *
 * The transcript is the learner's own words. Grammar clean-up at the
 * transcription layer would destroy the errors the speaking feedback has to
 * show ("he go", "I have went", "more better"), so every provider setting
 * here keeps the recording exactly as spoken:
 *
 *   - `prompt`      tells the model to transcribe verbatim — keep false
 *                   starts, repeated words and fillers, never correct the
 *                   grammar, sentence breaks only, no commentary;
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

/** The verbatim instruction sent with every learner recording. */
export const VERBATIM_PROMPT =
  'Verbatim English transcription. Write exactly what was said, keeping false starts, repeated words and fillers such as um, er, like and you know. Never correct the grammar or tidy the wording — keep forms such as "he go", "I have went" and "more better" exactly as spoken. Use sentence breaks only. Do not add commentary.';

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
