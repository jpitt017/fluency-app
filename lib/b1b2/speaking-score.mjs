/**
 * Task 42 · 32: the Grammar and Vocabulary score agrees with the feedback.
 * An answer with no grammar fix left and a wide, B2+ range of words is 5/5:
 * the model must not mark it 4 while finding nothing to correct.
 */
import { isCommonB1B2Word } from './level-guard.mjs';
import { spokenFixesOnly } from './spoken-display.mjs';

const MIN_WORDS = 60;
const MIN_WIDE_WORDS = 4;

/** Distinct lower-case words beyond the common B1–B2 list (names excluded). */
export function wideVocabularyWords(transcript) {
  const source = String(transcript ?? '').replace(/[’]/g, "'");
  const capitalised = new Set((source.match(/\b[A-Z][a-z]+\b/g) ?? []).map((word) => word.toLowerCase()));
  const lowerCase = new Set(source.match(/\b[a-z]{4,}\b/g) ?? []);
  return [...lowerCase].filter((word) => !capitalised.has(word) && !isCommonB1B2Word(word));
}

export function hasWideVocabulary(transcript) {
  const total = (String(transcript ?? '').match(/[A-Za-z]+(?:'[a-z]+)?/g) ?? []).length;
  return total >= MIN_WORDS && wideVocabularyWords(transcript).length >= MIN_WIDE_WORDS;
}

/**
 * @param {number} score the model's 1–5 band
 * @param {{ transcript?: string, corrections?: unknown[] }} evidence
 */
export function consistentGrammarVocabularyScore(score, { transcript = '', corrections = [] } = {}) {
  // Task 48a: "everyday" / "every day" sounds the same, so it is no error here.
  const fixes = spokenFixesOnly(corrections).length;
  if (fixes === 0 && hasWideVocabulary(transcript)) return 5;
  return score;
}
