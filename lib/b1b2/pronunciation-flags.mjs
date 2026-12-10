/**
 * "Words that were hard to understand" — intelligibility flags, never a
 * pronunciation score.
 *
 * Two honest signals, both already in the transcription result or in the
 * task's own key phrases:
 *
 *   1. word-level confidence — a word inside a low-confidence span of the
 *      Whisper verbose result (`exp(avg_logprob)` per segment, or an explicit
 *      per-word probability when the provider sends one);
 *   2. a key phrase that did not come through — a content word from the
 *      task's key words/phrases that is missing from the transcript.
 *
 * What is never used: accent, speed, pauses, or any teacher judgement. A
 * word the learner said clearly is never flagged, whatever the accent sounds
 * like. At most `MAX_HARD_WORDS` words are returned, each with British IPA
 * (stress marked) from the authored course content — a word with no authored
 * IPA is skipped rather than shown without it.
 *
 * Plain `.mjs` so unit tests import it with no build step.
 */
import { NEVER_FLAG_WORDS, wordConfidences } from './verbatim-transcription.mjs';

/** The cap the learner sees: at most three words. */
export const MAX_HARD_WORDS = 3;

/**
 * Words below this confidence are candidates. Whisper segment
 * `avg_logprob` of about -0.8 maps here (exp(-0.8) ≈ 0.45); anything more
 * confident is left alone.
 */
export const LOW_CONFIDENCE = 0.45;

const CONTENT_MIN_LENGTH = 3;

function normalizeWord(word) {
  return String(word ?? '')
    .replace(/[’]/g, "'")
    .toLowerCase()
    .replace(/[^a-z'-]/g, '');
}

function isFlaggableWord(word) {
  const normalized = normalizeWord(word);
  if (normalized.length < CONTENT_MIN_LENGTH) return false;
  if (NEVER_FLAG_WORDS.has(normalized)) return false;
  return true;
}

/** Content words of a key phrase, in order (glue words dropped). */
function contentWordsOf(phrase) {
  return String(phrase ?? '')
    .split(/\s+/)
    .map(normalizeWord)
    .filter(isFlaggableWord);
}

function transcriptWordSet(transcript) {
  const set = new Set();
  for (const raw of String(transcript ?? '').match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) ?? []) {
    const normalized = normalizeWord(raw);
    if (!normalized) continue;
    set.add(normalized);
    // Light inflection tolerance: "friends" matches "friend", "went" is kept
    // as its own word (irregulars are not stemmed).
    if (normalized.endsWith('s') && normalized.length > 3) set.add(normalized.slice(0, -1));
    if (normalized.endsWith('es') && normalized.length > 4) set.add(normalized.slice(0, -2));
    if (normalized.endsWith('ed') && normalized.length > 4) {
      set.add(normalized.slice(0, -2));
      set.add(normalized.slice(0, -1));
    }
    if (normalized.endsWith('ing') && normalized.length > 5) set.add(normalized.slice(0, -3));
  }
  return set;
}

/**
 * Flag at most three words that were hard to understand.
 *
 * @param {object} params
 * @param {unknown} params.result Verbose transcription result (words + segments).
 * @param {string} params.transcript The cleaned transcript.
 * @param {string[]} [params.keyPhrases] The task's key words/phrases.
 * @param {Iterable<string>} [params.excludeWords] ASR-repaired words — never flagged.
 * @param {(word: string) => string | null} params.ipaLookup Authored British IPA.
 * @param {number} [params.max]
 * @returns {Array<{ word: string, ipa: string, audioUrl: string | null, reason: 'confidence' | 'keyPhrase', phrase?: string }>}
 */
export function flagHardWords(params) {
  const {
    result,
    transcript,
    keyPhrases = [],
    excludeWords = [],
    ipaLookup,
    max = MAX_HARD_WORDS,
  } = params ?? {};
  if (typeof ipaLookup !== 'function') return [];
  const exclude = new Set(
    Array.from(excludeWords ?? [], (word) => normalizeWord(word)).filter(Boolean),
  );
  const inTranscript = transcriptWordSet(transcript);
  const candidates = [];

  // Signal 1: low word-level confidence, cheapest first.
  for (const entry of wordConfidences(result)) {
    const normalized = normalizeWord(entry.word);
    if (!isFlaggableWord(normalized)) continue;
    if (exclude.has(normalized)) continue;
    if (entry.confidence === null || entry.confidence >= LOW_CONFIDENCE) continue;
    if (candidates.some((item) => item.word === normalized)) continue;
    candidates.push({
      word: normalized,
      confidence: entry.confidence,
      reason: 'confidence',
    });
  }
  candidates.sort((a, b) => a.confidence - b.confidence);

  // Signal 2: a key phrase content word that is missing from the transcript.
  const phraseCandidates = [];
  for (const phrase of keyPhrases) {
    const words = contentWordsOf(phrase);
    if (!words.length) continue;
    const missing = words.filter((word) => !inTranscript.has(word));
    if (!missing.length) continue;
    // The most specific missing word: the longest one.
    const word = [...missing].sort((a, b) => b.length - a.length)[0];
    if (exclude.has(word)) continue;
    if (candidates.some((item) => item.word === word)) continue;
    if (phraseCandidates.some((item) => item.word === word)) continue;
    phraseCandidates.push({ word, reason: 'keyPhrase', phrase: String(phrase) });
  }

  const chosen = [...candidates, ...phraseCandidates].slice(0, max);
  const flagged = [];
  for (const candidate of chosen) {
    const ipa = ipaLookup(candidate.word);
    if (!ipa) continue; // Every flagged word must carry authored British IPA.
    flagged.push({
      word: candidate.word,
      ipa,
      audioUrl: null,
      reason: candidate.reason,
      ...(candidate.phrase ? { phrase: candidate.phrase } : {}),
    });
    if (flagged.length >= max) break;
  }
  return flagged;
}
