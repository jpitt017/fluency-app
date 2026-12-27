import { normalizeDiffWord, tokenizeForMarking } from './contractions.mjs';
import { participleGroupHint } from '../curriculum/fix-feedback.mjs';

/** Marks a weekly meaning question for the existing typed Review card UI. */
export const REVIEW_QUESTION_PREFIX = 'Answer this question: ';

/**
 * A weekly reading or listening question that is a statement. The card shows
 * the statement only, so it must also say what to do with it.
 */
export function isTrueFalseCard(correctedSentence) {
  return /^(true|false)$/i.test(String(correctedSentence ?? '').trim());
}

/**
 * True when the learner typed just a part of the sentence, for example "saw"
 * for "Yesterday I saw Ana." Only then does the card add the full sentence.
 */
export function typedOnlyPart(typed, sentence, prompt = '') {
  const mine = tokenizeForMarking(typed);
  const full = tokenizeForMarking(sentence);
  if (!mine.length) return false;
  if (mine.length < full.length && ` ${full.join(' ')} `.includes(` ${mine.join(' ')} `)) return true;
  // In a gap card only the words around the gap show that it is all there.
  const gap = /_{2,}/.test(prompt);
  const known = gap ? tokenizeForMarking(prompt.replace(/\([^)]*\)/g, ' ').replace(/_{2,}/g, ' ')) : full;
  const shared = known.filter((word) => mine.includes(word)).length;
  if (shared * 2 >= known.length) return false;
  return gap || mine.length < full.length * 0.7;
}

/** Task 37 · F3: plain B1 topic names on the card (see the eval test). */
const CATEGORY_LABELS = Object.freeze({
  tense: 'Verb tenses',
  article: 'Articles (a/the)',
  preposition: 'Prepositions (in/on/at)',
  collocation: 'Natural collocations',
  word_choice: 'Word choice',
  word_order: 'Word order',
  connector: 'Linking words',
  subject_verb: 'he/she + -s',
  countable_uncountable: 'Countable and uncountable nouns',
  modal_verb: 'Modal verbs',
  spelling: 'Spelling',
  other: 'Grammar',
});

/**
 * Plain B1 card label with spaces and no internal keys or camelCase
 * (e.g. "Tenses · Fix the sentence", "Vocabulary · Choose the word",
 * "Verb forms · Fill the gap").
 */
export function reviewCardLabel({
  type = 'error',
  category = 'tense',
  cardFormat = 'fix_sentence',
  isQuestion = false,
  isTrueFalse = false,
  isRewrite = false,
  hasChoices = false,
  isGap = false,
  isParticiple = false,
  isVocabulary = false,
} = {}) {
  const topic = type === 'vocab' || isVocabulary
    ? 'Vocabulary'
    : isParticiple
      ? 'Verb forms'
      : CATEGORY_LABELS[String(category ?? '').trim()] ?? 'Grammar';

  let format = 'Fix the sentence';
  if (type === 'vocab') {
    format = 'Remember the word';
  } else if (hasChoices || cardFormat === 'choice') {
    format = 'Choose the word';
  } else if (isGap || cardFormat === 'cloze') {
    format = 'Fill the gap';
  } else if (isTrueFalse) {
    format = 'True or false?';
  } else if (isRewrite) {
    format = 'Rewrite the sentence';
  } else if (isQuestion) {
    format = 'Answer the question';
  }

  return `${topic} · ${format}`;
}

function normWords(text) {
  return String(text ?? '')
    .trim()
    .split(/\s+/)
    .map((word) => normalizeDiffWord(word))
    .filter(Boolean);
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hintContainsAnswer(hintText, { prompt, corrected, acceptedAnswers = [] }) {
  const cleanHint = String(hintText ?? '').trim();
  if (!cleanHint) return true;
  const hintNorm = normWords(cleanHint).join(' ');
  const promptWords = new Set(normWords(prompt));
  const candidates = [corrected, ...acceptedAnswers].filter(
    (value) => typeof value === 'string' && value.trim(),
  );

  for (const candidate of candidates) {
    const candidateWords = normWords(candidate);
    if (!candidateWords.length) continue;
    const candidatePhrase = candidateWords.join(' ');
    if (candidateWords.length >= 2 && hintNorm.includes(candidatePhrase)) {
      return true;
    }

    const addedWords = candidateWords.filter((w) => !promptWords.has(w));
    // Gap-fill cards where `candidate` is a bare answer (all words are added).
    if (addedWords.length >= 2 && hintNorm.includes(addedWords.join(' '))) {
      return true;
    }
    for (const word of addedWords) {
      if (word.length >= 3 && new RegExp(`\\b${escapeRegExp(word)}\\b`, 'i').test(hintNorm)) {
        return true;
      }
      if (word.length >= 5 && word.endsWith('ed')) {
        const stem = word.slice(0, -1);
        const shortStem = word.slice(0, -2);
        for (const base of [stem, shortStem]) {
          if (
            base.length >= 3
            && ![...promptWords].some((pw) => pw.startsWith(base))
            && new RegExp(`\\b${escapeRegExp(base)}\\b`, 'i').test(hintNorm)
          ) {
            return true;
          }
        }
      }
      if (word.length <= 2 && new RegExp(`["'\u2018\u201c]${escapeRegExp(word)}["'\u2019\u201d]`, 'i').test(cleanHint)) {
        return true;
      }
    }
  }
  return false;
}

function firstSentence(text) {
  const clean = String(text ?? '').trim();
  if (!clean) return '';
  const match = /^(.+?[.!?])(?:\s+|$)/.exec(clean);
  return match ? match[1].trim() : clean;
}

/**
 * First-wrong-try hint for typed Review cards (every week, Labs, checkpoints).
 * Uses the card's explicit hint or the first sentence of its reason, never
 * leaking the answer. Returns null if no non-leaking hint is available.
 *
 * @param {object} [params]
 * @param {string | null} [params.hint]
 * @param {string | null} [params.reason]
 * @param {string | null} [params.explanation]
 * @param {string | null} [params.prompt]
 * @param {string | null} [params.corrected]
 * @param {string[]} [params.acceptedAnswers]
 * @param {string | null} [params.participleBase]
 * @returns {string | null}
 */
export function reviewRetryHint({
  hint = null,
  reason = '',
  explanation = '',
  prompt = '',
  corrected = '',
  acceptedAnswers = [],
  participleBase = null,
} = {}) {
  const context = { prompt, corrected, acceptedAnswers };

  if (participleBase) {
    const groupHint = participleGroupHint(participleBase);
    if (groupHint && !hintContainsAnswer(groupHint, context)) {
      return groupHint;
    }
  }

  const explicit = String(hint ?? '').trim();
  if (explicit && !hintContainsAnswer(explicit, context)) {
    return explicit;
  }

  for (const source of [reason, explanation]) {
    const first = firstSentence(source);
    if (!first) continue;
    if (/^Compare your answer with/i.test(first)) continue;
    if (/^This matches /i.test(first)) continue;
    if (/^Use the target form here:/i.test(first)) continue;

    if (!hintContainsAnswer(first, context)) {
      return first;
    }
    // Many authored reasons put the example answer after ":" or ";" at the end
    // (e.g. "The passive needs be plus the past participle: was built.").
    const colonIdx = first.search(/\s*[:;]\s*/);
    if (colonIdx > 8) {
      const prefix = `${first.slice(0, colonIdx).replace(/[.!?]*$/, '')}.`;
      if (!hintContainsAnswer(prefix, context)) {
        return prefix;
      }
    }
  }

  return null;
}
