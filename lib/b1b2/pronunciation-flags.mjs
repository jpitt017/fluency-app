/**
 * "Words that were hard to understand" — intelligibility flags, never a
 * pronunciation score.
 *
 * Only a low-confidence word actually present in the transcript is a signal.
 * Missing target phrases are never evidence of a sound error.
 * Confidence comes from:
 *
 *   1. word-level confidence — a word inside a low-confidence span of the
 *      Whisper verbose result (`exp(avg_logprob)` per segment, or an explicit
 *      per-word probability when the provider sends one);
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

/** The most unclear words kept with a take, for the comparison with try 2. */
const MAX_UNCLEAR_WORDS = 20;

function lowConfidenceWords(result, transcript, excludeWords) {
  const exclude = new Set(
    Array.from(excludeWords ?? [], (word) => normalizeWord(word)).filter(Boolean),
  );
  const inTranscript = new Set((String(transcript).match(/[a-z'-]+/gi) ?? []).map(normalizeWord));
  const candidates = [];
  for (const entry of wordConfidences(result)) {
    const normalized = normalizeWord(entry.word);
    if (!isFlaggableWord(normalized)) continue;
    if (exclude.has(normalized) || !inTranscript.has(normalized)) continue;
    if (entry.confidence === null || entry.confidence >= LOW_CONFIDENCE) continue;
    if (candidates.some((item) => item.word === normalized)) continue;
    candidates.push({ word: normalized, confidence: entry.confidence });
  }
  return candidates.sort((a, b) => a.confidence - b.confidence);
}

/**
 * Task 49 (4.1): the words of one recording that the transcript may have
 * misheard. One recording is not evidence of a pronunciation problem, so these
 * words are never shown: they are left out of the sound tips and saved with try
 * 1, to compare with try 2.
 */
export function unclearWords({ result, transcript, excludeWords = [] } = {}) {
  return lowConfidenceWords(result, transcript, excludeWords).slice(0, MAX_UNCLEAR_WORDS).map((item) => item.word);
}

/**
 * Flag at most three words that were hard to understand on BOTH tries.
 *
 * Without `firstTryUnclear` (a first try, a practice recording, or a try 1
 * saved before task 49) nothing is flagged: the transcript may be wrong.
 *
 * @param {object} params
 * @param {unknown} params.result Verbose transcription result (words + segments).
 * @param {string} params.transcript The cleaned transcript.
 * @param {string[]} [params.keyPhrases] The task's key words/phrases.
 * @param {Iterable<string>} [params.excludeWords] ASR-repaired words — never flagged.
 * @param {(word: string, text?: string) => string | null} params.ipaLookup Authored British IPA; `text` is the whole transcript.
 * @param {Iterable<string>} [params.firstTryUnclear] `unclearWords()` of try 1.
 * @param {number} [params.max]
 * @returns {Array<{ word: string, ipa: string, audioUrl: string | null, reason: 'confidence' | 'keyPhrase', phrase?: string }>}
 */
export function flagHardWords(params) {
  const {
    result,
    transcript,
    excludeWords = [],
    ipaLookup,
    firstTryUnclear = [],
    max = MAX_HARD_WORDS,
  } = params ?? {};
  if (typeof ipaLookup !== 'function') return [];
  const onFirstTry = new Set(Array.from(firstTryUnclear ?? [], (word) => normalizeWord(word)).filter(Boolean));
  if (!onFirstTry.size) return [];
  // Missing key phrases are content omissions, not evidence of pronunciation.
  const chosen = lowConfidenceWords(result, transcript, excludeWords)
    .filter((item) => onFirstTry.has(item.word))
    .slice(0, max);
  const flagged = [];
  for (const candidate of chosen) {
    const ipa = ipaLookup(candidate.word, String(transcript));
    if (!ipa) continue; // Every flagged word must carry authored British IPA.
    flagged.push({
      word: candidate.word,
      sentence: String(transcript).split(/(?<=[.!?])\s+/).find((sentence) => (sentence.toLowerCase().match(/[a-z'-]+/g) ?? []).includes(candidate.word)) ?? '',
      ipa,
      audioUrl: null,
      reason: 'confidence',
    });
    if (flagged.length >= max) break;
  }
  return flagged;
}
