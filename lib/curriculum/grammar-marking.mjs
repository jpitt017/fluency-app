import { answersEquivalent } from '../b1b2/contractions.mjs';
import { fullSentenceFor, normaliseContractionSpacing } from './answer-feedback.mjs';
import { bareFixMatches, participleGroupHint } from './fix-feedback.mjs';
import { APOSTROPHE_HINT, APOSTROPHE_REASON, onlyApostropheWrong } from './missing-apostrophe.mjs';

/** Deterministic marking for the fixed-answer grammar items.
 * This module must only be called on the server with the private item bank.
 */
export function normaliseGrammarAnswer(value) {
  return value.normalize('NFKC').replace(/[’‘]/g, "'").trim().toLocaleLowerCase('en-GB')
    .replace(/\s+/g, ' ').replace(/[.!?]+$/g, '').trim();
}

/**
 * Compare an authored grammar answer to a learner's answer, treating
 * contracted and full forms as equivalent. In a full-sentence Fix or Rewrite
 * only, an authored comma after a single introductory when, while or as-soon-as
 * clause may be left out. Other commas remain significant.
 */
export function matchesGrammarAnswer(expected, answer, allowIntroductoryComma = false) {
  const expectedNorm = normaliseGrammarAnswer(expected);
  const answerNorm = normaliseGrammarAnswer(answer);
  if (expectedNorm === answerNorm) return true;
  if (answersEquivalent(expected, answer, { preserveCommas: true })) return true;
  if (!allowIntroductoryComma || !/^(?:when|while|as soon as)\b/.test(expectedNorm)
      || (expectedNorm.match(/,/g) ?? []).length !== 1) return false;
  const withoutIntroComma = expectedNorm.replace(/,\s*/g, ' ');
  return withoutIntroComma === answerNorm
    || answersEquivalent(withoutIntroComma, answer, { preserveCommas: true });
}

/** Gap-fill grammar items have a quiet first retry before the key is revealed. */
export function isGrammarGapFill(item) {
  return item?.step === 'Complete' && Array.isArray(item.options) && item.options.length === 0;
}

/**
 * Does this grammar item get two tries? Every item the learner types does,
 * whichever step it is in (Complete, Fix, Rewrite, Light, Remember or Extra).
 * Choices are final on the first Check. "Use it" is personal writing.
 */
export function isTwoTryGrammarItem(item) {
  return Boolean(item) && item.step !== 'Use it' && (item.options?.length ?? 0) === 0;
}

const GAP_PATTERN = /___(\s*\([^)]*\))?/g;
const PRONOUNS_BEFORE_GAP = new Set(['i', 'you', 'she', 'he', 'we', 'they', 'it', 'there']);
const NON_NAME_CAPITALS = new Set(['a', 'an', 'the', 'this', 'that', 'these', 'those', 'when', 'while', 'before', 'after', 'if', 'because', 'wait', 'where', 'what', 'when', 'why', 'how', 'who', 'please', 'sorry']);

/** The subject/name words immediately before one blank, never the whole clause. */
export function gapPrefixWords(item, index = 0) {
  if (!isGrammarGapFill(item)) return [];
  const before = String(item.prompt ?? '').split(GAP_PATTERN)[index * 2] ?? '';
  const words = before.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)?/gu) ?? [];
  const prefix = [];
  for (let position = words.length - 1; position >= 0; position -= 1) {
    const word = words[position];
    const lower = word.toLocaleLowerCase('en-GB');
    if (!PRONOUNS_BEFORE_GAP.has(lower) && !( /^[A-Z]/.test(word) && !NON_NAME_CAPITALS.has(lower))) break;
    prefix.unshift(word);
    if (prefix.length === 3) break;
  }
  return prefix;
}

/**
 * A learner may repeat the printed subject in a gap ("Wait, I ___" → "I'll
 * help"). Remove only that exact prefix before comparing the gap answer. The
 * original answer is still saved and counted as this try.
 */
