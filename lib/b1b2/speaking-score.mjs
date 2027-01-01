/**
 * Task 42 · 32: the Grammar and Vocabulary mark agrees with the feedback. An
 * answer marked 4, with nothing to correct and a wide, B2+ range of words, is
 * 5/5. A lower mark is never raised: the model heard something we did not.
 */
import { isCommonB1B2Word } from './level-guard.mjs';
import { isKnownWord, spellingFindings } from './spelling-check.mjs';
import { spokenFixesOnly } from './spoken-display.mjs';

const MIN_WORDS = 60;
const MIN_WIDE_WORDS = 4;

// Spanish and Catalan words that the British dictionary knows, or that we allow
// in a text. They are correct, but they do not show a range of English words.
const SPANISH_WORDS = new Set(('abuela abuelo amiga amigo amigos barrio barrios bodega bodegas burrito burritos cafetería calçots casita castell castellers castells cava chorizo churro churros correfoc '
  + 'croqueta croquetas fiesta fiestas flamenco gazpacho jamon macho masia masias mañana mercado merienda mojito paella paellas pinchos playa playas plaza plazas poncho pronto pueblo pueblos rioja sangria sardana sardanas '
  + 'sierra siesta siestas sobremesa sombrero taco tacos tapas torero tortilla tortillas vino').split(/\s+/));

/** Distinct lower-case English words beyond the common B1–B2 list: no names, Spanish words or wrong spellings. */
export function wideVocabularyWords(transcript) {
  const source = String(transcript ?? '').replace(/[’]/g, "'");
  const capitalised = new Set((source.match(/\b[A-Z][a-z]+\b/g) ?? []).map((word) => word.toLowerCase()));
  const lowerCase = new Set(source.match(/(?<!\p{L})[a-z]{4,}(?!\p{L})/gu) ?? []);
  const wrong = new Set(spellingFindings(source).map((item) => item.original.toLowerCase()));
  return [...lowerCase].filter((word) => !capitalised.has(word) && !isCommonB1B2Word(word)
    && isKnownWord(word) && !wrong.has(word) && !SPANISH_WORDS.has(word));
}

export function hasWideVocabulary(transcript) {
  const total = (String(transcript ?? '').match(/[A-Za-z]+(?:'[a-z]+)?/g) ?? []).length;
  return total >= MIN_WORDS && wideVocabularyWords(transcript).length >= MIN_WIDE_WORDS;
}

/**
 * @param {number | null} score the model's 0–5 mark, or null when it gave none
 * @param {{ transcript?: string, corrections?: unknown[], everyCheckFinished?: boolean }} evidence
 *   `corrections`: every correction that any check suggested, also the ones
 *   that were dropped later.
 */
export function consistentGrammarVocabularyScore(score, { transcript = '', corrections = [], everyCheckFinished = false } = {}) {
  if (score !== 4 || !everyCheckFinished) return score;
  // Task 48a: "everyday" / "every day" sounds the same, so it is no error here.
  const fixes = spokenFixesOnly(corrections).length;
  return fixes === 0 && hasWideVocabulary(transcript) ? 5 : score;
}