export function stripRepeatedGapSubjects(item, answer) {
  const values = Array.isArray(answer) ? answer : [answer];
  const repeatedWords = [];
  const stripped = values.map((value, index) => {
    if (typeof value !== 'string' || !isGrammarGapFill(item)) return value;
    const prefix = gapPrefixWords(item, index);
    if (!prefix.length) return value;
    const tokens = [...value.matchAll(/['’]?[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)?/gu)];
    if (tokens.length <= prefix.length) return value;
    const matches = prefix.every((word, position) => {
      const token = tokens[position][0].toLocaleLowerCase('en-GB');
      return (position === 0 ? token.split(/['’]/)[0] : token) === word.toLocaleLowerCase('en-GB');
    });
    if (!matches) return value;
    repeatedWords.push(prefix.join(' '));
    const restIndex = prefix.length === 1
      ? (tokens[0].index ?? 0) + prefix[0].length
      : tokens[prefix.length].index;
    return value.slice(restIndex).trim();
  });
  return { answer: Array.isArray(answer) ? stripped : stripped[0], repeatedWords };
}

/** True when a typed answer is right except for its apostrophe ("hadnt slept"). */
function isApostropheSlip(item, answer) {
  return isTwoTryGrammarItem(item) && onlyApostropheWrong(answer, (text) => markFixedGrammarAnswer(item, text));
}

/** What the final feedback says about that answer, or null for any other answer. */
export function grammarApostropheReason(item, answer) {
  return isApostropheSlip(item, answer) ? APOSTROPHE_REASON : null;
}

/** The first-try hint for a gap. Pass the answer to name a missing apostrophe first. */
export function grammarGapHint(item, answer) {
  if (isApostropheSlip(item, answer)) return APOSTROPHE_HINT;
  if (typeof item?.hint === 'string' && item.hint.trim()) return item.hint.trim();
  throw new Error(`Missing item-specific grammar hint for ${item?.id ?? 'unknown item'}`);
}

/** First-try guidance for a typed repair, without exposing the corrected sentence. */
export function grammarFixHint(item, answer) {
  if (isApostropheSlip(item, answer)) return APOSTROPHE_HINT;
  const text = (Array.isArray(answer) ? answer.join(' ... ') : String(answer ?? '')).toLowerCase().replace(/[’‘]/g, "'");
  if (item?.formBox?.verb === 'cook' && /\b(?:was|were)\s+(?:already\s+)?cooked\b/.test(text)) {
    return "Nearly. 'Was cooked' is passive — it means someone cooked your flatmate! For an earlier action, use had + past participle (had cooked).";
  }
  if (typeof item?.hint === 'string' && item.hint.trim()) return item.hint.trim();
  if (item?.formBox?.verb) {
    const hint = participleGroupHint(item.formBox.verb);
    if (hint) return hint;
  }
  if (item?.rule === 'past-perfect') return 'Look at which action happened first. Check the verb form after the subject.';
  if (item?.rule === 'past-simple-finished') return 'Check the time phrase and the verb form.';
  return 'Check the sentence and the grammar point you are practising.';
}

/** The learner's full sentence after a correct check. Bare Fix repairs keep
 * the authored full sentence; gap answers and complete sentences use the
 * learner's own accepted wording. */
export function grammarLearnerSentence(item, answer) {
  const own = grammarAnswerSentence(item, answer);
  if (!own) return null;
  // The brackets show the word in lower case, so "can" is a normal answer to a
  // gap that opens the sentence. The full sentence still starts with a capital.
  const sentence = /^_{2,}/.test(String(item?.prompt ?? '')) ? own.charAt(0).toLocaleUpperCase('en-GB') + own.slice(1) : own;
  return String(item?.prompt ?? '').includes('___') || sentence.trim().split(/\s+/).length >= 4
    ? sentence
    : null;
}

/** Place the learner's answer into its sentence without duplicating whole-box answers. */
export function grammarAnswerSentence(item, submitted) {
  // A checked two-gap answer comes back joined ("Can ... borrow"): split it
  // again, so each part goes into its own gap.
  const joined = typeof submitted === 'string' && Array.isArray(item.key) ? submitted.split(' ... ') : null;
  const answer = joined && joined.length === item.key.length ? joined : submitted;
  const expectedSentence = fullSentenceFor(item.prompt, item.key);
  const rawParts = Array.isArray(answer) ? answer : [answer];
  const parts = rawParts;
  const nonEmpty = parts.filter((part) => typeof part === 'string' && part.trim());
  const typedSentence = nonEmpty.find((part) => answersEquivalent(part, expectedSentence));
  if (typedSentence) return normaliseContractionSpacing(typedSentence.trim());
  const repeatedSentence = nonEmpty.length > 1
    && nonEmpty.every((part) => answersEquivalent(part, nonEmpty[0]))
    && nonEmpty[0].trim().split(/\s+/).length >= 3
    ? normaliseContractionSpacing(nonEmpty[0].trim())
    : null;
  if (repeatedSentence) return repeatedSentence;
  const context = item.prompt.split(/___(?:\s*\([^)]*\))?/g).map((part) => part.trim()).filter(Boolean);
  const wordsOf = (value) => String(value).toLocaleLowerCase('en-GB').match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)?/gu) ?? [];
  const containsPhrase = (part, phrase) => {
    const haystack = wordsOf(part);
    const needle = wordsOf(phrase);
    return needle.length > 0 && haystack.some((_word, start) => needle.every((word, index) => haystack[start + index] === word));
  };
  const sentenceLikeInput = nonEmpty.find((part) => part.trim().split(/\s+/).length >= 3
    && context.some((phrase) => containsPhrase(part, phrase)));
  if (sentenceLikeInput) return normaliseContractionSpacing(sentenceLikeInput.trim());
  const sentenceAnswer = isGrammarGapFill(item) ? stripRepeatedGapSubjects(item, answer).answer : answer;
  const full = fullSentenceFor(item.prompt, sentenceAnswer);
  return full && !/_{2,}/.test(full) ? full : null;
}

/**
 * Answer is a string, or one string per blank for multi-part answers. Gap-fill
 * learners may also type the complete sentence in any one gap; duplicated full
 * sentences across every box are treated as one sentence rather than appended.
 */
export function markFixedGrammarAnswer(item, answer) {
  if (item.step === 'Use it') throw new Error('Personal answers require AI feedback');
  if (isGrammarGapFill(item)) {
    const fullSentence = fullSentenceFor(item.prompt, item.key);
    const parts = Array.isArray(answer) ? answer : [answer];
    const nonEmpty = parts.filter((part) => typeof part === 'string' && part.trim());
    if (nonEmpty.length && nonEmpty.every((part) => answersEquivalent(part, fullSentence))) return true;
  }
  if (Array.isArray(item.key)) {
    let parts = answer;
    // Multiple-choice options encode the two blanks with an ellipsis.
    if (typeof answer === 'string' && item.options.includes(answer)) parts = answer.split(/\s*\.{3}\s*/);
    if (!Array.isArray(parts) || parts.length !== item.key.length || parts.some(x => typeof x !== 'string')) {
      throw new Error('Please answer each blank.');
    }
    if (parts.some((part) => !part.trim())) {
      if (isGrammarGapFill(item)) return false;
      throw new Error('Please answer each blank.');
    }
    const gapAnswers = isGrammarGapFill(item) ? stripRepeatedGapSubjects(item, parts).answer : parts;
    return item.key.every((key, index) => {
      const accepted = Array.isArray(item.accepted[index]) ? item.accepted[index] : [];
      return [parts[index], gapAnswers[index]].some((answer) => [key, ...accepted].some((value) => matchesGrammarAnswer(value, answer)));
    });
  }
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('Please write an answer.');
  const accepted = Array.isArray(item.accepted)
    ? item.accepted.filter(value => typeof value === 'string')
    : [];
  const gapAnswer = isGrammarGapFill(item) ? stripRepeatedGapSubjects(item, answer).answer : answer;
  const matches = [answer, gapAnswer].some((candidate) =>
    [item.key, ...accepted].some((value) =>
      matchesGrammarAnswer(value, candidate, item.step === 'Fix' || item.step === 'Rewrite'),
    ),
  );
  if (matches) return true;
  // A Fix answer can be the repair on its own ("i had known") as well as the
  // complete corrected sentence. The learner still sees the full sentence.
  if (item.step === 'Fix' && typeof item.key === 'string' && bareFixMatches(item.prompt, item.key, answer)) {
    return true;
  }
  if (item.options.length && !item.options.includes(answer)) throw new Error('Please choose one of the answers.');
  return false;
}

/** Adaptive branches use only Choose and Complete, never meaning or extra items. */
export function grammarBranch(items, results) {
  const core = items.filter(item => item.step === 'Choose' || item.step === 'Complete');
  if (!core.length || core.some(item => typeof results[item.id] !== 'boolean')) return null;
  const correct = core.filter(item => results[item.id]).length;
  return { correct, total: core.length, extra: correct / core.length < 0.6, skipRewrite: correct / core.length >= 0.9 };
}

/** Build a fresh answer-free object rather than removing fields from the teacher payload. */
export function projectLearnerGrammar(practice) {
  return {
    notice: practice.notice.text,
    items: practice.items.map(item => ({
      id: item.id,
      step: item.step,
      prompt: item.prompt,
      options: [...item.options],
      blankCount: Array.isArray(item.key) && !item.options.length ? item.key.length : 1,
    })),
  };
}
